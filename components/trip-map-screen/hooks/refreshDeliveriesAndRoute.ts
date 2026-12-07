import type { DeliveryItemAdapter } from '@/interfaces/delivery/deliveryAdapters';

export interface MapPosition {
    latitude: number;
    longitude: number;
}

export interface RefreshRouteDeps {
    currentPosition: MapPosition | null;
    fetchDeliveries: () => Promise<DeliveryItemAdapter[]>;
    startRoutes: (deliveries: DeliveryItemAdapter[], position: MapPosition) => Promise<void>;
    onBeforeFetch?: () => void;
}

/**
 * Flujo del FAB "Actualizar ruta": SIEMPRE refresca los assignments desde la
 * API (actualizando DeliveryContext) y recalcula con esa lista fresca. Antes
 * se usaban las entregas del contexto, que podían estar desactualizadas y
 * hacer que el mensajero no viera las asignaciones recién creadas.
 */
export async function refreshDeliveriesAndRoute(deps: RefreshRouteDeps): Promise<void> {
    const { currentPosition } = deps;
    if (!currentPosition) return;

    deps.onBeforeFetch?.();
    const freshDeliveries = await deps.fetchDeliveries();
    await deps.startRoutes(freshDeliveries, currentPosition);
}
