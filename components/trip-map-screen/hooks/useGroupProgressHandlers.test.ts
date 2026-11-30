import { progressionReducer, type ProgressionState } from "./useGroupProgressHandlers";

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
