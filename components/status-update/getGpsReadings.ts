import * as Location from "expo-location";
import { IGpsReading } from "@/interfaces/delivery/delivery";
import { courierLocationTracking } from "@/services/courierLocationService";
import {
  MAX_READING_AGE_MS,
  selectReadings,
  toGpsReading,
} from "@/utils/gpsReadings";

/**
 * Cadena garantista de coordenadas para `gpsReadings`.
 *
 * El backend rechaza el cambio de estado de «en progreso»/«entregado»/
 * «devuelto» sin lecturas GPS (locationproxy.CheckGps), así que este helper
 * tiene que devolver SIEMPRE una coordenada o avisar de que no la hay: nunca
 * lanza y nunca devuelve una lista vacía en silencio.
 *
 * Fuentes, de más fresca a más garantizada:
 *   1. `getCurrentPositionAsync` (con timeout: en un móvil sin fix de satélites
 *      Play Services puede quedarse colgado; además `mayShowUserSettingsDialog:
 *      false` evita que un diálogo de ajustes aparezca a mitad del flujo).
 *   2. `getLastKnownPositionAsync` (caché del sistema).
 *   3. `lastSentLocation` del tracker: el último fix que el dispositivo ya
 *      reportó en este viaje. No necesita permisos porque vive en memoria.
 *
 * Si las tres fallan ⇒ `unavailable: true` y el cambio NO debe enviarse.
 */

/** Timeout de la lectura fresca (el modal está esperando con el spinner). */
const CURRENT_FIX_TIMEOUT_MS = 8_000;

export type GpsSource = "current" | "lastKnown" | "tracker" | "none";

export interface GpsReadingsResult {
  /** Para `gpsReadings`; vacía sólo cuando `unavailable` es true. */
  readings: IGpsReading[];
  /** Qué fuente produjo la lectura principal (para el log). */
  source: GpsSource;
  /** true ⇒ no hay ninguna coordenada utilizable: bloquear el cambio. */
  unavailable: boolean;
}

async function ensureForegroundPermission(): Promise<boolean> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status === "granted") return true;
    const request = await Location.requestForegroundPermissionsAsync();
    return request.status === "granted";
  } catch (error) {
    console.warn(
      "[GpsReadings] no se pudo consultar el permiso de ubicación:",
      error instanceof Error ? error.message : error,
    );
    return false;
  }
}

/** Resuelve null en vez de rechazar si la promesa tarda más de `ms`. */
async function withTimeout<T>(
  work: Promise<T>,
  ms: number,
  label: string,
): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      console.warn(`[GpsReadings] ⏰ ${label} superó ${ms}ms`);
      resolve(null);
    }, ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Obtiene las lecturas para un cambio de estado. Nunca lanza.
 *
 * `unavailable: true` sólo cuando no hay NINGUNA fuente: en ese caso la app
 * debe mostrar un mensaje accionable y no enviar el cambio, porque el backend
 * no acepta estados sin coordenadas.
 */
export async function getGpsReadings(): Promise<GpsReadingsResult> {
  const permitted = await ensureForegroundPermission();
  if (!permitted) {
    console.warn("[GpsReadings] permiso de ubicación no concedido");
  }

  let primary: IGpsReading | null = null;
  let source: GpsSource = "none";

  if (permitted) {
    // 1) Fix fresco del dispositivo.
    try {
      const current = await withTimeout(
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
          mayShowUserSettingsDialog: false,
        }),
        CURRENT_FIX_TIMEOUT_MS,
        "getCurrentPositionAsync",
      );
      if (current?.coords) {
        primary = toGpsReading(current);
        source = "current";
      }
    } catch (error) {
      // Es el camino del error original: «Current location is unavailable.
      // Make sure that location services are enabled».
      console.warn("[GpsReadings] getCurrentPositionAsync falló:", describe(error));
    }

    // 2) Caché del sistema.
    if (!primary) {
      try {
        const lastKnown = await Location.getLastKnownPositionAsync({
          maxAge: MAX_READING_AGE_MS,
        });
        if (lastKnown?.coords) {
          primary = toGpsReading(lastKnown);
          source = "lastKnown";
        }
      } catch (error) {
        console.warn("[GpsReadings] getLastKnownPositionAsync falló:", describe(error));
      }
    }
  }

  // 3) Último fix ya reportado por el tracking en este viaje.
  if (!primary) {
    try {
      const tracked = courierLocationTracking.getTrackingStatus().lastSentLocation;
      if (tracked?.coords) {
        primary = toGpsReading(tracked);
        source = "tracker";
      }
    } catch (error) {
      console.warn("[GpsReadings] tracker sin ubicación:", describe(error));
    }
  }

  // Contexto adicional: el buffer del tracker, con su propio filtro de edad.
  const candidates: IGpsReading[] = [];
  try {
    candidates.push(...courierLocationTracking.getRecentReadings());
  } catch (error) {
    console.warn("[GpsReadings] sin buffer de lecturas:", describe(error));
  }
  if (primary) candidates.push(primary);

  const readings = selectReadings(candidates);

  if (readings.length === 0) {
    console.warn(
      `[GpsReadings] ❌ sin coordenada utilizable (permiso=${permitted}, fuente=${source})`,
    );
    return { readings: [], source: "none", unavailable: true };
  }

  console.log(
    `[GpsReadings] ✅ ${readings.length} lectura(s), fuente=${source}, ` +
      `rango=${readings[0].timestamp}→${readings[readings.length - 1].timestamp}`,
  );
  return { readings, source, unavailable: false };
}
