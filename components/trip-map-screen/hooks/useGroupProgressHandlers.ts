import { useCallback, useEffect } from "react";
import { DeliveryItemAdapter } from "@/interfaces/delivery/deliveryAdapters";
import { IDeliveryStatus } from "@/interfaces/delivery/deliveryStatus";
import { AssignmentType } from "@/utils/enum";
import { WaypointGroup } from "../types";
import { isTerminalStatus } from "../utils/tripPhases";

export interface ProgressionState {
  currentTargetGroupIndex: number;
  completedDeliveryIds: Set<string>;
  deliveryStatusOverrides: Map<string, string>;
}

export type ProgressionAction =
  | { type: "RESET"; startIndex?: number }
  | { type: "SET_TARGET_INDEX"; index: number }
  | { type: "ADD_COMPLETED_IDS"; ids: string[] }
  | { type: "SET_STATUS_OVERRIDES"; updater: (prev: Map<string, string>) => Map<string, string> }
  /** Cierra un grupo y avanza al siguiente en UN solo dispatch: evita que un
   * setState posterior con un índice viejo sobreescriba el avance. */
  | { type: "COMPLETE_GROUP"; ids: string[]; newStatus: string; nextIndex: number };

export function progressionReducer(
  state: ProgressionState,
  action: ProgressionAction,
): ProgressionState {
  switch (action.type) {
    case "RESET":
      return {
        currentTargetGroupIndex: action.startIndex ?? 0,
        completedDeliveryIds: new Set(),
        deliveryStatusOverrides: new Map(),
      };
    case "SET_TARGET_INDEX":
      return { ...state, currentTargetGroupIndex: action.index };
    case "ADD_COMPLETED_IDS": {
      const next = new Set(state.completedDeliveryIds);
      action.ids.forEach((id) => next.add(id));
      return { ...state, completedDeliveryIds: next };
    }
    case "SET_STATUS_OVERRIDES":
      return { ...state, deliveryStatusOverrides: action.updater(state.deliveryStatusOverrides) };
    case "COMPLETE_GROUP": {
      const completed = new Set(state.completedDeliveryIds);
      const overrides = new Map(state.deliveryStatusOverrides);
      action.ids.forEach((id) => {
        completed.add(id);
        overrides.set(id, action.newStatus);
      });
      return {
        currentTargetGroupIndex: action.nextIndex,
        completedDeliveryIds: completed,
        deliveryStatusOverrides: overrides,
      };
    }
  }
}

export interface GroupProgressHandlersResult {
  handleProgressGroup: (deliveries: DeliveryItemAdapter[]) => void;
  handleGroupCompleted: (
    ids: string[],
    newStatus: string,
    freshDeliveries: DeliveryItemAdapter[],
  ) => void;
}

