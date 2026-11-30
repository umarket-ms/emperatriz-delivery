import { IDeliveryStatus } from "@/interfaces/delivery/deliveryStatus";
import { AssignmentType } from "@/utils/enum";
import {
  getPhaseLabel,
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
  it("define tres fases y ninguna meta", () => {
    expect(TRIP_PHASES.map((phase) => phase.label)).toEqual([
      "Iniciar Viaje",
      "En camino",
      "Finalizar",
    ]);
    expect(TRIP_PHASES.map((phase) => phase.step)).toEqual([1, 2, 3]);
    expect(TRIP_PHASES.map((phase) => phase.id)).toEqual([
      "PICKUP",
      "EN_ROUTE",
      "FINISH",
    ]);
  });

  it("la primera fase es siempre Iniciar Viaje y la final depende del tipo", () => {
    expect(getPhaseLabel(0, AssignmentType.PICKUP)).toBe("Iniciar Viaje");
    expect(getPhaseLabel(0, AssignmentType.DELIVERY)).toBe("Iniciar Viaje");
    expect(getPhaseLabel(1, AssignmentType.DELIVERY)).toBe("En camino");
    expect(getPhaseLabel(2, AssignmentType.DELIVERY)).toBe("Entregado");
    expect(getPhaseLabel(2, AssignmentType.PICKUP)).toBe("Recogido");
  });
});

describe("resolveActivePhaseIndex", () => {
  it("no marca ninguna fase cuando no hay viaje o ya se terminó", () => {
    expect(phaseAt({ totalGroups: 0, assignmentType: null, status: null })).toBe(-1);
    expect(phaseAt({ assignmentType: null, status: null })).toBe(-1);
    expect(phaseAt({ currentTargetGroupIndex: 2, totalGroups: 2 })).toBe(-1);
  });

  it("asignado/pendiente -> Recoger", () => {
    expect(phaseAt({ status: IDeliveryStatus.ASSIGNED })).toBe(0);
    expect(phaseAt({ status: IDeliveryStatus.PENDING })).toBe(0);
  });

  it("en progreso -> En camino, SIN depender del GPS", () => {
    expect(phaseAt({ status: IDeliveryStatus.IN_PROGRESS, isTraveling: true })).toBe(1);
    expect(phaseAt({ status: IDeliveryStatus.IN_PROGRESS, isTraveling: false })).toBe(1);
  });

  it("terminal -> Finalizar", () => {
    expect(phaseAt({ status: IDeliveryStatus.DELIVERED })).toBe(2);
    expect(
      phaseAt({
        assignmentType: AssignmentType.DELIVERY,
        status: IDeliveryStatus.DELIVERED,
      }),
    ).toBe(2);
  });

  it("regresión: tras entregar el grupo 1, iniciar el grupo 2 vuelve a En camino", () => {
    const delivered = phaseAt({
      assignmentType: AssignmentType.DELIVERY,
      status: IDeliveryStatus.DELIVERED,
      currentTargetGroupIndex: 0,
      isTraveling: false,
    });
    expect(delivered).toBe(2);

    const next = phaseAt({
      assignmentType: AssignmentType.DELIVERY,
      status: IDeliveryStatus.IN_PROGRESS,
      currentTargetGroupIndex: 1,
      // El GPS del envío anterior ya llegó a destino; no debe bloquear.
      isTraveling: false,
    });
    expect(next).toBe(1);
    expect(isPhaseActionable(next, {
      ...baseInput,
      assignmentType: AssignmentType.DELIVERY,
      status: IDeliveryStatus.IN_PROGRESS,
      currentTargetGroupIndex: 1,
    })).toBe(true);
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
  it("permite abrir el modal solo en fases vigentes", () => {
    expect(isPhaseActionable(0, baseInput)).toBe(true);
    expect(isPhaseActionable(1, { ...baseInput, status: IDeliveryStatus.IN_PROGRESS })).toBe(true);
  });

  it("bloquea la fase final, los estados terminales y una fase inexistente", () => {
    expect(isPhaseActionable(2, baseInput)).toBe(false);
    expect(isPhaseActionable(2, { ...baseInput, status: IDeliveryStatus.DELIVERED })).toBe(false);
    expect(isPhaseActionable(3, baseInput)).toBe(false);
    expect(isPhaseActionable(-1, baseInput)).toBe(false);
  });
});
