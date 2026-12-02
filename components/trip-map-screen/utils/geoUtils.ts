import { Coordinate } from "../types";

export function calculateDistance(
  coord1: Coordinate,
  coord2: Coordinate,
): number {
  if (!coord1 || coord1.latitude == null || coord1.longitude == null) {
    console.log("[calculateDistance] coord1 inválida", JSON.stringify(coord1));
    return Infinity;
  }
  if (!coord2 || coord2.latitude == null || coord2.longitude == null) {
    console.log("[calculateDistance] coord2 inválida", JSON.stringify(coord2));
    return Infinity;
  }
  const R = 6371e3;
  const φ1 = (coord1.latitude * Math.PI) / 180;
  const φ2 = (coord2.latitude * Math.PI) / 180;
  const Δφ = ((coord2.latitude - coord1.latitude) * Math.PI) / 180;
  const Δλ = ((coord2.longitude - coord1.longitude) * Math.PI) / 180;
  const a =
    Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function simulateDeviation(coord: Coordinate): Coordinate {
  if (!coord) {
    console.log("[simulateDeviation] coord null");
    return coord;
  }
  if (Math.random() > 0.9) {
    const deviationAmount = 0.0005;
    return {
      latitude: coord.latitude + (Math.random() - 0.5) * deviationAmount,
      longitude: coord.longitude + (Math.random() - 0.5) * deviationAmount,
    };
  }
  return coord;
}

/**
 * Índice de la coordenada de `route` más cercana a `target`.
 *
 * Es el mismo criterio que ya usan el seguimiento GPS y el trazado de la ruta
 * para saber en qué punto de la geometría va el mensajero: sirve para que un
 * salto de posición (simulación) actualice la traza y los restantes igual que
 * lo haría un desplazamiento real.
 *
 * Devuelve 0 si la ruta está vacía o el destino es inválido.
 */
export function nearestRouteIndex(
  route: Coordinate[],
  target: Coordinate,
): number {
  if (!route || route.length === 0) return 0;
  if (!target || target.latitude == null || target.longitude == null) return 0;

  let nearest = 0;
  let minDistance = Infinity;
  route.forEach((coord, index) => {
    if (!coord || coord.latitude == null || coord.longitude == null) return;
    const distance = calculateDistance(target, coord);
    if (distance < minDistance) {
      minDistance = distance;
      nearest = index;
    }
  });
  return nearest;
}
