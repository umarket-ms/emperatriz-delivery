import { renderHook, act } from "@testing-library/react-native";
import { AssignmentType } from "@/utils/enum";
import { Coordinate, WaypointGroup } from "../types";
import { useSimulation } from "./useSimulation";

const ROUTE: Coordinate[] = [
  { latitude: 18.40, longitude: -69.90 },
  { latitude: 18.41, longitude: -69.91 },
  { latitude: 18.42, longitude: -69.92 },
  { latitude: 18.43, longitude: -69.93 },
];

const waypoint = (latitude: number, longitude: number): WaypointGroup => ({
  coordinate: { latitude, longitude },
  deliveries: [] as any,
  type: AssignmentType.DELIVERY,
  count: 1,
  isFirstInRoute: false,
  isLastInRoute: false,
});

// Parada 1 más cercana al primer tercio de la ruta; parada 2 al final.
const WAYPOINTS: WaypointGroup[] = [
  waypoint(18.41, -69.91),
  waypoint(18.43, -69.93),
];

interface Harness {
  sendToMap: jest.Mock;
  onPositionUpdate: jest.Mock;
  onIndexUpdate: jest.Mock;
  onRemainingUpdate: jest.Mock;
}

type SimulationParams = Parameters<typeof useSimulation>[0];

function setup(overrides: Partial<SimulationParams> = {}) {
  const harness: Harness = {
    sendToMap: jest.fn(),
    onPositionUpdate: jest.fn(),
    onIndexUpdate: jest.fn(),
    onRemainingUpdate: jest.fn(),
  };

  const params: SimulationParams = {
    sendToMap: harness.sendToMap,
    routeCoordinates: ROUTE,
    totalDistance: 4000,
    totalDuration: 600,
    groupedWaypoints: WAYPOINTS,
    currentTargetGroupIndex: 0,
    onPositionUpdate: harness.onPositionUpdate,
    onIndexUpdate: harness.onIndexUpdate,
    onRemainingUpdate: harness.onRemainingUpdate,
    ...overrides,
  };

  const view = renderHook((p: SimulationParams) => useSimulation(p), {
    initialProps: params,
  });
  return { view, harness, params };
}

describe("useSimulation", () => {
  it("salta a la parada que es destino actual", () => {
    const { view, harness } = setup();

    let ok = true;
    act(() => {
      ok = view.result.current.stepToTargetGroup();
    });

    expect(ok).toBe(true);
    expect(harness.onPositionUpdate).toHaveBeenCalledWith(WAYPOINTS[0].coordinate);
    expect(harness.sendToMap).toHaveBeenCalledWith({
      type: "SET_VIEW",
      latitude: 18.41,
      longitude: -69.91,
      zoom: 15,
    });
  });

  it("actualiza índice y restantes según la posición sobre la geometría", () => {
    const { view, harness } = setup();

    act(() => {
      view.result.current.stepToTargetGroup();
    });

    // 18.41,-69.91 cae exactamente en ROUTE[1] → 1 de 4 = 25% recorrido.
    expect(harness.onIndexUpdate).toHaveBeenCalledWith(1);
    expect(harness.onRemainingUpdate).toHaveBeenCalledWith(3000, 450);
  });

  it("sigue a la parada destino cuando el índice avanza", () => {
    const { view, harness, params } = setup();

    view.rerender({ ...params, currentTargetGroupIndex: 1 });
    act(() => {
      view.result.current.stepToTargetGroup();
    });

    expect(harness.onPositionUpdate).toHaveBeenCalledWith(WAYPOINTS[1].coordinate);
    expect(harness.onIndexUpdate).toHaveBeenCalledWith(3);
    // 3 de 4 puntos recorridos → queda 25% de la ruta.
    expect(harness.onRemainingUpdate).toHaveBeenCalledWith(1000, 150);
  });

  it("devuelve false y no emite nada cuando ya no quedan paradas", () => {
    const { view, harness, params } = setup({ currentTargetGroupIndex: 2 });

    let ok = true;
    act(() => {
      ok = view.result.current.stepToTargetGroup();
    });

    expect(ok).toBe(false);
    expect(view.result.current.canStep).toBe(false);
    expect(harness.onPositionUpdate).not.toHaveBeenCalled();
    expect(harness.sendToMap).not.toHaveBeenCalled();
    expect(harness.onIndexUpdate).not.toHaveBeenCalled();
    expect(harness.onRemainingUpdate).not.toHaveBeenCalled();
  });

  it("expone canStep según queden paradas", () => {
    const { view, params } = setup({ currentTargetGroupIndex: 1 });
    expect(view.result.current.canStep).toBe(true);

    view.rerender({ ...params, currentTargetGroupIndex: 2 });
    expect(view.result.current.canStep).toBe(false);

    view.rerender({ ...params, currentTargetGroupIndex: -1 });
    expect(view.result.current.canStep).toBe(false);
  });

  it("sin geometría mueve el mensajero pero no calcula traza ni restantes", () => {
    const { view, harness } = setup({ routeCoordinates: [] });

    let ok = true;
    act(() => {
      ok = view.result.current.stepToTargetGroup();
    });

    expect(ok).toBe(true);
    expect(harness.onPositionUpdate).toHaveBeenCalledWith(WAYPOINTS[0].coordinate);
    expect(harness.sendToMap).toHaveBeenCalled();
    expect(harness.onIndexUpdate).not.toHaveBeenCalled();
    expect(harness.onRemainingUpdate).not.toHaveBeenCalled();
  });

  it("regresión: no avanza solo, aunque pase el tiempo", () => {
    jest.useFakeTimers();
    try {
      const { harness } = setup();

      act(() => {
        jest.advanceTimersByTime(60_000);
      });

      expect(harness.onPositionUpdate).not.toHaveBeenCalled();
      expect(harness.sendToMap).not.toHaveBeenCalled();
      expect(harness.onIndexUpdate).not.toHaveBeenCalled();
      expect(harness.onRemainingUpdate).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
