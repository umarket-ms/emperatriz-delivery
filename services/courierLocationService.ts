import * as Location from "expo-location";
import { AppState, AppStateStatus, Platform } from "react-native";
import { fetch } from "expo/fetch";
import { streamService, StreamEventType } from "./eventStreamService";
import { getApiUrl } from "./api";
import { ApiEndpoints } from "../utils/api-endpoints";
import { ensureFreshAccessToken } from "./tokenManager";
import { IGpsReading } from "../interfaces/delivery/delivery";
import {
  MAX_BUFFERED_FIXES,
  MAX_READING_AGE_MS,
  selectReadings,
  toGpsReading,
} from "../utils/gpsReadings";

/**
 * Nombre único de la tarea de ubicación en background.
 * Registrada vía TaskManager.defineTask en services/backgroundLocationTask.ts
 * (importado desde app/_layout.tsx para que siempre esté en scope de nivel superior).
 */
export const COURIER_BACKGROUND_LOCATION_TASK = "COURIER_BACKGROUND_LOCATION";

/**
 * Detecta el rechazo propio de Android 12+ (API 31) al arrancar un foreground
 * service desde segundo plano:
 *
 *   "Couldn't start the foreground service. Foreground service cannot be
 *    started when the application is in the background"
 *
 * Depende del mensaje porque expo-location lo envuelve en un CodedError sin
 * código propio. Se normaliza a minúsculas y con espacios simples para no
 * acoplarnos a la redacción exacta ni a los saltos de línea del stack.
 */
export function isForegroundServiceBackgroundStartError(error: unknown): boolean {
  const message = (
    (error as { message?: string } | null)?.message ??
    (typeof error === "string" ? error : "") ??
    ""
  )
    .toLowerCase()
    .replace(/\s+/g, " ");

  return (
    message.includes("foreground service") &&
    (message.includes("background") || message.includes("segundo plano"))
  );
}

/**
 * Interface para la ubicación del mensajero
 */
interface CourierLocation {
  courierId: number;
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: string;
  speed?: number;
  heading?: number;
}

/**
 * Configuración del servicio de ubicación
 */
interface LocationTrackingConfig {
  /**
   * Intervalo mínimo entre actualizaciones en milisegundos
   * Por defecto: 15000ms (15 segundos)
   */
  updateInterval: number;

  /**
   * Distancia mínima de movimiento en metros para enviar actualización
   * Por defecto: 10 metros
   */
  minDistance: number;

  /**
   * Si debe iniciar automáticamente al conectarse el WebSocket
   * Por defecto: true
   */
  autoStart: boolean;
}

// Configuración estándar de tracking: 15 segundos y 10 metros de distancia mínima
const DEFAULT_CONFIG: LocationTrackingConfig = {
  updateInterval: 15000, // 15 segundos
  minDistance: 10, // 10 metros
  autoStart: true,
};

/**
 * Servicio para gestionar el tracking de ubicación del mensajero
 * Obtiene la ubicación GPS y la envía al backend vía WebSocket
 *
 * Características:
 * - Throttling para evitar consumo excesivo de batería
 * - Solo envía si el WebSocket está conectado
 * - Maneja permisos de ubicación
 * - Control de frecuencia de envío
 */
class CourierLocationTrackingService {
  private isTracking: boolean = false;
  private lastSentLocation: Location.LocationObject | null = null;
  private lastSentTime: number = 0;
  private config: LocationTrackingConfig = DEFAULT_CONFIG;
  private locationSubscription: Location.LocationSubscription | null = null;
  private appStateSubscription: { remove(): void } | null = null;
  private lastBackgroundTime: number = 0;
  private fallbackTimerId: ReturnType<typeof setInterval> | null = null;
  private lastGpsCallbackAt: number = 0;
  private permissionCheckTimerId: ReturnType<typeof setInterval> | null = null;
  private userId: number | null = null;
  private isFetchingLocation: boolean = false;
  private manualLocationOverride: { lat: number; lng: number; accuracy: number } | null = null;
  private hasBackgroundPermission: boolean = false;
  private isBackgroundUpdatesActive: boolean = false;
  /**
   * Buffer circular de los últimos fixes vistos por el dispositivo. Alimenta
   * `getRecentReadings()`, que es lo que la app manda en `gpsReadings` al
   * cambiar el estado de un envío (antifraude del backend). Se llena ANTES del
   * throttle de envío: refleja lo que el dispositivo vio, no lo que llegó al
   * backend.
   */
  private recentFixes: Location.LocationObject[] = [];
  /**
   * true si el arranque de background updates quedó diferido por estar la app
   * en background (Android 12+ prohíbe arrancar el foreground service desde
   * segundo plano). Se reintenta al volver a foreground.
   */
  private pendingBackgroundStart: boolean = false;

