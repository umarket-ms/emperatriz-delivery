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
  it("define dos fases y ninguna meta", () => {
    expect(TRIP_PHASES.map((phase) => phase.label)).toEqual([
      "Iniciar Viaje",
      "Finalizar",
    ]);
    expect(TRIP_PHASES.map((phase) => phase.step)).toEqual([1, 2]);
    expect(TRIP_PHASES.map((phase) => phase.id)).toEqual([
      "PICKUP",
      "FINISH",
    ]);
  });

  it("la fase 1 siempre es Iniciar Viaje, sin importar el estado", () => {
    expect(getPhaseLabel(0, AssignmentType.PICKUP)).toBe("Iniciar Viaje");
    expect(getPhaseLabel(0, AssignmentType.DELIVERY)).toBe("Iniciar Viaje");
    expect(
      getPhaseLabel(0, AssignmentType.DELIVERY, IDeliveryStatus.IN_PROGRESS),
    ).toBe("Iniciar Viaje");
  });

  it("la fase 2 nombra la acción mientras siga abierta y el resultado al cerrar", () => {
    expect(getPhaseLabel(1, AssignmentType.DELIVERY, IDeliveryStatus.IN_PROGRESS)).toBe(
      "Finalizar",
    );
    expect(getPhaseLabel(1, AssignmentType.DELIVERY)).toBe("Finalizar");
    expect(getPhaseLabel(1, AssignmentType.DELIVERY, IDeliveryStatus.DELIVERED)).toBe(
      "Entregado",
    );
    expect(getPhaseLabel(1, AssignmentType.PICKUP, IDeliveryStatus.DELIVERED)).toBe(
      "Recogido",
    );
  });

  it("no devuelve etiqueta para un índice fuera de rango", () => {
    expect(getPhaseLabel(2, AssignmentType.DELIVERY)).toBe("");
  });
});

describe("resolveActivePhaseIndex", () => {
  it("no marca ninguna fase cuando no hay viaje o ya se terminó", () => {
    expect(phaseAt({ totalGroups: 0, assignmentType: null, status: null })).toBe(-1);
    expect(phaseAt({ assignmentType: null, status: null })).toBe(-1);
    expect(phaseAt({ currentTargetGroupIndex: 2, totalGroups: 2 })).toBe(-1);
  });

  it("antes de salir → Iniciar Viaje", () => {
    expect(phaseAt({ status: IDeliveryStatus.ASSIGNED })).toBe(0);
    expect(phaseAt({ status: IDeliveryStatus.PENDING })).toBe(0);
    expect(phaseAt({ status: IDeliveryStatus.ON_HOLD })).toBe(0);
    expect(phaseAt({ status: IDeliveryStatus.SCHEDULED })).toBe(1);
  });

  it("en progreso → fase 2, SIN depender del GPS", () => {
    expect(phaseAt({ status: IDeliveryStatus.IN_PROGRESS, isTraveling: true })).toBe(1);
    expect(phaseAt({ status: IDeliveryStatus.IN_PROGRESS, isTraveling: false })).toBe(1);
  });

  it("terminal → fase 2", () => {
    expect(phaseAt({ status: IDeliveryStatus.DELIVERED })).toBe(1);
    expect(
      phaseAt({
        assignmentType: AssignmentType.DELIVERY,
        status: IDeliveryStatus.DELIVERED,
      }),
    ).toBe(1);
    expect(phaseAt({ status: IDeliveryStatus.CANCELLED })).toBe(1);
    expect(phaseAt({ status: IDeliveryStatus.RETURNED })).toBe(1);
  });

  it("regresión: tras entregar el grupo 1, el grupo 2 sin iniciar vuelve a Iniciar Viaje", () => {
    const delivered = phaseAt({
      assignmentType: AssignmentType.DELIVERY,
      status: IDeliveryStatus.DELIVERED,
      currentTargetGroupIndex: 0,
      isTraveling: false,
    });
    expect(delivered).toBe(1);

    const next = phaseAt({
      assignmentType: AssignmentType.DELIVERY,
      status: IDeliveryStatus.ASSIGNED,
      currentTargetGroupIndex: 1,
      // El GPS del envío anterior ya llegó a destino; no debe bloquear.
      isTraveling: false,
    });
    expect(next).toBe(0);
    expect(
      isPhaseActionable(next, {
        ...baseInput,
        assignmentType: AssignmentType.DELIVERY,
        status: IDeliveryStatus.ASSIGNED,
        currentTargetGroupIndex: 1,
      }),
    ).toBe(true);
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
  it("la fase 1 se ofrece sólo mientras su modal pueda sacar «En progreso»", () => {
    expect(isPhaseActionable(0, baseInput)).toBe(true);
    expect(isPhaseActionable(0, { ...baseInput, status: IDeliveryStatus.PENDING })).toBe(true);
    expect(isPhaseActionable(0, { ...baseInput, status: IDeliveryStatus.ON_HOLD })).toBe(true);
  });

  it("NUNCA: «Iniciar Viaje» abierto con «Entregado» en el modal", () => {
    // Regresión del bug: "en progreso" caía en la fase 1, así que el botón
    // «Iniciar Viaje» abría un modal cuya opción era «Entregado».
    const enProgreso = { ...baseInput, status: IDeliveryStatus.IN_PROGRESS };
    expect(resolveActivePhaseIndex(enProgreso)).toBe(1);
    expect(isPhaseActionable(0, enProgreso)).toBe(false);
    // Y la fase vigente sí ofrece el cierre.
    expect(isPhaseActionable(1, enProgreso)).toBe(true);
    expect(getPhaseLabel(1, AssignmentType.DELIVERY, IDeliveryStatus.IN_PROGRESS)).toBe(
      "Finalizar",
    );
  });

  it("la fase 2 es botón mientras siga abierta y sólo indicador al cerrar", () => {
    expect(isPhaseActionable(1, { ...baseInput, status: IDeliveryStatus.IN_PROGRESS })).toBe(true);
    expect(isPhaseActionable(1, { ...baseInput, status: IDeliveryStatus.DELIVERED })).toBe(false);
    expect(isPhaseActionable(1, { ...baseInput, status: IDeliveryStatus.CANCELLED })).toBe(false);
  });

  it("bloquea una fase inexistente", () => {
    expect(isPhaseActionable(2, baseInput)).toBe(false);
    expect(isPhaseActionable(3, baseInput)).toBe(false);
    expect(isPhaseActionable(-1, baseInput)).toBe(false);
  });
});
