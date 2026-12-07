import { refreshDeliveriesAndRoute } from '../../../components/trip-map-screen/hooks/refreshDeliveriesAndRoute';
import type { DeliveryItemAdapter } from '../../../interfaces/delivery/deliveryAdapters';

const position = { latitude: 18.48, longitude: -69.93 };

describe('refreshDeliveriesAndRoute (FAB Actualizar ruta)', () => {
  it('hace fetch de assignments ANTES de recalcular y usa la lista fresca', async () => {
    const calls: string[] = [];
    const fresh = [{ id: '277' }] as unknown as DeliveryItemAdapter[];
    const fetchDeliveries = jest.fn(async () => {
      calls.push('fetch');
      return fresh;
    });
    const startRoutes = jest.fn(async (deliveries: DeliveryItemAdapter[]) => {
      calls.push('start');
      expect(deliveries).toBe(fresh);
    });
    const onBeforeFetch = jest.fn(() => { calls.push('before'); });

    await refreshDeliveriesAndRoute({
      currentPosition: position,
      fetchDeliveries,
      startRoutes,
      onBeforeFetch,
    });

    expect(calls).toEqual(['before', 'fetch', 'start']);
    expect(startRoutes).toHaveBeenCalledWith(fresh, position);
  });

  it('no hace nada sin ubicación actual', async () => {
    const fetchDeliveries = jest.fn(async () => []);
    const startRoutes = jest.fn(async () => {});

    await refreshDeliveriesAndRoute({
      currentPosition: null,
      fetchDeliveries,
      startRoutes,
    });

    expect(fetchDeliveries).not.toHaveBeenCalled();
    expect(startRoutes).not.toHaveBeenCalled();
  });

  it('propaga el error del recálculo para que el FAB muestre la alerta', async () => {
    const fetchDeliveries = jest.fn(async () => []);
    const startRoutes = jest.fn(async () => {
      throw new Error('No hay entregas disponibles con coordenadas válidas');
    });

    await expect(refreshDeliveriesAndRoute({
      currentPosition: position,
      fetchDeliveries,
      startRoutes,
    })).rejects.toThrow('No hay entregas disponibles con coordenadas válidas');
  });
});