  /**
   * Inicializa el servicio con la configuración
   */
  initialize(config?: Partial<LocationTrackingConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    // console.log('[LocationTracking] Inicializado con config:', this.config);

    // Solicitudes de refresco de ubicación del backend (para asignación
    // automática). Es un evento de BAJADA: llega por el stream SSE.
    streamService.on(StreamEventType.REQUEST_LOCATION_REFRESH, async () => {
      console.log(
        "[LocationTracking] 🔄 Solicitud de refresco de ubicación recibida del backend",
      );
      // Enviar última ubicación conocida inmediatamente
      if (this.lastSentLocation && this.userId) {
        const cachedPayload: CourierLocation = {
          courierId: this.userId,
          lat: this.lastSentLocation.coords.latitude,
          lng: this.lastSentLocation.coords.longitude,
          accuracy: this.lastSentLocation.coords.accuracy || 0,
          timestamp: new Date(this.lastSentLocation.timestamp).toISOString(),
          speed: this.lastSentLocation.coords.speed ?? undefined,
          heading: this.lastSentLocation.coords.heading ?? undefined,
        };
        void this.postLocation(cachedPayload);
      }
      // Luego intentar fresh GPS
      const location = await this.getCurrentLocation();
      if (location) {
        this.sendLocationToBackend(location);
      }
    });
  }

  /**
   * Establece el ID del usuario/mensajero
   */
  setUserId(userId: number) {
    this.userId = userId;
    // console.log('[LocationTracking] User ID establecido:', userId);
  }

  /**
   * Solicita permisos de ubicación
   * @returns true si los permisos fueron otorgados, false en caso contrario
   */
  async requestPermissions(): Promise<boolean> {
    try {
      // console.log('[LocationTracking] Solicitando permisos de ubicación...');

      const { status: foregroundStatus } =
        await Location.requestForegroundPermissionsAsync();

      if (foregroundStatus !== "granted") {
        // console.warn('[LocationTracking] Permisos de ubicación denegados');
        return false;
      }

      // console.log('[LocationTracking] Permisos de ubicación otorgados');
      return true;
    } catch (error: any) {
      // console.error('[LocationTracking] Error al solicitar permisos:', error);
      return false;
    }
  }

  /**
   * Solicita el permiso de ubicación en background ("Permitir todo el tiempo").
   *
   * En Android 11+ esto abre la pantalla de ajustes del sistema (no hay diálogo),
   * por lo que solo debe llamarse después de que el usuario haya dado consentimiento
   * informado vía el modal (BackgroundLocationPermissionModal).
   *
   * @returns true si el permiso de background fue otorgado
   */
  async requestBackgroundPermissions(): Promise<boolean> {
    try {
      if (Platform.OS === "web") {
        return false;
      }

      // El permiso de foreground es requisito previo para el de background
      const foregroundGranted = await this.hasPermissions();
      if (!foregroundGranted) {
        const granted = await this.requestPermissions();
        if (!granted) {
          return false;
        }
      }

      const { status } = await Location.requestBackgroundPermissionsAsync();
      this.hasBackgroundPermission = status === "granted";

      if (this.hasBackgroundPermission) {
        console.log("[LocationTracking] ✅ Permiso de background otorgado");
        // Si el tracking ya está activo, arrancar las updates en background
        if (this.isTracking) {
          await this.startBackgroundUpdates();
        }
      } else {
        console.warn(
          "[LocationTracking] ⚠️ Permiso de background no otorgado (solo foreground)",
        );
      }

      return this.hasBackgroundPermission;
    } catch (error: any) {
      console.error(
        "[LocationTracking] Error al solicitar permiso de background:",
        error,
      );
      return false;
    }
  }

  /**
   * Verifica si el permiso de ubicación en background está otorgado
   */
  async hasBackgroundPermissions(): Promise<boolean> {
    try {
      if (Platform.OS === "web") {
        return false;
      }
      const { status } = await Location.getBackgroundPermissionsAsync();
      this.hasBackgroundPermission = status === "granted";
      return this.hasBackgroundPermission;
    } catch (error: any) {
      return false;
    }
  }

