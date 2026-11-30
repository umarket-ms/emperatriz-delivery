import { IDeliveryStatus } from "@/interfaces/delivery/deliveryStatus";
import { AssignmentType } from "@/utils/enum";

/**
 * Tres fases por assignment: recoger, ir al destino y cerrar. No hay "Llegué"
 * independiente (el GPS ya indica la llegada en el panel de ruta) ni fase
 * "Meta": al terminar el último grupo simplemente no queda ninguna fase activa.
 */
export type TripPhaseId = "PICKUP" | "EN_ROUTE" | "FINISH";

export interface TripPhase {
  id: TripPhaseId;
  step: number;
  label: string;
}

export const TRIP_PHASES: readonly TripPhase[] = [
  { id: "PICKUP", step: 1, label: "Iniciar Viaje" },
  { id: "EN_ROUTE", step: 2, label: "En camino" },
  { id: "FINISH", step: 3, label: "Finalizar" },
];

/** La primera fase SIEMPRE es «Iniciar Viaje»: desde ahí se sale de camino a
 * recoger o a entregar. Solo la fase final depende del tipo de envío. */
export function getPhaseLabel(
  phaseIndex: number,
  assignmentType?: AssignmentType | null,
): string {
  if (phaseIndex === 0) return "Iniciar Viaje";
  if (phaseIndex === 2) {
    return assignmentType === AssignmentType.PICKUP ? "Recogido" : "Entregado";
  }
  return TRIP_PHASES[phaseIndex]?.label ?? "";
}

/** Estados que cierran un grupo y hacen avanzar `currentTargetGroupIndex`. */
const TERMINAL_STATUSES: readonly string[] = [
  IDeliveryStatus.DELIVERED,
  IDeliveryStatus.CANCELLED,
  IDeliveryStatus.RETURNED,
  IDeliveryStatus.SCHEDULED,
];

export function isTerminalStatus(status?: string | null): boolean {
  return !!status && TERMINAL_STATUSES.includes(status);
}

export interface ActivePhaseInput {
  assignmentType?: AssignmentType | null;
  status?: string | null;
  isTraveling?: boolean; // se ignora: no debe bloquear el stepper entre grupos
  currentTargetGroupIndex: number;
  totalGroups: number;
}

/**
 * Deriva la fase activa SOLO del estado del grupo actual, nunca del tracking
 * GPS global: `isTraveling` se apaga al llegar al destino del envío anterior y
 * hacía que el siguiente envío "en progreso" cayera en la fase terminal.
 *
 * Devuelve -1 cuando no hay viaje o ya no quedan grupos.
 */
export function resolveActivePhaseIndex(input: ActivePhaseInput): number {
  const { assignmentType, status, currentTargetGroupIndex, totalGroups } = input;

  if (totalGroups <= 0) return -1;
  if (currentTargetGroupIndex >= totalGroups) return -1;
  if (!assignmentType) return -1;

  if (isTerminalStatus(status)) return 2;
  if (status === IDeliveryStatus.IN_PROGRESS) return 1;
  return 0;
}

/**
 * Solo la fase activa con un estado no terminal abre el modal de cambio de
 * estado. La fase final es un indicador: el cierre se hace desde la anterior.
 */
export function isPhaseActionable(
  phaseIndex: number,
  input: ActivePhaseInput,
): boolean {
  if (phaseIndex < 0 || phaseIndex >= TRIP_PHASES.length) return false;
  if (phaseIndex === 2) return false; // fase final: indicador, no acción
  return !isTerminalStatus(input.status);
}
