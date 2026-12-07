import { renderHook } from "@testing-library/react-native";
import { AssignmentType } from "@/utils/enum";
import { resolveActivePhaseIndex } from "../utils/tripPhases";
import { WaypointGroup } from "../types";
import {
  progressionReducer,
  useGroupProgressHandlers,
  type ProgressionAction,
  type ProgressionState,
} from "./useGroupProgressHandlers";

const initial: ProgressionState = {
  currentTargetGroupIndex: 0,
  completedDeliveryIds: new Set<string>(),
  deliveryStatusOverrides: new Map<string, string>([["1", "asignado"]]),
};

describe("progressionReducer", () => {
  it("cierra el grupo y avanza en un único dispatch", () => {
    const next = progressionReducer(initial, {
      type: "COMPLETE_GROUP",
      ids: ["1"],
      newStatus: "entregado",
      nextIndex: 1,
    });

    expect(next.currentTargetGroupIndex).toBe(1);
    expect(next.completedDeliveryIds.has("1")).toBe(true);
    expect(next.deliveryStatusOverrides.get("1")).toBe("entregado");
    // El estado anterior no se mutó.
    expect(initial.currentTargetGroupIndex).toBe(0);
    expect(initial.deliveryStatusOverrides.get("1")).toBe("asignado");
  });

  it("permite permanecer en el grupo si quedan envíos vigentes", () => {
    const next = progressionReducer(initial, {
      type: "COMPLETE_GROUP",
      ids: ["1"],
      newStatus: "entregado",
      nextIndex: 0,
    });
    expect(next.currentTargetGroupIndex).toBe(0);
    expect(next.deliveryStatusOverrides.get("1")).toBe("entregado");
  });
});

const delivery = (id: string, title: string) =>
  ({ id, type: AssignmentType.DELIVERY, deliveryStatus: { title } }) as any;

const group = (...deliveries: any[]): WaypointGroup => ({
  coordinate: { latitude: 18.4, longitude: -69.9 },
  deliveries,
  type: AssignmentType.DELIVERY,
  count: deliveries.length,
  isFirstInRoute: false,
  isLastInRoute: false,
});

/** Monta el hook y devuelve el dispatch espiado. */
function mountReanchor(state: ProgressionState, groups: WaypointGroup[]) {
  const dispatch = jest.fn() as unknown as React.Dispatch<ProgressionAction>;
  renderHook(() =>
    useGroupProgressHandlers({
      progression: state,
      dispatch,
      setIsTraveling: jest.fn(),
      setTripDeliveries: jest.fn(),
      groupedWaypoints: groups,
      tripDeliveries: [],
      setGroupStatusModalParams: jest.fn(),
      setGroupStatusModalVisible: jest.fn(),
    }),
  );
  return dispatch as unknown as jest.Mock;
}

describe("reanclaje de currentTargetGroupIndex", () => {
  it("regresión: al cerrar un assignment el stepper vuelve a Iniciar Viaje", () => {
    // Cierra el grupo 1 de [1, 2]: el índice avanza a 1 y, como la entrega
    // cerrada sale de tripDeliveries, su waypoint desaparece y la lista se
    // queda con un solo grupo. Sin reanclaje el índice 1 >= 1 cae en -1 y
    // el stepper se queda sin píldora activa.
    const groupsBefore = [group(delivery("1", "asignado")), group(delivery("2", "asignado"))];
    const afterClose = progressionReducer(
      {
        currentTargetGroupIndex: 0,
        completedDeliveryIds: new Set<string>(),
        deliveryStatusOverrides: new Map<string, string>(),
      },
      { type: "COMPLETE_GROUP", ids: ["1"], newStatus: "entregado", nextIndex: 1 },
    );
    expect(afterClose.currentTargetGroupIndex).toBe(1);

    const groupsAfter = [group(delivery("2", "asignado"))];
    const dispatch = mountReanchor(afterClose, groupsAfter);

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ type: "SET_TARGET_INDEX", index: 0 });

    // Con el índice reanclado, la fase vigente vuelve a ser la 1.
    const phase = resolveActivePhaseIndex({
      assignmentType: AssignmentType.DELIVERY,
      status: "asignado",
      currentTargetGroupIndex: 0,
      totalGroups: 1,
    });
    expect(phase).toBe(0);
  });

  it("reancla al primer grupo que siga abierto", () => {
    const dispatch = mountReanchor(
      {
        currentTargetGroupIndex: 3,
        completedDeliveryIds: new Set<string>(),
        deliveryStatusOverrides: new Map<string, string>(),
      },
      [group(delivery("1", "entregado")), group(delivery("2", "asignado"))],
    );

    expect(dispatch).toHaveBeenCalledWith({ type: "SET_TARGET_INDEX", index: 1 });
  });

  it("no toca el índice cuando el viaje terminó: ninguna fase activa", () => {
    const dispatch = mountReanchor(
      {
        currentTargetGroupIndex: 1,
        completedDeliveryIds: new Set<string>(),
        deliveryStatusOverrides: new Map<string, string>(),
      },
      [group(delivery("1", "entregado"))],
    );

    expect(dispatch).not.toHaveBeenCalled();
  });

  it("no toca el índice mientras siga dentro de la lista", () => {
    const dispatch = mountReanchor(
      {
        currentTargetGroupIndex: 1,
        completedDeliveryIds: new Set<string>(),
        deliveryStatusOverrides: new Map<string, string>(),
      },
      [group(delivery("1", "entregado")), group(delivery("2", "asignado"))],
    );

    expect(dispatch).not.toHaveBeenCalled();
  });

  it("no hace nada sin grupos (pantalla vacía)", () => {
    const dispatch = mountReanchor(
      {
        currentTargetGroupIndex: 1,
        completedDeliveryIds: new Set<string>(),
        deliveryStatusOverrides: new Map<string, string>(),
      },
      [],
    );

    expect(dispatch).not.toHaveBeenCalled();
  });

  it("usa el estado local antes que el del backend", () => {
    // El override dice que el grupo 1 sigue abierto aunque la API lo traiga
    // cerrado: el reanclaje no debe saltárselo.
    const dispatch = mountReanchor(
      {
        currentTargetGroupIndex: 2,
        completedDeliveryIds: new Set<string>(),
        deliveryStatusOverrides: new Map<string, string>([["1", "en progreso"]]),
      },
      [group(delivery("1", "asignado")), group(delivery("2", "asignado"))],
    );

    expect(dispatch).toHaveBeenCalledWith({ type: "SET_TARGET_INDEX", index: 0 });
  });
});
