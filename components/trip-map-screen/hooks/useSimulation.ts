import { useCallback, useEffect, useMemo, useRef } from "react";
import { Coordinate, WaypointGroup } from "../types";
import { nearestRouteIndex } from "../utils/geoUtils";

export interface UseSimulationParams {
  sendToMap: (data: object) => void;
  routeCoordinates: Coordinate[];
  totalDistance: number;
  totalDuration: number;
  /** Paradas de entrega ordenadas numéricamente (los pins 1, 2, 3…). */
  groupedWaypoints: WaypointGroup[];
  /** Parada que el sistema tiene como destino actual. */
  currentTargetGroupIndex: number;
  onPositionUpdate: (pos: Coordinate) => void;
  onIndexUpdate: (idx: number) => void;
  onRemainingUpdate: (remDist: number, remDur: number) => void;
}

export interface UseSimulationResult {
  /**
   * Salta la posición a la parada que es objetivo ahora mismo.
   * Devuelve false si no hay parada a la que saltar (ya se agotaron).
   *
   * No mueve nada por sí solo: sólo actúa al pulsar el botón.
   */
  stepToTargetGroup: () => boolean;
  /** true mientras quede una parada pendiente de alcanzar. */
  canStep: boolean;
}

/**
 * Simulación de llegada por paradas (sólo __DEV__).
 *
 * Reemplaza al antiguo avance automático: ya no hay intervalo que recorra la
 * geometría de la ruta punto a punto. Cada pulsación lleva al mensajero
 * DIRECTAMENTE a la parada que el sistema tiene como destino, que es la
 * misma que muestra el stepper.
 *
 * El avance entre paradas no lo decide este hook: el repartidor cierra el
 * grupo con el modal de estado, eso cambia la parada destino, y la siguiente
 * pulsación salta a la que ahora es destino.
 *
 * Se calcula el índice sobre la geometría para que la traza recorrida y los
 * restantes se actualicen igual que con un desplazamiento real; si la ruta
 * vino sin geometría, sólo se mueve la posición.
 */
export function useSimulation(
  params: UseSimulationParams,
): UseSimulationResult {
  const {
    sendToMap,
    routeCoordinates,
    totalDistance,
    totalDuration,
    groupedWaypoints,
    currentTargetGroupIndex,
    onPositionUpdate,
    onIndexUpdate,
    onRemainingUpdate,
  } = params;

  const sendToMapRef = useRef(sendToMap);
  const routeCoordinatesRef = useRef(routeCoordinates);
  const totalDistanceRef = useRef(totalDistance);
  const totalDurationRef = useRef(totalDuration);
  const groupedWaypointsRef = useRef(groupedWaypoints);
  const currentTargetGroupIndexRef = useRef(currentTargetGroupIndex);
  const onPositionUpdateRef = useRef(onPositionUpdate);
  const onIndexUpdateRef = useRef(onIndexUpdate);
  const onRemainingUpdateRef = useRef(onRemainingUpdate);

  useEffect(() => { sendToMapRef.current = sendToMap; }, [sendToMap]);
  useEffect(() => { routeCoordinatesRef.current = routeCoordinates; }, [routeCoordinates]);
  useEffect(() => { totalDistanceRef.current = totalDistance; }, [totalDistance]);
  useEffect(() => { totalDurationRef.current = totalDuration; }, [totalDuration]);
  useEffect(() => { groupedWaypointsRef.current = groupedWaypoints; }, [groupedWaypoints]);
  useEffect(() => {
    currentTargetGroupIndexRef.current = currentTargetGroupIndex;
  }, [currentTargetGroupIndex]);
  useEffect(() => { onPositionUpdateRef.current = onPositionUpdate; }, [onPositionUpdate]);
  useEffect(() => { onIndexUpdateRef.current = onIndexUpdate; }, [onIndexUpdate]);
  useEffect(() => { onRemainingUpdateRef.current = onRemainingUpdate; }, [onRemainingUpdate]);

  const stepToTargetGroup = useCallback((): boolean => {
    const waypoints = groupedWaypointsRef.current;
    const targetGroup = waypoints?.[currentTargetGroupIndexRef.current];
    const target = targetGroup?.coordinate;

    if (!target || target.latitude == null || target.longitude == null) {
      console.log(
        "[useSimulation] sin parada destino en index",
        currentTargetGroupIndexRef.current,
      );
      return false;
    }

    // Salto directo a la parada: sin desvío de GPS, hay que caer EN el pin.
    onPositionUpdateRef.current(target);

    sendToMapRef.current({
      type: "SET_VIEW",
      latitude: target.latitude,
      longitude: target.longitude,
      zoom: 15,
    });

    // La geometría da la posición sobre la ruta (traza + restantes). Sin ella
    // sólo se mueve el mensajero: no hay tramo ni distancias que derivar.
    const route = routeCoordinatesRef.current;
    if (route.length > 0) {
      const index = nearestRouteIndex(route, target);
      const progress = index / route.length;
      onRemainingUpdateRef.current(
        totalDistanceRef.current * (1 - progress),
        totalDurationRef.current * (1 - progress),
      );
      onIndexUpdateRef.current(index);
    }

    console.log(
      "[useSimulation] saltado a parada",
      currentTargetGroupIndexRef.current,
      target,
    );
    return true;
  }, []);

  const canStep = useMemo(
    () =>
      Array.isArray(groupedWaypoints) &&
      currentTargetGroupIndex >= 0 &&
      currentTargetGroupIndex < groupedWaypoints.length,
    [groupedWaypoints, currentTargetGroupIndex],
  );

  return {
    stepToTargetGroup,
    canStep,
  };
}