  /**
   * Inicia las actualizaciones de ubicación en background
   * (Location.startLocationUpdatesAsync + foreground service en Android).
   *
   * A diferencia de watchPositionAsync, estas updates continúan mientras la app
   * está en segundo plano (p. ej. con Waze en primer plano). Los eventos llegan
   * a la task registrada en services/backgroundLocationTask.ts, que nos devuelve
   * el control vía onBackgroundLocation().
   */
  private async startBackgroundUpdates(): Promise<void> {
    try {
      if (Platform.OS === "web") {
        return;
      }

      if (!this.hasBackgroundPermission) {
        return;
      }

      // Guard: no iniciar dos veces (restartTracking puede correr al volver de background)
      const alreadyStarted = await Location.hasStartedLocationUpdatesAsync(
        COURIER_BACKGROUND_LOCATION_TASK,
      ).catch(() => false);

      if (alreadyStarted) {
        console.log(
          "[LocationTracking] Background updates ya activas, omitiendo start",
        );
        this.isBackgroundUpdatesActive = true;
        this.pendingBackgroundStart = false;
        return;
      }

      // Nota: no se pre-comprueba AppState.currentState aquí. RN reporta
      // 'background' también en Picture-in-Picture, donde la app sí está
      // visible y Android SÍ permite arrancar el servicio; pre-comprobar
      // causaría falsos diferidos. El `catch` es la fuente exacta de verdad.
      await Location.startLocationUpdatesAsync(COURIER_BACKGROUND_LOCATION_TASK, {
        accuracy: Location.Accuracy.Balanced,
        timeInterval: this.config.updateInterval,
        distanceInterval: this.config.minDistance,
        deferredUpdatesInterval: this.config.updateInterval,
        pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: "Mundeko Delivery",
          notificationBody: "Seguimiento de ubicación activo durante tu viaje",
          notificationColor: "#E53935",
          killServiceOnDestroy: false,
        },
      });

      this.isBackgroundUpdatesActive = true;
      this.pendingBackgroundStart = false;
      console.log("[LocationTracking] ✅ Background location updates iniciadas");
    } catch (error: any) {
      this.isBackgroundUpdatesActive = false;

      if (isForegroundServiceBackgroundStartError(error)) {
        // Rechazo propio de Android 12+: no es un fallo recuperable a ciegas,
        // el sistema seguirá rechazando hasta que la app vuelve a foreground.
        // Se marca pendiente y se reintenta en el próximo 'active'.
        this.pendingBackgroundStart = true;
        console.log(
          "[LocationTracking] ⏳ Foreground service rechazado por estar la app en background; se reintentará al volver a foreground",
        );
        return;
      }

      console.error(
        "[LocationTracking] Error al iniciar background updates:",
        error,
      );
      this.pendingBackgroundStart = false;
    }
  }

  /**
   * Detiene las actualizaciones de ubicación en background
   * (y por ende el foreground service / notificación asociada).
   */
  private async stopBackgroundUpdates(): Promise<void> {
    try {
      if (Platform.OS === "web") {
        return;
      }

      const started = await Location.hasStartedLocationUpdatesAsync(
        COURIER_BACKGROUND_LOCATION_TASK,
      ).catch(() => false);

      if (started) {
        await Location.stopLocationUpdatesAsync(COURIER_BACKGROUND_LOCATION_TASK);
        console.log(
          "[LocationTracking] Background location updates detenidas",
        );
      }

      this.isBackgroundUpdatesActive = false;
    } catch (error: any) {
      console.error(
        "[LocationTracking] Error al detener background updates:",
        error,
      );
      this.isBackgroundUpdatesActive = false;
    }
  }

  /**
   * Entrada pública para las ubicaciones recibidas desde la background task.
   * Enruta al mismo pipeline (throttling + envío) que el watchPositionAsync.
   */
  onBackgroundLocation(location: Location.LocationObject): void {
    this.lastGpsCallbackAt = Date.now();
    // Deduplicación con el fallback timer (mismo criterio que el callback GPS foreground)
    if (this.fallbackTimerId !== null) {
      this.stopFallbackTimer();
      this.startFallbackTimer();
    }
    this.handleLocationUpdate(location);
  }

  /**
   * Verifica si los permisos de ubicación están otorgados
   */
  async hasPermissions(): Promise<boolean> {
    try {
      const { status } = await Location.getForegroundPermissionsAsync();
      return status === "granted";
    } catch (error: any) {
      // console.error('[LocationTracking] Error al verificar permisos:', error);
      return false;
    }
  }

  /**
   * Inicia el tracking de ubicación
   */
  async startTracking(): Promise<boolean> {
    try {
      // console.log('[LocationTracking] startTracking() llamado');

      if (this.isTracking) {
        // console.log('[LocationTracking] Ya está en tracking');
        return true;
      }

      if (!this.userId) {
        // console.warn('[LocationTracking] ❌ No se puede iniciar tracking sin userId');
        return false;
      }
      // console.log('[LocationTracking] ✅ userId configurado:', this.userId);

      // Verificar permisos
      const hasPermissions = await this.hasPermissions();
      // console.log('[LocationTracking] hasPermissions:', hasPermissions);

      if (!hasPermissions) {
        // console.log('[LocationTracking] Solicitando permisos...');
        const granted = await this.requestPermissions();
        if (!granted) {
          // console.warn('[LocationTracking] ❌ No se puede iniciar sin permisos');
          return false;
        }
        // console.log('[LocationTracking] ✅ Permisos otorgados');
      }

      // Verificar que el stream de tiempo real esté conectado
      const isStreamConnected = streamService.isConnected();

      if (!isStreamConnected) {
        // console.warn('[LocationTracking] ❌ Stream no conectado, no se inicia tracking');
        return false;
      }

      // console.log('[LocationTracking] Iniciando tracking de ubicación...');
      // console.log('[LocationTracking] Config:', {
      //   timeInterval: this.config.updateInterval,
      //   distanceInterval: this.config.minDistance,
      //   accuracy: 'Balanced'
      // });

      // Iniciar tracking de ubicación
      // Limpiar suscripción anterior si existe (prevenir leak por race condition)
      if (this.locationSubscription) {
        this.locationSubscription.remove();
        this.locationSubscription = null;
      }

      this.locationSubscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: this.config.updateInterval,
          distanceInterval: this.config.minDistance,
        },
        (location) => {
          console.log('[LocationTracking] 📍 GPS callback fired');
          this.lastGpsCallbackAt = Date.now();
          // Deduplicación: reiniciar fallback timer si el GPS se disparó
          if (this.fallbackTimerId !== null) {
            this.stopFallbackTimer();
            this.startFallbackTimer();
          }
          this.handleLocationUpdate(location);
        },
      );

      // Fallback timer: si el GPS no dispara en 20s, fetch manual
      this.startFallbackTimer();

      this.isTracking = true;
      // console.log('[LocationTracking] ✅ Tracking iniciado correctamente');

      // Registrar listener de AppState para manejar foreground/background
      if (!this.appStateSubscription) {
        this.appStateSubscription = AppState.addEventListener('change', this.handleAppStateChange);
      }

      // Verificar permisos periódicamente
      this.startPermissionCheck();

      // Iniciar background updates si el permiso "todo el tiempo" está otorgado
      // (permite seguir enviando ubicación con Waze u otra app en primer plano)
      this.hasBackgroundPermission = await this.hasBackgroundPermissions();
      if (this.hasBackgroundPermission) {
        await this.startBackgroundUpdates();
      } else {
        console.log(
          "[LocationTracking] ℹ️ Sin permiso de background: tracking solo en foreground",
        );
      }

      return true;
    } catch (error: any) {
      // console.error('[LocationTracking] ❌ Error al iniciar tracking:', error);
      this.isTracking = false;
      return false;
    }
  }

  /**
   * Detiene el tracking de ubicación
   */
  async stopTracking(): Promise<void> {
    try {
      if (!this.isTracking) {
        return;
      }

      if (this.locationSubscription) {
        this.locationSubscription.remove();
        this.locationSubscription = null;
      }

      if (this.appStateSubscription) {
        this.appStateSubscription.remove();
        this.appStateSubscription = null;
      }

      this.stopFallbackTimer();
      this.stopPermissionCheck();

      // Detener background updates (también elimina la notificación del servicio)
      await this.stopBackgroundUpdates();

      this.isTracking = false;
      this.lastSentLocation = null;
      this.lastSentTime = 0;
    } catch (error: any) {
      // console.error('[LocationTracking] Error al detener tracking:', error);
    }
  }

  /**
   * Reinicia el tracking de ubicación (limpiar + re-crear suscripción GPS)
   */
  async restartTracking(): Promise<boolean> {
    if (this.locationSubscription) {
      this.locationSubscription.remove();
      this.locationSubscription = null;
    }
    this.isTracking = false;
    await new Promise((r) => setTimeout(r, 500));
    return this.startTracking();
  }

  /**
   * Maneja cambios de estado de la app (foreground/background)
   */
  private handleAppStateChange = async (state: AppStateStatus) => {
    if (state === "active") {
      // Reanudar fallback timer si estaba pausado
      if (this.isTracking && this.fallbackTimerId === null) {
        this.startFallbackTimer();
      }

      // Arrancar background updates si corresponde, cubriendo dos casos:
      //  a) el permiso de background acaba de otorgarse (p. ej. desde ajustes
      //     tras el modal);
      //  b) el arranque anterior quedó diferido porque el sistema rechazó el
      //     foreground service por estar la app en background (Android 12+).
      // El reintento vive dentro de startBackgroundUpdates(): su `catch`
      // distingue ese rechazo de un error real y vuelve a diferir si hace falta.
      if (this.isTracking && !this.isBackgroundUpdatesActive) {
        const hasBackground = await this.hasBackgroundPermissions();
        if (hasBackground) {
          if (this.pendingBackgroundStart) {
            console.log(
              "[LocationTracking] Reintentando background updates diferidos al volver a foreground",
            );
          } else {
            console.log(
              "[LocationTracking] Permiso de background recién otorgado, iniciando updates",
            );
          }
          await this.startBackgroundUpdates();
        }
      }

      const timeInBackground = Date.now() - this.lastBackgroundTime;
      if (this.isTracking && timeInBackground > 30000) {
        console.log(
          "[LocationTracking] App volvió a foreground, reiniciando tracking",
        );
        await this.restartTracking();
      }
    } else if (state === "background") {
      this.lastBackgroundTime = Date.now();
      // Pausar fallback timer en background SOLO si no hay background updates
      // activas (si las hay, la task de background sigue enviando ubicación y
      // el timer solo introduciría ruido).
      if (!this.isBackgroundUpdatesActive) {
        this.stopFallbackTimer();
      }
    }
  };

  /**
   * Inicia timer de fallback para enviar ubicación periódicamente
   * incluso si watchPositionAsync no dispara callbacks
   */
  private startFallbackTimer(): void {
    this.stopFallbackTimer();
    this.fallbackTimerId = setInterval(async () => {
      if (!this.isTracking || !streamService.isConnected()) return;
      const now = Date.now();
      const timeSinceLastSent = now - this.lastSentTime;
      if (timeSinceLastSent >= this.config.updateInterval) {
        console.log('[LocationTracking] ⏰ Fallback timer disparado, enviando ubicación');
        const location = await this.getCurrentLocation();
        if (location) {
          this.sendLocationToBackend(location);
        }
      }
    }, this.config.updateInterval);
  }

  private stopFallbackTimer(): void {
    if (this.fallbackTimerId !== null) {
      clearInterval(this.fallbackTimerId);
      this.fallbackTimerId = null;
    }
  }

  /**
   * Verifica periódicamente si los permisos de ubicación siguen otorgados
   */
  private startPermissionCheck(): void {
    this.stopPermissionCheck();
    this.permissionCheckTimerId = setInterval(async () => {
      if (!this.isTracking) return;
      const hasPermissions = await this.hasPermissions();
      if (!hasPermissions) {
        console.warn('[LocationTracking] ⚠️ Permisos de ubicación revocados, intentando re-solicitar');
        const regranted = await this.requestPermissions();
        if (!regranted) {
          console.error('[LocationTracking] ❌ Permisos denegados definitivamente, deteniendo tracking');
          this.stopTracking();
        }
      }
    }, 60000);
  }

  private stopPermissionCheck(): void {
    if (this.permissionCheckTimerId !== null) {
      clearInterval(this.permissionCheckTimerId);
      this.permissionCheckTimerId = null;
    }
  }

  /**
   * Maneja las actualizaciones de ubicación
   */
  private handleLocationUpdate(location: Location.LocationObject) {
    try {
      // console.log('[LocationTracking] 🔄 handleLocationUpdate() llamado');
      // Buffer de lecturas para el antifraude del cambio de estado: se llena
      // ANTES del chequeo de conexión y del throttle, para no perder fixes.
      this.rememberFix(location);
      // console.log('[LocationTracking] Coordenadas:', {
      //   lat: location.coords.latitude.toFixed(6),
      //   lng: location.coords.longitude.toFixed(6),
      //   accuracy: location.coords.accuracy?.toFixed(1)
      // });

      // Verificar que el WebSocket esté conectado
      if (!streamService.isConnected()) {
        // console.log('[LocationTracking] ⚠️ WebSocket desconectado, no se envía ubicación');
        return;
      }

      const now = Date.now();
      const timeSinceLastSent = now - this.lastSentTime;

      // console.log('[LocationTracking] Verificando condiciones de envío:', {
      //   timeSinceLastSent: `${(timeSinceLastSent / 1000).toFixed(1)}s`,
      //   updateInterval: `${(this.config.updateInterval / 1000).toFixed(1)}s`,
      //   minDistance: `${this.config.minDistance}m`
      // });

      let distance = 0;
      if (this.lastSentLocation) {
        distance = this.calculateDistance(
          this.lastSentLocation.coords.latitude,
          this.lastSentLocation.coords.longitude,
          location.coords.latitude,
          location.coords.longitude,
        );

        // console.log('[LocationTracking] Verificando distancia:', {
        //   distance: `${distance.toFixed(1)}m`,
        //   minDistance: `${this.config.minDistance}m`
        // });
      }

      const shouldSendByDistance =
        !this.lastSentLocation || distance >= this.config.minDistance;
      const shouldSendByTime = timeSinceLastSent >= this.config.updateInterval;

      if (!shouldSendByDistance && !shouldSendByTime) {
        // console.log('[LocationTracking] ⏭️ No cumple distancia ni tiempo de envío, omitiendo');
        return;
      }

      // Enviar ubicación al backend
      // console.log('[LocationTracking] ✅ Pasó throttling, enviando al backend...');
      this.sendLocationToBackend(location);
    } catch (error: any) {
      // console.error('[LocationTracking] ❌ Error al manejar actualización de ubicación:', error);
    }
  }

  /**
   * Envía la ubicación al backend vía POST /courier-locations.
   * Si hay una ubicación manual configurada (setManualLocation), siempre se
   * envía esa en lugar de la del dispositivo.
   */
  private sendLocationToBackend(location: Location.LocationObject) {
    try {
      if (!this.userId) {
        return;
      }

      const override = this.manualLocationOverride;

      const payload: CourierLocation = override
        ? {
            courierId: this.userId,
            lat: override.lat,
            lng: override.lng,
            accuracy: override.accuracy,
            timestamp: new Date().toISOString(),
            speed: 0,
            heading: 0,
          }
        : {
            courierId: this.userId,
            lat: location.coords.latitude,
            lng: location.coords.longitude,
            accuracy: location.coords.accuracy || 0,
            timestamp: new Date(location.timestamp).toISOString(),
            speed: location.coords.speed ?? undefined,
            heading: location.coords.heading ?? undefined,
          };

      // Fire-and-forget: el envío es asíncrono (HTTP) y este método se llama
      // desde timers y desde la tarea de background.
      void this.postLocation(payload).then((sent) => {
        if (!sent) return;
        console.log(`[LocationTracking] accuracy: ${payload.accuracy.toFixed(1)}m`);
        this.lastSentLocation = override
          ? this.buildFakeLocationObject(override)
          : location;
        this.lastSentTime = Date.now();
      });
    } catch (error: any) {
      console.error('[LocationTracking] ❌ Error al enviar ubicación:', error);
    }
  }

  /**
   * POST /courier-locations — canal de SUBIDA de la ubicación.
   *
   * Sustituye al `socketService.emit('courier.location.update')` de la época
   * de Socket.IO: en SSE solo existe el enlace de bajada, así que la subida
   * va por REST. El status HTTP es el "ack" (antes `courier.location.ack`).
   *
   * Devuelve `false` si no hay token o el servidor rechaza; en ese caso no se
   * actualiza `lastSentLocation` y el siguiente ciclo reintenta.
   */
  private async postLocation(payload: CourierLocation): Promise<boolean> {
    try {
      const token = await ensureFreshAccessToken();
      if (!token) {
        console.warn('[LocationTracking] ⚠️ Sin token, ubicación no enviada');
        return false;
      }

      const response = await fetch(getApiUrl(ApiEndpoints.CourierLocations), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-App': 'delivery',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        console.warn(
          `[LocationTracking] ⚠️ POST /courier-locations devolvió ${response.status}`,
        );
        return false;
      }

      return true;
    } catch (error: any) {
      console.warn(
        '[LocationTracking] ⚠️ Error de red enviando ubicación:',
        error?.message || error,
      );
      return false;
    }
  }

  /**
   * Establece una ubicación manual que se usará como ubicación del mensajero
   * en CADA envío al backend (GPS, fallback, refresh). Envía la ubicación
   * inmediatamente. Útil para simular ubicaciones sin mover el dispositivo (solo dev).
   * No afecta getCurrentLocation() ni la optimización de rutas.
   */
  setManualLocation(lat: number, lng: number, accuracy: number = 0): boolean {
    try {
      if (!this.userId) {
        console.warn('[LocationTracking] ❌ No se puede establecer ubicación manual sin userId');
        return false;
      }

      this.manualLocationOverride = { lat, lng, accuracy };

      if (!streamService.isConnected()) {
        console.log('[LocationTracking] 📍 Ubicación manual establecida (pendiente de socket):', { lat, lng });
        return false;
      }

      console.log(`[LocationTracking] 📍 Ubicación manual establecida: (${lat}, ${lng})`);
      const location = this.buildFakeLocationObject(this.manualLocationOverride);
      this.sendLocationToBackend(location);
      return true;
    } catch (error: any) {
      console.error('[LocationTracking] ❌ Error al establecer ubicación manual:', error);
      return false;
    }
  }

  /**
   * Elimina la ubicación manual y vuelve a enviar la ubicación GPS real
   */
  clearManualLocation(): void {
    this.manualLocationOverride = null;
    console.log('[LocationTracking] 📍 Ubicación manual eliminada, volviendo a GPS real');
  }

  /**
   * Indica si hay una ubicación manual configurada
   */
  getManualLocation(): { lat: number; lng: number; accuracy: number } | null {
    return this.manualLocationOverride;
  }

  /**
   * Construye un objeto Location.LocationObject con las coordenadas dadas
   */
  private buildFakeLocationObject(override: { lat: number; lng: number; accuracy: number }): Location.LocationObject {
    return {
      coords: {
        latitude: override.lat,
        longitude: override.lng,
        accuracy: override.accuracy,
        altitude: 0,
        altitudeAccuracy: 0,
        heading: 0,
        speed: 0,
      },
      timestamp: Date.now(),
    } as Location.LocationObject;
  }

  /**
   * Calcula la distancia entre dos coordenadas en metros (fórmula de Haversine)
   */
  private calculateDistance(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ): number {
    const R = 6371e3; // Radio de la Tierra en metros
    const φ1 = (lat1 * Math.PI) / 180;
    const φ2 = (lat2 * Math.PI) / 180;
    const Δφ = ((lat2 - lat1) * Math.PI) / 180;
    const Δλ = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
      Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
  }

  /**
   * Obtiene el estado actual del tracking
   */
  getTrackingStatus(): {
    isTracking: boolean;
    lastSentLocation: Location.LocationObject | null;
    lastSentTime: number;
    hasUserId: boolean;
    manualLocation: { lat: number; lng: number; accuracy: number } | null;
    hasBackgroundPermission: boolean;
    isBackgroundUpdatesActive: boolean;
  } {
    return {
      isTracking: this.isTracking,
      lastSentLocation: this.lastSentLocation,
      lastSentTime: this.lastSentTime,
      hasUserId: this.userId !== null,
      manualLocation: this.manualLocationOverride,
      hasBackgroundPermission: this.hasBackgroundPermission,
      isBackgroundUpdatesActive: this.isBackgroundUpdatesActive,
    };
  }

  /**
   * Guarda un fix en el buffer circular que alimenta `getRecentReadings()`.
   * Idempotente por timestamp; se llama desde el pipeline de tracking (foreground
   * y background) y de los one-shots de `getCurrentLocation()`.
   */
  private rememberFix(location: Location.LocationObject | null | undefined) {
    if (!location || !location.coords) return;
    const timestamp = location.timestamp ?? Date.now();
    const last = this.recentFixes[this.recentFixes.length - 1];
    if (last && last.timestamp === timestamp) return;
    this.recentFixes.push({ ...location, timestamp });
    if (this.recentFixes.length > MAX_BUFFERED_FIXES) {
      this.recentFixes.splice(0, this.recentFixes.length - MAX_BUFFERED_FIXES);
    }
  }

  /**
   * Últimas lecturas del dispositivo como `IGpsReading[]`, listas para
   * `gpsReadings`. El muestreo (≥10 s entre lecturas, tope de lecturas,
   * orden ascendente) vive en `selectReadings`: con pares más cercanos el
   * antifraude del backend marcaría como fraude a un mensajero en carretera.
   *
   * Las lecturas con más de `MAX_READING_AGE_MS` se descartan aquí; la
   * lectura principal (la fresca) no pasa por este filtro, la decide
   * `getGpsReadings()`.
   */
  getRecentReadings(limit?: number): IGpsReading[] {
    return selectReadings(
      this.recentFixes.map(toGpsReading),
      limit,
      MAX_READING_AGE_MS,
    );
  }

  /**
   * Obtiene la ubicación actual sin iniciar tracking continuo.
   * Incluye: guarda contra superposición, solicitud de permisos,
   * fallback a última posición conocida, y reintento simple.
   */
  async getCurrentLocation(): Promise<Location.LocationObject | null> {
    // Guarda contra superposición de llamadas simultáneas
    if (this.isFetchingLocation) {
      console.warn('[LocationTracking] ⏳ Ya hay una solicitud de ubicación en curso, ignorando');
      return this.lastSentLocation;
    }

    this.isFetchingLocation = true;
    try {
      // Solicitar permisos si no están otorgados (en vez de solo verificar)
      let hasPermissions = await this.hasPermissions();
      if (!hasPermissions) {
        console.log('[LocationTracking] Permisos no otorgados, solicitando...');
        const granted = await this.requestPermissions();
        if (!granted) {
          console.warn('[LocationTracking] ❌ Permisos de ubicación denegados');
          return null;
        }
      }

      const GPS_TIMEOUT_MS = 20_000;
      const MAX_RETRIES = 1;

      // Intentar obtener ubicaciónGPS con timeout y reintento
      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        if (attempt > 0) {
          console.log(`[LocationTracking] Reintento #${attempt} de obtención GPS...`);
          await new Promise(r => setTimeout(r, 2000));
        }

        try {
          const locationPromise = Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          });
          const timeoutPromise = new Promise<null>((resolve) =>
            setTimeout(() => {
              console.warn('[LocationTracking] ⏰ getCurrentPositionAsync timeout');
              resolve(null);
            }, GPS_TIMEOUT_MS),
          );

          const location = await Promise.race([locationPromise, timeoutPromise]);
          if (location) {
            this.rememberFix(location);
            return location;
          }
        } catch (gpsError: any) {
          console.warn('[LocationTracking] Error en getCurrentPositionAsync:', gpsError?.message || gpsError);
        }
      }

      // Fallback: usar última posición conocida si existe y es reciente (<60s)
      try {
        const lastKnown = await Location.getLastKnownPositionAsync();
        if (lastKnown && lastKnown.coords) {
          const age = Date.now() - lastKnown.timestamp;
          if (age < 60_000) {
            console.log(`[LocationTracking] Usando última posición conocida (edad: ${(age / 1000).toFixed(1)}s)`);
            this.rememberFix(lastKnown);
            return lastKnown;
          }
          console.log(`[LocationTracking] Última posición conocida muy antigua (${(age / 1000).toFixed(0)}s), descartando`);
        }
      } catch (fallbackError: any) {
        console.warn('[LocationTracking] Error al obtener última posición conocida:', fallbackError?.message || fallbackError);
      }

      console.warn('[LocationTracking] ❌ No se pudo obtener ubicación tras todos los intentos');
      return null;
    } catch (error: any) {
      console.error('[LocationTracking] Error al obtener ubicación actual:', error);
      return null;
    } finally {
      this.isFetchingLocation = false;
    }
  }
}

// Crear instancia del servicio
export const courierLocationTracking = new CourierLocationTrackingService();

// Inicializar con configuración por defecto
courierLocationTracking.initialize();
