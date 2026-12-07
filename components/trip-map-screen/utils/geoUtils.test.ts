import { Coordinate } from "../types";
import { calculateDistance, nearestRouteIndex } from "./geoUtils";

const ROUTE: Coordinate[] = [
  { latitude: 18.40, longitude: -69.90 },
  { latitude: 18.41, longitude: -69.91 },
  { latitude: 18.42, longitude: -69.92 },
];

describe("nearestRouteIndex", () => {
  it("devuelve el índice de la coordenada más cercana", () => {
    expect(nearestRouteIndex(ROUTE, { latitude: 18.40, longitude: -69.90 })).toBe(0);
    expect(nearestRouteIndex(ROUTE, { latitude: 18.42, longitude: -69.92 })).toBe(2);
    // Punto claramente más próximo al primer elemento.
    expect(nearestRouteIndex(ROUTE, { latitude: 18.401, longitude: -69.901 })).toBe(0);
    // Punto claramente más próximo al último elemento.
    expect(nearestRouteIndex(ROUTE, { latitude: 18.419, longitude: -69.919 })).toBe(2);
  });

  it("devuelve 0 con ruta vacía", () => {
    expect(nearestRouteIndex([], { latitude: 18.4, longitude: -69.9 })).toBe(0);
  });

  it("devuelve 0 con destino inválido", () => {
    expect(nearestRouteIndex(ROUTE, null as any)).toBe(0);
    expect(nearestRouteIndex(ROUTE, { latitude: null, longitude: null } as any)).toBe(0);
  });

  it("ignora coordenadas corruptas de la ruta", () => {
    const dirty = [null, { latitude: 18.41, longitude: -69.91 }, undefined] as any[];
    expect(nearestRouteIndex(dirty, { latitude: 18.41, longitude: -69.91 })).toBe(1);
  });
});

describe("calculateDistance", () => {
  it("da 0 entre el mismo punto", () => {
    const p = { latitude: 18.41, longitude: -69.91 };
    expect(calculateDistance(p, p)).toBe(0);
  });

  it("devuelve Infinity con coordenadas inválidas", () => {
    expect(calculateDistance(null as any, { latitude: 1, longitude: 1 })).toBe(Infinity);
    expect(calculateDistance({ latitude: 1, longitude: 1 }, null as any)).toBe(Infinity);
  });
});