export interface GroupProgressHandlersParams {
  progression: ProgressionState;
  dispatch: React.Dispatch<ProgressionAction>;
  setIsTraveling: React.Dispatch<React.SetStateAction<boolean>>;
  setTripDeliveries: (deliveries: DeliveryItemAdapter[]) => void;
  groupedWaypoints: WaypointGroup[];
  tripDeliveries: DeliveryItemAdapter[];
  setGroupStatusModalParams: React.Dispatch<React.SetStateAction<{
    ids: string[];
    assignmentType: AssignmentType;
    groupTitle: string;
    currentStatus: string;
    totalAmount: number;
  } | null>>;
  setGroupStatusModalVisible: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useGroupProgressHandlers({
  progression,
  dispatch,
  setIsTraveling,
  setTripDeliveries,
  groupedWaypoints,
  tripDeliveries,
  setGroupStatusModalParams,
  setGroupStatusModalVisible,
}: GroupProgressHandlersParams): GroupProgressHandlersResult {
  const { currentTargetGroupIndex, deliveryStatusOverrides } = progression;

  // Reancla el índice cuando el grupo destino desaparece de la lista.
  //
  // Al cerrar un assignment su entrega sale de `tripDeliveries` y, con ella,
  // su waypoint de `groupedWaypoints` (el lookup por assignmentId ya no lo
  // encuentra). El índice sólo avanza, así que se queda apuntando más allá
  // del final: `resolveActivePhaseIndex` devuelve -1 y el stepper se queda
  // sin píldora activa, sin volver a «Iniciar Viaje», aunque aún haya otro
  // assignment pendiente.
  //
  // El RESET que dispara un cambio de `tripData` lo tapaba, pero sólo si el
  // recálculo de ruta llegaba a completarse: si volvía temprano (sin
  // ubicación, sin entregas pendientes, error) el índice quedaba clavado.
  //
  // Si NO queda ningún grupo abierto no se toca: es el viaje terminado y
  // ninguna fase debe estar activa.
  useEffect(() => {
    if (groupedWaypoints.length === 0) return;
    if (currentTargetGroupIndex < groupedWaypoints.length) return;

    const firstOpenIndex = groupedWaypoints.findIndex((group) =>
      group.deliveries?.some((d) => {
        if (!d) return false;
        const status = deliveryStatusOverrides.get(d.id) ?? d.deliveryStatus?.title;
        return !isTerminalStatus(status);
      }),
    );
    if (firstOpenIndex < 0) return;

    console.log(
      "[useGroupProgressHandlers] índice fuera de rango (" +
        currentTargetGroupIndex +
        " de " +
        groupedWaypoints.length +
        "), reanclando al primer grupo abierto:",
      firstOpenIndex,
    );
    dispatch({ type: "SET_TARGET_INDEX", index: firstOpenIndex });
  }, [currentTargetGroupIndex, deliveryStatusOverrides, groupedWaypoints, dispatch]);

  const handleProgressGroup = useCallback((deliveries: DeliveryItemAdapter[]) => {
    console.log("[TripMapScreen] handleProgressGroup llamado con deliveries:", deliveries);

    if (!Array.isArray(deliveries) || deliveries.length === 0) {
      console.log("[TripMapScreen] No se pueden progresar 0 entregas");
      return;
    }

    const first = deliveries[0];
    if (!first) {
      console.log("[TripMapScreen][DEBUG] handleProgressGroup: deliveries[0] es undefined/null");
      return;
    }

    console.log("[TripMapScreen] Progresando grupo de entregas:", deliveries);

    const type = deliveries[0].type;
    if (type == null) {
      console.log("[TripMapScreen][DEBUG] handleProgressGroup: deliveries[0].type es undefined/null");
    }
    const totalAmount = Math.ceil(deliveries.reduce(
      (sum, d) => sum + (d.deliveryCostInLocalCurrency || d.deliveryCost || 0) + (d.amountToBeCharged || 0),
      0,
    ) / 5) * 5;
    const label = type === AssignmentType.PICKUP ? "Recogida" : "Entrega";
    const client = deliveries[0].client;
    if (client == null) {
      console.log("[TripMapScreen][DEBUG] handleProgressGroup: deliveries[0].client es undefined/null");
    }
    const groupTitle =
      deliveries.length === 1
        ? `${label}: ${client}`
        : `${deliveries.length} ${label}s en este punto`;

    const firstId = deliveries[0].id;
    if (firstId == null) {
      console.log("[TripMapScreen][DEBUG] handleProgressGroup: deliveries[0].id es undefined/null");
    }
    if (!deliveries[0].deliveryStatus) {
      console.log("[TripMapScreen][DEBUG] handleProgressGroup: deliveries[0].deliveryStatus es undefined/null");
    }
    const currentStatus =
      deliveryStatusOverrides.get(firstId) ??
      deliveries[0].deliveryStatus.title;

    setGroupStatusModalParams({
      ids: deliveries.map((d) => d.id),
      assignmentType: type,
      groupTitle,
      currentStatus,
      totalAmount,
    });
    setGroupStatusModalVisible(true);
  }, [deliveryStatusOverrides, setGroupStatusModalParams, setGroupStatusModalVisible]);

  const handleGroupCompleted = useCallback((
    ids: string[],
    newStatus: string,
    freshDeliveries: DeliveryItemAdapter[],
  ) => {
    if (!Array.isArray(ids)) {
      console.log("[TripMapScreen][DEBUG] handleGroupCompleted: ids no es array", ids);
      return;
    }
    if (!newStatus) {
      console.log("[TripMapScreen][DEBUG] handleGroupCompleted: newStatus es null/undefined");
    }
    if (!Array.isArray(freshDeliveries)) {
      console.log("[TripMapScreen][DEBUG] handleGroupCompleted: freshDeliveries no es array", freshDeliveries);
      return;
    }

    const changedIds = new Set(ids);
    const terminalStatuses: string[] = [
      IDeliveryStatus.DELIVERED,
      IDeliveryStatus.CANCELLED,
      IDeliveryStatus.RETURNED,
      IDeliveryStatus.SCHEDULED,
    ];
    const isTerminal = terminalStatuses.includes(newStatus);
    const isStarting = newStatus === IDeliveryStatus.IN_PROGRESS;

    // El estado recién escrito manda aunque la API haya respondido con datos
    // aún no refrescados: así la fila terminada NO vuelve a entrar en la ruta.
    const statusOf = (d: DeliveryItemAdapter): string | null | undefined =>
      changedIds.has(d.id)
        ? newStatus
        : (deliveryStatusOverrides.get(d.id) ?? d.deliveryStatus?.title);

    const filteredDeliveries = freshDeliveries.filter(
      (d) => {
        if (!d) return false;
        const status = statusOf(d);
        if (status && terminalStatuses.includes(status)) return false;
        const isDelivery = d.type === 'DELIVERY';
        const lat = isDelivery ? d.destinyNominatimLat : d.originNominatimLat;
        const lng = isDelivery ? d.destinyNominatimLng : d.originNominatimLng;
        return lat != null && lng != null;
      },
    );
    const nullableCount = freshDeliveries.length - filteredDeliveries.length;
    if (nullableCount > 0) {
      console.log("[TripMapScreen][DEBUG] handleGroupCompleted: entregas filtradas (terminal/sin coordenadas):", nullableCount);
    }
    setTripDeliveries(filteredDeliveries);

    // El tracking es por envío, no global: al cerrar uno se apaga y al iniciar
    // el siguiente se enciende. Antes se quedaba encendido/apagado del anterior
    // y el stepper derivaba una fase terminal equivocada.
    setIsTraveling(isStarting);

    if (!isTerminal) return;

    // Si quedan envíos vigentes en el MISMO grupo (punto con varias paradas),
    // no avanzamos de grupo. Solo avanzamos cuando el grupo está cerrado.
    const currentGroup = groupedWaypoints[currentTargetGroupIndex];
    const hasPendingInGroup = currentGroup?.deliveries?.some(
      (d) => d && !changedIds.has(d.id) &&
        !terminalStatuses.includes(statusOf(d) ?? ""),
    );
    const nextIndex = hasPendingInGroup
      ? currentTargetGroupIndex
      : currentTargetGroupIndex + 1;

    dispatch({ type: "COMPLETE_GROUP", ids, newStatus, nextIndex });

    if (filteredDeliveries.length === 0) {
      console.log("[TripMapScreen] No quedan entregas activas, mostrando mapa vacío");
    }
  }, [dispatch, setIsTraveling, setTripDeliveries, groupedWaypoints, currentTargetGroupIndex, deliveryStatusOverrides]);

  return { handleProgressGroup, handleGroupCompleted };
}
