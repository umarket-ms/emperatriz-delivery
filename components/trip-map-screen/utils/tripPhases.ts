import { IDeliveryStatus } from "@/interfaces/delivery/deliveryStatus";
import { AssignmentType } from "@/utils/enum";

/**
 * Fases del viaje, inspiradas en el stepper de driver-app pero adaptadas a la
 * recogida y entrega de paquetes. Los pasos 1-2 describen la recogida, los
 * pasos 3-5 la entrega y el paso 6 es la meta (fin del viaje).
 */
export type TripPhaseId =
  | "GO_PICKUP"
  | "PICKED_UP"
  | "EN_ROUTE"
  | "ARRIVED"
  | "DELIVERED"
  | "META";

export interface TripPhase {
  id: TripPhaseId;
  step: number;
  label: string;
}

export const TRIP_PHASES: readonly TripPhase[] = [
  { id: "GO_PICKUP", step: 1, label: "Ir a recoger" },
  { id: "PICKED_UP", step: 2, label: "Recogido" },
  { id: "EN_ROUTE", step: 3, label: "En camino" },
  { id: "ARRIVED", step: 4, label: "Llegué" },
  { id: "DELIVERED", step: 5, label: "Entregado" },
  { id: "META", step: 6, label: "Meta" },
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

export interface ActivePhaseInput {
  assignmentType?: AssignmentType | null;
  status?: string | null;
  isTraveling: boolean;
  currentTargetGroupIndex: number;
  totalGroups: number;
}

/**
 * Deriva la fase activa a partir del estado existente del viaje. No introduce
 * estado nuevo: el backend sigue siendo la fuente de verdad, por lo que un
 * cambio de estado externo (SSE, otra sesión) se refleja automáticamente.
 *
 * Devuelve -1 cuando no hay viaje (todos los botones quedan como círculos).
 */
export function resolveActivePhaseIndex(input: ActivePhaseInput): number {
  const {
    assignmentType,
    status,
    isTraveling,
    currentTargetGroupIndex,
    totalGroups,
  } = input;

  if (totalGroups <= 0) return -1;
  if (currentTargetGroupIndex >= totalGroups) return 5; // Meta
  if (!assignmentType) return -1;

  if (assignmentType === AssignmentType.PICKUP) {
    if (status === IDeliveryStatus.IN_PROGRESS) return 1; // Recogido
    // Un grupo terminal aún no ha avanzado el índice: ya pasamos a "En camino".
    if (isTerminalStatus(status)) return 2;
    return 0; // Ir a recoger
  }

  // DELIVERY
  if (isTerminalStatus(status)) return 4; // Entregado
  if (status === IDeliveryStatus.IN_PROGRESS) {
    // isTraveling se apaga cuando el GPS detecta la llegada al destino.
    return isTraveling ? 3 : 4; // Llegué : Entregado
  }
  return 2; // En camino
}

/**
 * Solo la fase activa con un estado no terminal abre el modal de cambio de
 * estado. La meta y los estados cerrados son indicadores, no acciones.
 */
export function isPhaseActionable(
  phaseIndex: number,
  input: ActivePhaseInput,
): boolean {
  if (phaseIndex < 0 || phaseIndex >= TRIP_PHASES.length) return false;
  if (phaseIndex === 5) return false;
  return !isTerminalStatus(input.status);
}
