import React, { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import { useOsrmTrip } from '@/core/hooks/useOsrmTrip';
import { DeliveryItemAdapter } from '@/interfaces/delivery/deliveryAdapters';
import { IDeliveryStatus } from '@/interfaces/delivery/deliveryStatus';
import { getDeliveries, getOptimizedRoute } from '@/core/actions/delivery.actions';
import { useAuth } from '@/context/AuthContext';
import { OsrmTripResult } from '@/core/actions/osrm.actions';
interface RouteContextType {
  // Estado
  tripData: any;
  tripLoading: boolean;
  tripError: string | null;
  tripDeliveries: DeliveryItemAdapter[];

  // Métodos
  startRoutes: (allDeliveries: DeliveryItemAdapter[], fallbackPosition?: { latitude: number; longitude: number }) => Promise<void>;
  recalculateRoutes: (allDeliveries: DeliveryItemAdapter[]) => Promise<void>;
  recalculateRoutesViaBackend: (fallbackPosition?: { latitude: number; longitude: number }) => Promise<void>;
  setTripDeliveries: (deliveries: DeliveryItemAdapter[]) => void;
}

const RouteContext = createContext<RouteContextType | undefined>(undefined);

export const useRouteContext = () => {
  const context = useContext(RouteContext);
  if (!context) {
    throw new Error('useRouteContext must be used within a RouteProvider');
  }
  return context;
};

interface RouteProviderProps {
  children: ReactNode;
}

function prepareRouteData(allDeliveries: DeliveryItemAdapter[]) {
  const pendingDeliveries = allDeliveries.filter(delivery => {
    const isDelivery = delivery.type === 'DELIVERY';
    const lat = isDelivery ? delivery.destinyNominatimLat : delivery.originNominatimLat;
    const lng = isDelivery ? delivery.destinyNominatimLng : delivery.originNominatimLng;
    console.log('delivery: ', delivery.id, 'status: ', delivery.deliveryStatus.title, 'nominatim: ', { lat, lng });
    
    const isActive = delivery.status !== 'inactive';
    const isPending = delivery.deliveryStatus.title !== IDeliveryStatus.DELIVERED &&
                     delivery.deliveryStatus.title !== IDeliveryStatus.CANCELLED &&
                     delivery.deliveryStatus.title !== IDeliveryStatus.RETURNED &&
                     delivery.deliveryStatus.title !== IDeliveryStatus.SCHEDULED;

    const hasCoordinates = lat != null && lng != null;

    return isActive && isPending && hasCoordinates;
  });

  if (pendingDeliveries.length === 0) {
    return null;
  } 

  const coordinates = pendingDeliveries.map(delivery => {
    const isDelivery = delivery.type === 'DELIVERY';
    return {
      latitude: (isDelivery ? delivery.destinyNominatimLat : delivery.originNominatimLat)!,
      longitude: (isDelivery ? delivery.destinyNominatimLng : delivery.originNominatimLng)!,
    };
  });

  return { pendingDeliveries, coordinates };
}

/**
 * Normaliza la respuesta del backend sin tirar la pantalla cuando falta la
 * geometría (p. ej. fallback de OR-Tools): los waypoints siguen siendo válidos
 * y son suficientes para mostrar assignments y el stepper. Si el backend no
 * devuelve waypoints se usan las entregas pendientes ya calculadas.
 */
function buildTripDataFromBackend(
  optimizedRoute: any,
  fallbackDeliveries: DeliveryItemAdapter[] = [],
): OsrmTripResult | null {
  const rawWaypoints: any[] = Array.isArray(optimizedRoute?.waypoints)
    ? optimizedRoute.waypoints
    : [];
  const validWaypoints = rawWaypoints.filter(
    (wp) =>
      wp?.location &&
      typeof wp.location.lat === 'number' &&
      typeof wp.location.lng === 'number' &&
      Number.isFinite(wp.location.lat) &&
      Number.isFinite(wp.location.lng),
  );

  let waypoints: any[] = validWaypoints.map((wp, index) => ({
    waypoint_index: index,
    trips_index: 0,
    location: [wp.location.lng, wp.location.lat],
    name: wp.address,
    distance: 0,
    hint: '',
    assignmentId: wp.assignmentId,
  }));

  if (waypoints.length === 0 && fallbackDeliveries.length > 0) {
    waypoints = fallbackDeliveries.map((delivery, index) => {
      const isDelivery = delivery.type === 'DELIVERY';
      const lat = isDelivery ? delivery.destinyNominatimLat : delivery.originNominatimLat;
      const lng = isDelivery ? delivery.destinyNominatimLng : delivery.originNominatimLng;
      return {
        waypoint_index: index,
        trips_index: 0,
        location: [lng, lat],
        name: delivery.deliveryAddress ?? '',
        distance: 0,
        hint: '',
        assignmentId: Number(delivery.id),
      };
    });
  }

  if (waypoints.length === 0) return null;

  // Sin geometría => línea vacía: el mapa no dibuja la ruta pero el resto de
  // la pantalla (lista de entregas y fases) sigue funcionando.
  const geometry =
    optimizedRoute?.geometry &&
    Array.isArray(optimizedRoute.geometry.coordinates) &&
    optimizedRoute.geometry.coordinates.length > 0
      ? optimizedRoute.geometry
      : { type: 'LineString', coordinates: [] };

  return {
    code: 'Ok',
    trips: [{
      geometry,
      distance: optimizedRoute?.totalDistance ?? 0,
      duration: optimizedRoute?.totalDuration ?? 0,
      legs: [],
      weight_name: 'routability',
      weight: optimizedRoute?.totalDuration ?? 0,
    }],
    waypoints,
  };
}

export const RouteProvider: React.FC<RouteProviderProps> = ({ children }) => {
  const { data: tripData, loading: tripLoading, error: tripError, fetchTrip, setTripData } = useOsrmTrip();
  const [tripDeliveries, setTripDeliveries] = useState<DeliveryItemAdapter[]>([]);
  const [isOptimizing, setIsOptimizing] = useState<boolean>(false);
  const { user, carrier, isLoading } = useAuth();

  // Método para iniciar rutas con optimización del backend
  const startRoutes = async (allDeliveries: DeliveryItemAdapter[], fallbackPosition?: { latitude: number; longitude: number }) => {
    console.log('[RouteContext] Iniciando cálculo de rutas optimizadas desde backend...');
    
    if (isLoading) {
      throw new Error('El contexto de autenticación aún está cargando, espere un momento.');
    }
    if (!user) {
      throw new Error('Usuario no autenticado');
    }
    const carrierId = carrier?.id;
    if (!carrierId) {
      console.error('[RouteContext] Usuario autenticado sin carrier válido:', {
        userId: user.id,
        carrier,
      });
      throw new Error('El usuario autenticado no tiene un carrier/courier asociado.');
    }

    setIsOptimizing(true);
    try {
      // Paso 0: Obtener ubicación actual del courier
      let lat: number;
      let lng: number;

      const { courierLocationTracking } = await import('@/services/courierLocationService');
      const currentLocation = await courierLocationTracking.getCurrentLocation();

      if (currentLocation) {
        lat = currentLocation.coords.latitude;
        lng = currentLocation.coords.longitude;
        console.log('[RouteContext] Ubicación obtenida de courierLocationService:', { lat, lng });
      } else if (fallbackPosition) {
        lat = fallbackPosition.latitude;
        lng = fallbackPosition.longitude;
        console.log('[RouteContext] Usando fallbackPosition del screen:', { lat, lng });
      } else {
        throw new Error('No se pudo obtener la ubicación actual del mensajero');
      }

      // Paso 1: Obtener ruta optimizada desde el backend con ubicación actual
      console.log('[RouteContext] Solicitando ruta optimizada al backend...');
      const optimizedRoute = await getOptimizedRoute(carrierId, {
        lat,
        lng,
      });

      console.log('[RouteContext] Ruta optimizada recibida del backend');
      console.log('allDeliveries: ', allDeliveries.length);

      // Paso 2: Preparar deliveries filtrados
      console.log('[RouteContext] Preparando datos de entregas para mostrar en el mapa...');
      console.log('allDeliveries: ',allDeliveries);
      
      let routeData = prepareRouteData(allDeliveries);

      if (!routeData) {
        console.warn('[RouteContext] allDeliveries vacío o sin coordenadas; intentando recargar asignaciones desde backend...');
        const refreshedDeliveries = await getDeliveries();
        routeData = prepareRouteData(refreshedDeliveries);
        console.log('[RouteContext] Resultado tras recargar deliveries:', {
          total: refreshedDeliveries.length,
          pendingWithCoordinates: routeData?.pendingDeliveries.length || 0,
        });
      }

      if (!routeData) {
        throw new Error('No hay entregas disponibles con coordenadas válidas');
      }

      const { pendingDeliveries } = routeData;
      setTripDeliveries(pendingDeliveries);

      // Paso 3: Usar la geometría del backend directamente
      // El backend ya calculó con OSRM, solo necesitamos mostrar el resultado.
      // buildTripDataFromBackend valida la respuesta antes de acceder a .geometry
      // (red de seguridad contra respuestas null/incompletas del backend).
      const tripDataFromBackend = buildTripDataFromBackend(optimizedRoute, pendingDeliveries);
      if (!tripDataFromBackend) {
        console.warn('[RouteContext] El backend no devolvió waypoints y no hay entregas pendientes');
        setTripData(null);
        return;
      }

      setTripData(tripDataFromBackend);
      // Navegación eliminada: Ruta es ahora la pantalla principal

      console.log('[RouteContext] ✅ Ruta optimizada cargada correctamente');
    } catch (error:any) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error('[RouteContext] Error al cargar ruta optimizada:', {
        errorMessage,
        error,
      });
      throw new Error(errorMessage);
    } finally {
      console.log('[RouteContext] Fin proceso optimizacion ruta');      
      setIsOptimizing(false);
    }
  };

  // Método para recalcular rutas
  const recalculateRoutes = async (allDeliveries: DeliveryItemAdapter[]) => {

    console.log('[RouteContext] Recalculando rutas debido a nueva asignación...');

    const routeData = prepareRouteData(allDeliveries);
    if (!routeData) {
      console.log('[RouteContext] No hay entregas pendientes para recalcular ruta');
      return;
    }

    const { pendingDeliveries, coordinates } = routeData;

    setTripDeliveries(pendingDeliveries);

    await fetchTrip({
      coordinates,
      source: 'first',
      destination: 'last',
      roundtrip: false,
      geometries: 'geojson',
      overview: 'full',
    });
  };

  // Recalcula la ruta vía backend (igual que startRoutes pero sin navegar al mapa)
  const recalculateRoutesViaBackend = useCallback(async (fallbackPosition?: { latitude: number; longitude: number }) => {
    console.log('[RouteContext] Recalculando ruta vía backend por nueva asignación...');

    if (!user) return;
    const carrierId = carrier?.id;
    if (!carrierId) return;

    setIsOptimizing(true);
    try {
      let lat: number;
      let lng: number;

      const { courierLocationTracking } = await import('@/services/courierLocationService');
      const currentLocation = await courierLocationTracking.getCurrentLocation();

      if (currentLocation) {
        lat = currentLocation.coords.latitude;
        lng = currentLocation.coords.longitude;
      } else if (fallbackPosition) {
        lat = fallbackPosition.latitude;
        lng = fallbackPosition.longitude;
        console.log('[RouteContext] recalculateRoutesViaBackend: usando fallbackPosition');
      } else {
        console.warn('[RouteContext] No se pudo obtener ubicación para recalcular');
        return;
      }

      const optimizedRoute = await getOptimizedRoute(carrierId, {
        lat,
        lng,
      });

      const freshDeliveries = await getDeliveries();
      const routeData = prepareRouteData(freshDeliveries);
      if (!routeData) {
        console.warn('[RouteContext] No hay entregas pendientes con coordenadas tras recalcular');
        return;
      }
      setTripDeliveries(routeData.pendingDeliveries);

      const tripDataFromBackend = buildTripDataFromBackend(optimizedRoute, routeData.pendingDeliveries);
      if (!tripDataFromBackend) {
        console.warn('[RouteContext] Sin waypoints tras recalcular');
        setTripData(null);
        return;
      }

      setTripData(tripDataFromBackend);
      console.log('[RouteContext] ✅ Ruta recalculada correctamente via backend');
    } catch (error:any) {
      console.error('[RouteContext] Error al recalcular ruta:', error);
    } finally {
      setIsOptimizing(false);
    }
  }, [carrier, user]);

  // Efecto para loguear cuando tripData llega
  React.useEffect(() => {
    if (tripData) {
      console.log('========================================');
      console.log('[RouteContext] RUTA OPTIMIZADA RECIBIDA:');
      console.log('========================================');
      console.log('Código de respuesta:', tripData.code);
      console.log('Número de trips:', tripData.trips?.length);
      console.log('Datos completos del trip:', tripData);
      console.log('========================================');
    }
    if (tripError) {
      console.error('[RouteContext] Error en trip OSRM:', tripError);
    }
  }, [tripData, tripError]);

  const value: RouteContextType = {
    tripData,
    tripLoading: isOptimizing || tripLoading,
    tripError,
    tripDeliveries,
    startRoutes,
    recalculateRoutes,
    recalculateRoutesViaBackend,
    setTripDeliveries,
  };

  return (
    <RouteContext.Provider value={value}>
      {children}
    </RouteContext.Provider>
  );
};