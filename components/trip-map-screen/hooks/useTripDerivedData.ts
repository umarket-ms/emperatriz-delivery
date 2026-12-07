import { useMemo } from "react";
import { Coordinate, WaypointWithDelivery } from "../types";
import { groupWaypointsByCoordinates } from "../utils/waypointUtils";

export interface TripDerivedDataResult {
  groupedWaypoints: import("../types").WaypointGroup[];
  routeCoordinates: Coordinate[];
  totalDistance: number;
  totalDuration: number;
}

export function useTripDerivedData(
  tripData: any,
  tripDeliveries: any[],
): TripDerivedDataResult {
  const groupedWaypoints = useMemo(() => {
    const waypointsData: WaypointWithDelivery[] = [];

    const hasOptimizedRoute =
      !!tripData?.trips?.length && Array.isArray(tripData?.waypoints) && tripData.waypoints.length > 0;

    if (hasOptimizedRoute) {
      tripData.waypoints.forEach((wp: any) => {
        if (!wp || !wp.location || wp.location.length < 2) return;
        const delivery =
          wp.assignmentId != null
            ? tripDeliveries.find((d) => d.id === String(wp.assignmentId))
            : tripDeliveries[wp.waypoint_index];
        if (!delivery) return;
        waypointsData.push({
          coordinate: {
            latitude: wp.location[1],
            longitude: wp.location[0],
          },
          delivery,
          index: wp.waypoint_index,
        });
      });
    }

    // Si la ruta optimizada no llegó (geometry/waypoints incompletos), seguimos
    // mostrando las entregas activas: un grupo por punto con coordenadas. Así
    // el stepper no queda desactivado por falta de tripData.
    if (waypointsData.length === 0 && Array.isArray(tripDeliveries)) {
      tripDeliveries.forEach((delivery, index) => {
        if (!delivery) return;
        const isDelivery = delivery.type === 'DELIVERY';
        const lat = isDelivery ? delivery.destinyNominatimLat : delivery.originNominatimLat;
        const lng = isDelivery ? delivery.destinyNominatimLng : delivery.originNominatimLng;
        if (lat == null || lng == null) return;
        waypointsData.push({
          coordinate: { latitude: lat, longitude: lng },
          delivery,
          index,
        });
      });
    }

    return groupWaypointsByCoordinates(waypointsData);
  }, [tripData, tripDeliveries]);

  const routeCoordinates = useMemo(() => {
    if (!tripData || !tripData.trips || tripData.trips.length === 0) return [];
    const trip = tripData.trips[0];
    if (!trip || !trip.geometry || !trip.geometry.coordinates) return [];

    return trip.geometry.coordinates
      .flatMap((coord: number[]): Coordinate[] => {
        if (!coord || coord.length < 2 || coord[0] == null || coord[1] == null) return [];
        return [{
          latitude: coord[1],
          longitude: coord[0],
        }];
      });
  }, [tripData]);

  const totalDistance = useMemo(() => {
    if (!tripData?.trips?.[0]) return 0;
    return tripData.trips[0].distance;
  }, [tripData]);

  const totalDuration = useMemo(() => {
    if (!tripData?.trips?.[0]) return 0;
    return tripData.trips[0].duration;
  }, [tripData]);

  return { groupedWaypoints, routeCoordinates, totalDistance, totalDuration };
}
