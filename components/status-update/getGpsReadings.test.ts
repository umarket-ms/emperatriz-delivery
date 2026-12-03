import * as Location from "expo-location";
import { getGpsReadings } from "./getGpsReadings";
import { courierLocationTracking } from "@/services/courierLocationService";

// El servicio real tiene efectos a nivel de módulo (stream, timers): se stubea.
jest.mock("@/services/courierLocationService", () => ({
  courierLocationTracking: {
    getTrackingStatus: jest.fn(),
    getRecentReadings: jest.fn(),
  },
}));

jest.mock("expo-location", () => ({
  Accuracy: { Lowest: 1, Low: 2, Balanced: 3, High: 4, BestForNavigation: 5 },
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
}));

const getCurrentPositionAsync = Location.getCurrentPositionAsync as jest.Mock;
const getLastKnownPositionAsync = Location.getLastKnownPositionAsync as jest.Mock;
const getForegroundPermissionsAsync = Location.getForegroundPermissionsAsync as jest.Mock;
const requestForegroundPermissionsAsync =
  Location.requestForegroundPermissionsAsync as jest.Mock;
const getTrackingStatus = courierLocationTracking.getTrackingStatus as jest.Mock;
const getRecentReadings = courierLocationTracking.getRecentReadings as jest.Mock;

const NOW = 1767000000000;

/** Mensaje real que expo-location lanza en Android cuando no hay fix. */
const REAL_GPS_ERROR =
  "Current location is unavailable. Make sure that location services are enabled";

function fix(timestamp: number, speed: number | null = null) {
  return {
    coords: { latitude: 18.48, longitude: -69.93, accuracy: 10, speed },
    timestamp,
  };
}

function granted() {
  getForegroundPermissionsAsync.mockResolvedValue({ status: "granted" });
  requestForegroundPermissionsAsync.mockResolvedValue({ status: "granted" });
}

function denied() {
  getForegroundPermissionsAsync.mockResolvedValue({ status: "denied" });
  requestForegroundPermissionsAsync.mockResolvedValue({ status: "denied" });
}

beforeEach(() => {
  jest.clearAllMocks();
  granted();
  getCurrentPositionAsync.mockResolvedValue(fix(NOW));
  getLastKnownPositionAsync.mockResolvedValue(null);
  getTrackingStatus.mockReturnValue({ lastSentLocation: null });
  getRecentReadings.mockReturnValue([]);
});

describe("getGpsReadings", () => {
  it("usa el fix fresco cuando el dispositivo responde", async () => {
    const result = await getGpsReadings();

    expect(result.unavailable).toBe(false);
    expect(result.source).toBe("current");
    expect(result.readings).toHaveLength(1);
    expect(result.readings[0]).toMatchObject({
      latitude: 18.48,
      longitude: -69.93,
      timestamp: NOW,
    });
  });

  it("cae al caché del sistema con el error real de expo-location", async () => {
    getCurrentPositionAsync.mockRejectedValue(new Error(REAL_GPS_ERROR));
    getLastKnownPositionAsync.mockResolvedValue(fix(NOW - 5000));

    const result = await getGpsReadings();

    expect(result.unavailable).toBe(false);
    expect(result.source).toBe("lastKnown");
    expect(result.readings).toHaveLength(1);
  });

  it("usa el último fix del tracker si el sistema no da nada", async () => {
    getCurrentPositionAsync.mockRejectedValue(new Error(REAL_GPS_ERROR));
    getLastKnownPositionAsync.mockResolvedValue(null);
    getTrackingStatus.mockReturnValue({ lastSentLocation: fix(NOW - 20000) });

    const result = await getGpsReadings();

    expect(result.unavailable).toBe(false);
    expect(result.source).toBe("tracker");
    expect(result.readings[0].timestamp).toBe(NOW - 20000);
  });

  it("marca unavailable (sin lanzar) cuando no hay NINGUNA fuente", async () => {
    getCurrentPositionAsync.mockRejectedValue(new Error(REAL_GPS_ERROR));
    getLastKnownPositionAsync.mockResolvedValue(null);
    getTrackingStatus.mockReturnValue({ lastSentLocation: null });

    const result = await getGpsReadings();

    expect(result).toEqual({ readings: [], source: "none", unavailable: true });
  });

  it("sin permiso no pide GPS al sistema, pero sí usa el tracker", async () => {
    denied();
    getTrackingStatus.mockReturnValue({ lastSentLocation: fix(NOW - 10000) });

    const result = await getGpsReadings();

    expect(getCurrentPositionAsync).not.toHaveBeenCalled();
    expect(getLastKnownPositionAsync).not.toHaveBeenCalled();
    expect(result.unavailable).toBe(false);
    expect(result.source).toBe("tracker");
  });

  it("fusiona el buffer del tracker con la lectura principal en orden ascendente", async () => {
    getRecentReadings.mockReturnValue([
      { latitude: 1, longitude: 2, accuracy: 10, timestamp: NOW - 60000 },
      { latitude: 2, longitude: 3, accuracy: 10, timestamp: NOW - 30000 },
    ]);

    const result = await getGpsReadings();

    expect(result.readings.map((r) => r.timestamp)).toEqual([
      NOW - 60000,
      NOW - 30000,
      NOW,
    ]);
  });

  it("descarta el buffer a <10 s de la lectura principal (evita falsos positivos)", async () => {
    getRecentReadings.mockReturnValue([
      { latitude: 1, longitude: 2, accuracy: 10, timestamp: NOW - 2000 },
    ]);

    const result = await getGpsReadings();

    expect(result.readings.map((r) => r.timestamp)).toEqual([NOW]);
  });

  it("tolera un tracker roto: sigue devolviendo la lectura principal", async () => {
    getRecentReadings.mockImplementation(() => {
      throw new Error("tracker caído");
    });

    const result = await getGpsReadings();

    expect(result.unavailable).toBe(false);
    expect(result.source).toBe("current");
    expect(result.readings).toHaveLength(1);
  });

  it("no revienta si la consulta de permisos explota", async () => {
    getForegroundPermissionsAsync.mockRejectedValue(new Error("sin servicios"));
    getTrackingStatus.mockReturnValue({ lastSentLocation: fix(NOW) });

    const result = await getGpsReadings();

    expect(result.unavailable).toBe(false);
    expect(result.source).toBe("tracker");
  });
});
