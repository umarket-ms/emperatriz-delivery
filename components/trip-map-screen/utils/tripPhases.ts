import { IDeliveryStatus } from "@/interfaces/delivery/deliveryStatus";
import { AssignmentType } from "@/utils/enum";

/**
 * Dos fases por assignment: iniciar y cerrar. No hay "Llegué" independiente
 * (el GPS ya indica la llegada en el panel de ruta) ni fase "Meta": al
 * terminar el último grupo simplemente no queda ninguna fase activa.
 *
 * Cada fase nombra la ACCIÓN que su modal ofrece, para que la etiqueta nunca
 * contradiga lo que el repartidor va a pulsar:
 *
 *   fase 0 «Iniciar Viaje»  → activa mientras NO salió (asignado, pendiente,
 *                             espera, programado) → modal con «En progreso»
 *   fase 1                  → activa desde que Salió (en progreso) y hasta
 *                             cerrar → modal con «Recoger»/«Entregado»
 *
 * Al cerrar, la fase 1 deja de ser accionable y muestra el RESULTADO
 * («Recogido»/«Entregado») en lugar de la acción.
 */
export type TripPhaseId = "PICKUP" | "FINISH";

export interface TripPhase {
  id: TripPhaseId;
  step: number;
  label: string;
}

export const TRIP_PHASES: readonly TripPhase[] = [
  { id: "PICKUP", step: 1, label: "Iniciar Viaje" },
  { id: "FINISH", step: 2, label: "Finalizar" },
];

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

/** La primera fase SIEMPRE es «Iniciar Viaje». La final nombra la acción
 * («Finalizar») mientras el envío sigue abierto y el resultado
 * («Recogido»/«Entregado») una vez cerrado. */
export function getPhaseLabel(
  phaseIndex: number,
  assignmentType?: AssignmentType | null,
  status?: string | null,
): string {
  if (phaseIndex === 0) return "Iniciar Viaje";
  if (phaseIndex === 1) {
    if (!isTerminalStatus(status)) return TRIP_PHASES[1].label;
    return assignmentType === AssignmentType.PICKUP ? "Recogido" : "Entregado";
  }
  return TRIP_PHASES[phaseIndex]?.label ?? "";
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
 * El corte entre fases es «¿ya salió a repartir?»: hasta que el estado pasa a
 * "en progreso" manda la fase 0 (cuyo modal ofrece salir); a partir de ahí
 * manda la fase 1 (cuyo modal ofrece cerrar). Un estado terminal también cae
 * en la fase 1, pero ya sin acción.
 *
 * Devuelve -1 cuando no hay viaje o ya no quedan grupos.
 */
export function resolveActivePhaseIndex(input: ActivePhaseInput): number {
  const { assignmentType, status, currentTargetGroupIndex, totalGroups } = input;

  if (totalGroups <= 0) return -1;
  if (currentTargetGroupIndex >= totalGroups) return -1;
  if (!assignmentType) return -1;

  if (isTerminalStatus(status)) return 1;
  if (status === IDeliveryStatus.IN_PROGRESS) return 1;
  return 0;
}

/**
 * Una fase sólo abre el modal si es la fase VIGENTE para ese estado y el
 * envío sigue abierto. La primera condición es la que impide que
 * «Iniciar Viaje» ofrezca «Entregado»: si el estado ya es "en progreso", la
 * fase vigente es la 2, no la 1.
 */
export function isPhaseActionable(
  phaseIndex: number,
  input: ActivePhaseInput,
): boolean {
  if (phaseIndex < 0 || phaseIndex >= TRIP_PHASES.length) return false;
  if (phaseIndex !== resolveActivePhaseIndex(input)) return false;
  return !isTerminalStatus(input.status);
}
