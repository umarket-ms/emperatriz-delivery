import type * as Location from "expo-location";
import {
  MAX_READING_AGE_MS,
  MIN_READING_GAP_MS,
  selectReadings,
  toGpsReading,
} from "./gpsReadings";
import { IGpsReading } from "@/interfaces/delivery/delivery";

type Fix = {
  coords: {
    latitude: number;
    longitude: number;
    accuracy: number | null;
    speed: number | null;
  };
  timestamp: number;
};

function fix(overrides: Partial<Fix["coords"]> & { timestamp?: number }): Location.LocationObject {
  return {
    coords: {
      latitude: 18.48,
      longitude: -69.93,
      accuracy: 10,
      speed: null,
      ...overrides,
    },
    timestamp: overrides.timestamp ?? 1767000000000,
  } as unknown as Location.LocationObject;
}

function reading(timestamp: number, extra: Partial<IGpsReading> = {}): IGpsReading {
  return {
    latitude: 18.48,
    longitude: -69.93,
    accuracy: 10,
    timestamp,
    ...extra,
  };
}

describe("toGpsReading", () => {
  it("convierte la velocidad de m/s a km/h (contrato del backend)", () => {
    // 16.67 m/s = 60 km/h: sin convertir, speed_inconsistency se dispararía.
    const r = toGpsReading(fix({ speed: 16.67 }));
    expect(r.speed).toBeCloseTo(60.01, 1);
  });

  it("omite la velocidad cuando el dispositivo reporta 0 (sin dato en Android)", () => {
    const r = toGpsReading(fix({ speed: 0 }));
    expect(r.speed).toBeUndefined();
  });

  it("omite la velocidad negativa (inválida)", () => {
    const r = toGpsReading(fix({ speed: -1 }));
    expect(r.speed).toBeUndefined();
  });

  it("omite la velocidad cuando no es un número finito", () => {
    const r = toGpsReading(fix({ speed: Number.NaN }));
    expect(r.speed).toBeUndefined();
  });

  it("usa 0 como accuracy cuando el dispositivo no lo da", () => {
    const r = toGpsReading(fix({ accuracy: null }));
    expect(r.accuracy).toBe(0);
  });

  it("conserva latitude/longitude/timestamp tal cual", () => {
    const r = toGpsReading(fix({ latitude: 18.5, longitude: -70.0, timestamp: 42 }));
    expect(r).toEqual({
      latitude: 18.5,
      longitude: -70.0,
      accuracy: 10,
      timestamp: 42,
    });
  });
});

describe("selectReadings", () => {
  it("devuelve vacío si no hay candidatas", () => {
    expect(selectReadings([])).toEqual([]);
  });

  it("ordena en ascendente (así empareja el analizador i-1 → i)", () => {
    const out = selectReadings([
      reading(20 * MIN_READING_GAP_MS),
      reading(0),
      reading(MIN_READING_GAP_MS),
    ]);
    expect(out.map((r) => r.timestamp)).toEqual([
      0,
      MIN_READING_GAP_MS,
      20 * MIN_READING_GAP_MS,
    ]);
  });

  it("separa las lecturas ≥10 s: a 2 s se descartan (evita gps_jitter_anomaly)", () => {
    const out = selectReadings([
      reading(0),
      reading(2000), // 2 s después ⇒ dentro de la ventana de jitter
      reading(MIN_READING_GAP_MS + 1),
    ]);
    // La más fresca sobrevive y la anterior sólo si está ≥10 s de ella.
    expect(out.map((r) => r.timestamp)).toEqual([
      0,
      MIN_READING_GAP_MS + 1,
    ]);
  });

  it("garantiza que la lectura más fresca está siempre presente", () => {
    const out = selectReadings([
      reading(0),
      reading(1000),
      reading(1500),
      reading(2000),
    ]);
    expect(out[out.length - 1].timestamp).toBe(2000);
    expect(out.length).toBeGreaterThanOrEqual(1);
  });

  it("respeta el tope de lecturas", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      reading(i * MIN_READING_GAP_MS),
    );
    expect(selectReadings(many, 5)).toHaveLength(5);
    // Se quedan las5 más frescas.
    expect(selectReadings(many, 5)[4].timestamp).toBe(29 * MIN_READING_GAP_MS);
  });

  it("deduplica por timestamp y conserva la más precisa", () => {
    const out = selectReadings([
      reading(1000, { accuracy: 50 }),
      reading(1000, { accuracy: 5 }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].accuracy).toBe(5);
  });

  it("descarta las más antiguas que maxAgeMs", () => {
    const now = Date.now();
    const out = selectReadings(
      [reading(now - MAX_READING_AGE_MS - 1), reading(now - 1000)],
      10,
      MAX_READING_AGE_MS,
    );
    expect(out).toHaveLength(1);
    expect(out[0].timestamp).toBe(now - 1000);
  });

  it("ignora timestamps no numéricos en vez de lanzar", () => {
    const bogus = [{ ...reading(0), timestamp: Number.NaN }];
    expect(selectReadings(bogus)).toEqual([]);
  });

  it("la lectura principal más antigua que el buffer no impide tener lecturas", () => {
    const now = Date.now();
    const out = selectReadings([reading(now - 60_000), reading(now)]);
    expect(out.map((r) => r.timestamp)).toEqual([now - 60_000, now]);
  });
});
