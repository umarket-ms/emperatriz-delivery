import type * as Location from "expo-location";
import { IGpsReading } from "@/interfaces/delivery/delivery";

/**
 * Lecturas GPS para `gpsReadings` del cambio de estado (antifraude del
 * backend: locationproxy.AnalyzeReadings).
 *
 * Tres reglas viven aquí porque las tres afectan a las señales del analizador:
 *
 *  - `toGpsReading` convierte la velocidad de **m/s** (units de
 *    `LocationObject.coords.speed`) a **km/h**, que es lo que exige el
 *    contrato `GpsReading` (backend/src/common/location/location.types.ts:
 *    "Device-reported speed in km/h"). Sin la conversión,
 *    `speed_inconsistency` se dispararía en casi todo trayecto rápido: el
 *    dispositivo reporta 16.7 para 60 km/h y el analizador los compara como si
 *    fueran la misma unidad (ratio 0.72 > 0.5).
 *  - La velocidad **no se envía cuando es 0 o negativa**: en Android
 *    `Location.getSpeed()` devuelve 0 cuando el valor no está disponible, y un
 *    0 se lee como «detenido», lo que también activaría
 *    `speed_inconsistency` con el vehículo en marcha.
 *  - `selectReadings` mantiene lecturas separadas ≥ {@link MIN_READING_GAP_MS}.
 *    Con pares a <3 s se activa `gps_jitter_anomaly` (+40) y con pares a <10 s
 *    `gps_teleport_detected` (+80) en un mensajero en carretera, sin fraude:
 *    el throttle del tracker es «10 m o 15 s», así que sí emite lecturas muy
 *    seguidas cuando el vehículo avanza rápido.
 *
 * Límite conocido: expo-location NO expone `isFromMockProvider`, así que
 * `isMocked` nunca viaja desde esta app y la señal `mock_location_detected`
 * del analizador queda inerte para este cliente (requeriría un módulo nativo).
 */

/** Separación mínima entre lecturas enviadas (ver módulo). */
export const MIN_READING_GAP_MS = 10_000;

/** Antigüedad máxima de una lectura del buffer (no de la lectura principal). */
export const MAX_READING_AGE_MS = 30 * 60_000;

/** Fixes que retiene el buffer circular del tracker. */
export const MAX_BUFFERED_FIXES = 30;

/** Máximo de lecturas que viajan en un solo cambio de estado. */
export const MAX_READINGS_PER_UPDATE = 10;

/** Convierte un fix de expo-location a la lectura que espera el backend. */
export function toGpsReading(fix: Location.LocationObject): IGpsReading {
  const coords = fix.coords;
  const reading: IGpsReading = {
    latitude: coords.latitude,
    longitude: coords.longitude,
    // Sin dato ⇒ 0, igual que el comportamiento previo de la app.
    accuracy: coords.accuracy ?? 0,
    timestamp: fix.timestamp ?? Date.now(),
  };
  const speed = coords.speed;
  if (typeof speed === "number" && Number.isFinite(speed) && speed > 0) {
    reading.speed = speed * 3.6; // m/s → km/h
  }
  return reading;
}

/**
 * Deduplica por timestamp, elimina lecturas más antiguas que
 * `maxAgeMs` (0 = sin filtro) y deja sólo lecturas separadas
 * ≥ {@link MIN_READING_GAP_MS}, empezando por la MÁS FRESCA para que la
 * última siempre sobreviva. Devuelve la lista en orden ascendente, que es el
 * orden que espera el analizador (empareja i-1 → i).
 */
export function selectReadings(
  candidates: IGpsReading[],
  limit: number = MAX_READINGS_PER_UPDATE,
  maxAgeMs: number = 0,
): IGpsReading[] {
  const now = Date.now();
  const byTimestamp = new Map<number, IGpsReading>();
  for (const r of candidates) {
    if (!r || !Number.isFinite(r.timestamp)) continue;
    if (maxAgeMs > 0 && now - r.timestamp > maxAgeMs) continue;
    const prev = byTimestamp.get(r.timestamp);
    // Conserva la lectura más precisa si hay dos con el mismo timestamp.
    if (!prev || (r.accuracy ?? 0) < (prev.accuracy ?? 0)) {
      byTimestamp.set(r.timestamp, r);
    }
  }

  const sorted = [...byTimestamp.values()].sort((a, b) => a.timestamp - b.timestamp);

  const kept: IGpsReading[] = [];
  for (let i = sorted.length - 1; i >= 0 && kept.length < limit; i--) {
    const candidate = sorted[i];
    const last = kept[kept.length - 1];
    if (last && last.timestamp - candidate.timestamp < MIN_READING_GAP_MS) continue;
    kept.push(candidate);
  }
  return kept.reverse();
}
