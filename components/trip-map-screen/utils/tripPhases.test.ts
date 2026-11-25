import { IDeliveryStatus } from "@/interfaces/delivery/deliveryStatus";
import { AssignmentType } from "@/utils/enum";
import {
  isPhaseActionable,
  isTerminalStatus,
  resolveActivePhaseIndex,
  TRIP_PHASES,
  type ActivePhaseInput,
} from "./tripPhases";

const baseInput: ActivePhaseInput = {
  assignmentType: AssignmentType.PICKUP,
  status: IDeliveryStatus.ASSIGNED,
  isTraveling: false,
  currentTargetGroupIndex: 0,
  totalGroups: 2,
};

const phaseAt = (overrides: Partial<ActivePhaseInput>): number =>
  resolveActivePhaseIndex({ ...baseInput, ...overrides });

describe("TRIP_PHASES", () => {
  it("define las seis fases en orden con las etiquetas de paquetería", () => {
    expect(TRIP_PHASES.map((phase) => phase.label)).toEqual([
      "Ir a recoger",
      "Recogido",
      "En camino",
      "Llegué",
      "Entregado",
      "Meta",
    ]);
    expect(TRIP_PHASES.map((phase) => phase.step)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe("resolveActivePhaseIndex", () => {
  it("no marca ninguna fase cuando no hay viaje", () => {
    expect(phaseAt({ totalGroups: 0, assignmentType: null, status: null })).toBe(-1);
    expect(phaseAt({ assignmentType: null, status: null })).toBe(-1);
  });

  it("recogida asignada o pendiente -> Ir a recoger", () => {
    expect(phaseAt({ status: IDeliveryStatus.ASSIGNED })).toBe(0);
    expect(phaseAt({ status: IDeliveryStatus.PENDING })).toBe(0);
  });

  it("recogida en progreso -> Recogido", () => {
    expect(phaseAt({ status: IDeliveryStatus.IN_PROGRESS })).toBe(1);
  });

  it("recogida terminal -> En camino", () => {
    expect(phaseAt({ status: IDeliveryStatus.DELIVERED })).toBe(2);
  });

  it("entrega sin iniciar -> En camino", () => {
    expect(
      phaseAt({
        assignmentType: AssignmentType.DELIVERY,
        status: IDeliveryStatus.ASSIGNED,
        isTraveling: true,
      }),
    ).toBe(2);
  });

  it("entrega en progreso con viaje en curso -> Llegué", () => {
    expect(
      phaseAt({
        assignmentType: AssignmentType.DELIVERY,
        status: IDeliveryStatus.IN_PROGRESS,
        isTraveling: true,
      }),
    ).toBe(3);
  });

  it("entrega en progreso tras llegar al destino -> Entregado", () => {
    expect(
      phaseAt({
        assignmentType: AssignmentType.DELIVERY,
        status: IDeliveryStatus.IN_PROGRESS,
        isTraveling: false,
      }),
    ).toBe(4);
  });

  it("entrega cerrada -> Entregado", () => {
    expect(
      phaseAt({
        assignmentType: AssignmentType.DELIVERY,
        status: IDeliveryStatus.DELIVERED,
      }),
    ).toBe(4);
  });

  it("índice agotado -> Meta", () => {
    expect(phaseAt({ currentTargetGroupIndex: 2, totalGroups: 2 })).toBe(5);
  });
});

describe("isTerminalStatus", () => {
  it("reconoce los estados que cierran un grupo", () => {
    expect(isTerminalStatus(IDeliveryStatus.DELIVERED)).toBe(true);
    expect(isTerminalStatus(IDeliveryStatus.CANCELLED)).toBe(true);
    expect(isTerminalStatus(IDeliveryStatus.RETURNED)).toBe(true);
    expect(isTerminalStatus(IDeliveryStatus.SCHEDULED)).toBe(true);
  });

  it("no trata el progreso o la espera como terminales", () => {
    expect(isTerminalStatus(IDeliveryStatus.IN_PROGRESS)).toBe(false);
    expect(isTerminalStatus(IDeliveryStatus.ON_HOLD)).toBe(false);
    expect(isTerminalStatus(null)).toBe(false);
  });
});

describe("isPhaseActionable", () => {
  it("permite abrir el modal solo en fases con estado vigente", () => {
    expect(isPhaseActionable(0, baseInput)).toBe(true);
    expect(isPhaseActionable(1, { ...baseInput, status: IDeliveryStatus.IN_PROGRESS })).toBe(true);
  });

  it("bloquea la meta, los estados terminales y una fase inexistente", () => {
    expect(isPhaseActionable(5, baseInput)).toBe(false);
    expect(isPhaseActionable(-1, baseInput)).toBe(false);
    expect(isPhaseActionable(4, { ...baseInput, status: IDeliveryStatus.DELIVERED })).toBe(false);
  });
});
