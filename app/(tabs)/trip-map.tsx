import React, { useEffect, useState, useRef, useCallback, useReducer } from "react";
import { View, Text, ActivityIndicator, Pressable, StyleSheet, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Location from "expo-location";
import { CustomColors } from "@/constants/CustomColors";
import { DeliveryItemAdapter } from "@/interfaces/delivery/deliveryAdapters";
import { IDeliveryStatus } from "@/interfaces/delivery/deliveryStatus";
import { useRouteContext } from "@/contexts/RouteContext";
import RouteInfoPanel from "@/components/RouteInfoPanel";
import AssignmentDetailsModal from "@/components/AssignmentDetailsModal";
import GroupStatusUpdateModal from "@/components/status-update/GroupStatusUpdateModal";
import { styles } from "@/components/trip-map-screen/tripMapStyles";
import { Coordinate } from "@/components/trip-map-screen/types";
import { useTripDerivedData } from "@/components/trip-map-screen/hooks/useTripDerivedData";
import { useTripModals } from "@/components/trip-map-screen/hooks/useTripModals";
import { useGroupProgressHandlers, progressionReducer, type ProgressionState } from "@/components/trip-map-screen/hooks/useGroupProgressHandlers";
import { useMapCommunication } from "@/components/trip-map-screen/hooks/useMapCommunication";
import { useRealtimeRouteUpdates } from "@/components/trip-map-screen/hooks/useRealtimeRouteUpdates";
import { useRouteDeviation } from "@/components/trip-map-screen/hooks/useRouteDeviation";
import { useGpsTracking } from "@/components/trip-map-screen/hooks/useGpsTracking";
import { useSimulation } from "@/components/trip-map-screen/hooks/useSimulation";
import { useTripRouteSync } from "@/components/trip-map-screen/hooks/useTripRouteSync";
import TripMapView from "@/components/trip-map-screen/components/TripMapView";
import TripPhaseStepper from "@/components/trip-map-screen/components/TripPhaseStepper";
import SimulationControls from "@/components/trip-map-screen/components/SimulationControls";
import ManualLocationControls from "@/components/trip-map-screen/components/ManualLocationControls";
import CenterLocationButton from "@/components/trip-map-screen/components/CenterLocationButton";
import FabMenu from "@/components/trip-map-screen/components/FabMenu";
import RealtimeStatusIndicator from "@/components/trip-map-screen/components/RealtimeStatusIndicator";
import TripMapLoadingState from "@/components/trip-map-screen/components/TripMapLoadingState";
import TripMapErrorState from "@/components/trip-map-screen/components/TripMapErrorState";
import ScheduledDeliveriesPanel from "@/components/trip-map-screen/components/ScheduledDeliveriesPanel";
import { useScheduledDeliveries } from "@/components/trip-map-screen/hooks/useScheduledDeliveries";
import { refreshDeliveriesAndRoute } from "@/components/trip-map-screen/hooks/refreshDeliveriesAndRoute";
import ElementsBottomSheet from "@/components/ElementsBottomSheet";
import type { ElementsBottomSheetMethods } from "@/components/ElementsBottomSheet";
import { Ionicons } from "@expo/vector-icons";
import { useDelivery } from "@/context/DeliveryContext";
import { usePip } from "@/contexts/PipContext";

export default function TripMapScreen() {
  const {
    tripData,
    tripLoading,
    tripError,
    tripDeliveries,
    startRoutes,
    recalculateRoutesViaBackend,
    setTripDeliveries,
  } = useRouteContext();

  const { allDeliveries, fetchDeliveries } = useDelivery();

  // ===== Picture-in-Picture (ventana flotante al minimizar) =====
  const { isInPipMode, isPipAvailable, minimizeToPip, setAutoEnterEnabled } = usePip();

  // ===== Entregas programadas (hora pactada con el cliente) =====
  const { scheduledDeliveries } = useScheduledDeliveries(allDeliveries);

  // ===== Bottom Sheet =====
  const bottomSheetRef = useRef<ElementsBottomSheetMethods>(null);

  const handleOpenSheet = useCallback(() => {
    bottomSheetRef.current?.present();
  }, []);

  const handleCloseSheet = useCallback(() => {
    bottomSheetRef.current?.dismiss();
  }, []);

  // ===== Derived data from tripData =====
  const { groupedWaypoints, routeCoordinates, totalDistance, totalDuration } =
    useTripDerivedData(tripData, tripDeliveries);

  // ===== Waypoint progression =====
  const initialProgression: ProgressionState = {
    currentTargetGroupIndex: 0,
    completedDeliveryIds: new Set(),
    deliveryStatusOverrides: new Map(),
  };
  const [progression, dispatch] = useReducer(progressionReducer, initialProgression);

  // Reset progression state when trip data changes
  const tripDataRef = useRef(tripData);
  useEffect(() => {
    if (tripData !== tripDataRef.current) {
      // Compute the correct starting index: find first group with non-terminal delivery
      let startIndex = 0;
      if (groupedWaypoints.length > 0) {
        for (let i = 0; i < groupedWaypoints.length; i++) {
          const group = groupedWaypoints[i];
          const hasNonTerminal = group.deliveries?.some(
            (d) => {
              const status = progression.deliveryStatusOverrides.get(d.id) ?? d.deliveryStatus?.title;
              return status !== IDeliveryStatus.DELIVERED &&
                     status !== IDeliveryStatus.CANCELLED &&
                     status !== IDeliveryStatus.RETURNED &&
                     status !== IDeliveryStatus.SCHEDULED;
            }
          );
          if (hasNonTerminal) {
            startIndex = i;
            break;
          }
          // If all deliveries in this group are terminal, check next group
          if (i === groupedWaypoints.length - 1) {
            startIndex = groupedWaypoints.length - 1;
          }
        }
      }
      dispatch({ type: "RESET", startIndex });
      tripDataRef.current = tripData;
    }
  }, [tripData, groupedWaypoints]);

  // ----- Modal state -----
  const {
    groupStatusModalVisible,
    groupStatusModalParams,
    assignmentModalVisible,
    selectedAssignment,
    handleMarkerClick,
    handleMarkerClickByDeliveryId,
    setGroupStatusModalVisible,
    setGroupStatusModalParams,
    setSelectedAssignment,
    setAssignmentModalVisible,
  } = useTripModals(groupedWaypoints, tripDeliveries);

  // ===== Auto-entrada a PiP al pulsar Home =====
  // Solo con viaje activo y sin modales abiertos: si no, el courier no podría
  // reabrir la app desde el login o atender un modal con la app minimizada.
  const hasActiveTrip = !!tripData && groupedWaypoints.length > 0;
  const anyModalOpen = groupStatusModalVisible || assignmentModalVisible;
  const autoEnterTarget = hasActiveTrip && !anyModalOpen;

  useEffect(() => {
    if (!isPipAvailable) return;
    setAutoEnterEnabled(autoEnterTarget);
    // Al desmontar (cambio de pantalla, cierre de app) siempre desactivamos,
    // para no dejar la app "pegada" en PiP en arranques futuros.
    return () => setAutoEnterEnabled(false);
  }, [isPipAvailable, autoEnterTarget, setAutoEnterEnabled]);

  // ----- Position tracking state -----
  const [isTraveling, setIsTraveling] = useState<boolean>(false);
  const [currentPosition, setCurrentPosition] = useState<Coordinate | null>(null);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [remainingDistance, setRemainingDistance] = useState<number>(0);
  const [remainingDuration, setRemainingDuration] = useState<number>(0);

  // ===== Refresh ruta optimizada (red de seguridad contra errores) =====
  const handleRefreshRoute = useCallback(async () => {
    try {
      await refreshDeliveriesAndRoute({
        currentPosition,
        fetchDeliveries,
        startRoutes,
        // El fetch actualiza DeliveryContext; evitamos que el efecto de
        // auto-arranque vuelva a calcular la misma ruta justo después.
        onBeforeFetch: () => { hasAutoStartedRef.current = true; },
      });
    } catch (err: any) {
      const message = err?.message ?? "Error desconocido al actualizar la ruta";
      console.log("[TripMapScreen] startRoutes failed:", message);
      Alert.alert("No se pudo actualizar la ruta", message);
    }
  }, [currentPosition, fetchDeliveries, startRoutes]);

  // ----- Refs for stale closures -----
  const recalculateRef = useRef(recalculateRoutesViaBackend);
  useEffect(() => {
    recalculateRef.current = recalculateRoutesViaBackend;
  });

  const routeCoordinatesRef = useRef<Coordinate[]>([]);
  const totalDistanceRef = useRef<number>(0);
  const totalDurationRef = useRef<number>(0);
  useEffect(() => {
    routeCoordinatesRef.current = routeCoordinates;
    totalDistanceRef.current = totalDistance;
    totalDurationRef.current = totalDuration;
  }, [routeCoordinates, totalDistance, totalDuration]);

  // ===== Handlers =====

  const { handleProgressGroup, handleGroupCompleted } = useGroupProgressHandlers({
    progression,
    dispatch,
    setIsTraveling,
    setTripDeliveries,
    groupedWaypoints,
    tripDeliveries,
    setGroupStatusModalParams,
    setGroupStatusModalVisible,
  });

  // ===== Hooks =====

  const { webViewRef, mapVersion, sendToMap, handleWebViewMessage } = useMapCommunication(
    handleMarkerClick,
    handleMarkerClickByDeliveryId,
  );

  useRealtimeRouteUpdates(recalculateRef);

  const { detectRouteDeviation, recalculateRouteOnDeviation } = useRouteDeviation(recalculateRef);

  useGpsTracking({
    sendToMap,
    routeCoordinates,
    totalDistance,
    totalDuration,
    groupedWaypoints,
    isTraveling,
    recalculateRef,
    routeCoordinatesRef,
    totalDistanceRef,
    totalDurationRef,
    onPositionUpdate: setCurrentPosition,
    onIndexUpdate: setCurrentIndex,
    onRemainingUpdate: useCallback((d: number, t: number) => {
      setRemainingDistance(d);
      setRemainingDuration(t);
    }, []),
    onDestinationReached: useCallback(() => setIsTraveling(false), []),
    detectRouteDeviation,
    recalculateRouteOnDeviation,
  });

  const { stepToTargetGroup, canStep } = useSimulation({
    sendToMap,
    routeCoordinates,
    totalDistance,
    totalDuration,
    groupedWaypoints,
    currentTargetGroupIndex: progression.currentTargetGroupIndex,
    onPositionUpdate: setCurrentPosition,
    onIndexUpdate: setCurrentIndex,
    onRemainingUpdate: useCallback((d: number, t: number) => {
      setRemainingDistance(d);
      setRemainingDuration(t);
    }, []),
  });

  useTripRouteSync({
    mapVersion,
    sendToMap,
    routeCoordinates,
    groupedWaypoints,
    currentPosition,
    currentIndex,
    isTraveling,
    currentTargetGroupIndex: progression.currentTargetGroupIndex,
  });

  // Auto-start routes when GPS position is ready and we have deliveries but no tripData
  const hasAutoStartedRef = useRef(false);
  useEffect(() => {
    if (hasAutoStartedRef.current || tripData || tripLoading || !currentPosition || !allDeliveries || allDeliveries.length === 0) {
      return;
    }

    hasAutoStartedRef.current = true;
    console.log("[TripMapScreen] GPS listo, ejecutando startRoutes...");
    startRoutes(allDeliveries, currentPosition).catch((err) => {
      console.log("[TripMapScreen] Auto-start routes failed:", err);
      // No reset hasAutoStartedRef — prevent infinite retry loop
    });
  }, [currentPosition, tripData, tripLoading, allDeliveries, startRoutes]);

  // ===== Effects =====

  // Initial GPS position: getLastKnownPositionAsync for instant, then getCurrentPositionAsync for accurate
  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== "granted") {
          console.log("[TripMapScreen][DEBUG] inicial: permiso de ubicación no concedido");
          return;
        }
        const lastKnown = await Location.getLastKnownPositionAsync();
        if (lastKnown && lastKnown.coords) {
          if (lastKnown.coords.latitude == null || lastKnown.coords.longitude == null) {
            console.log("[TripMapScreen][DEBUG] inicial: lastKnown coords inválidas", JSON.stringify(lastKnown.coords));
          } else {
            setCurrentPosition({
              latitude: lastKnown.coords.latitude,
              longitude: lastKnown.coords.longitude,
            });
          }
        } else {
          console.log("[TripMapScreen][DEBUG] inicial: lastKnownPosition null");
        }
        const location = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (!location || !location.coords) {
          console.log("[TripMapScreen][DEBUG] inicial: getCurrentPositionAsync devolvió location null", location);
          return;
        }
        if (location.coords.latitude == null || location.coords.longitude == null) {
          console.log("[TripMapScreen][DEBUG] inicial: current position coords inválidas", JSON.stringify(location.coords));
        }
        setCurrentPosition({
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
        });
      } catch (err) {
        console.log("[TripMapScreen][DEBUG] inicial: error obteniendo posición GPS", err);
      }
    })();
  }, []);

  // Initialize remaining distance/duration when trip data changes
  useEffect(() => {
    if (tripData?.trips?.[0]) {
      const trip = tripData.trips[0];
      setRemainingDistance(trip.distance);
      setRemainingDuration(trip.duration);
    }
  }, [tripData]);

  // ===== Render =====

  if (tripLoading && !tripData) {
    return (
      <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
        <View style={styles.container}>
          <TripMapLoadingState />
          <RealtimeStatusIndicator />
          <ElementsBottomSheet ref={bottomSheetRef} />
        </View>
      </SafeAreaView>
    );
  }

  if (tripError) {
    return (
      <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
        <View style={styles.container}>
          <TripMapErrorState message={tripError} />
          <RealtimeStatusIndicator />
          <ElementsBottomSheet ref={bottomSheetRef} />
          {/* FAB for Elements sheet */}
          <Pressable style={fabStyles.fab} onPress={handleOpenSheet}>
            <Ionicons name="list" size={24} color={CustomColors.white} />
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (!tripData || groupedWaypoints.length === 0) {
    console.log("[TripMapScreen][DEBUG] render: sin datos - tripData:", !!tripData, "groupedWaypoints:", groupedWaypoints.length);
    return (
      <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
        <View style={styles.container}>
          <TripMapView webViewRef={webViewRef} onMessage={handleWebViewMessage} />

          <ScheduledDeliveriesPanel scheduledDeliveries={scheduledDeliveries} />

          <RealtimeStatusIndicator />

          {/* Permanentes primero, opciones después */}
          <FabMenu accessibilityLabel="Opciones del mapa">
            {(close) => (
              <>
                <CenterLocationButton
                  currentPosition={currentPosition}
                  onCenter={() => {
                    if (!currentPosition) return;
                    sendToMap({
                      type: "SET_VIEW",
                      latitude: currentPosition.latitude,
                      longitude: currentPosition.longitude,
                      zoom: 16,
                      follow: true,
                    });
                    close();
                  }}
                />

                <Pressable
                  style={styles.fabMenuItem}
                  onPress={() => {
                    handleRefreshRoute();
                    close();
                  }}
                  disabled={!currentPosition || tripLoading}
                  accessibilityRole="button"
                  accessibilityLabel="Actualizar ruta"
                >
                  <Ionicons name="refresh" size={22} color={CustomColors.textDark} />
                </Pressable>

                {__DEV__ && <ManualLocationControls sendToMap={sendToMap} />}
              </>
            )}
          </FabMenu>

          <ElementsBottomSheet ref={bottomSheetRef} />
          <Pressable style={fabStyles.fab} onPress={handleOpenSheet}>
            <Ionicons name="list" size={24} color={CustomColors.white} />
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  // Determine current group status for the control button
  const safeIndex = Math.min(progression.currentTargetGroupIndex, Math.max(0, groupedWaypoints.length - 1));
  const currentGroup = groupedWaypoints[safeIndex];
  if (!currentGroup) {
    console.log("[TripMapScreen][DEBUG] render: currentGroup null para index", safeIndex, "total grupos:", groupedWaypoints.length);
  }
  if (currentGroup && (!currentGroup.deliveries || currentGroup.deliveries.length === 0)) {
    console.log("[TripMapScreen][DEBUG] render: currentGroup.deliveries vacío para index", safeIndex);
  }

  const currentGroupStatus = currentGroup
    ? (progression.deliveryStatusOverrides.get(currentGroup.deliveries?.[0]?.id) ??
      currentGroup.deliveries?.[0]?.deliveryStatus?.title)
    : null;
  const hasAssignments = tripDeliveries.length > 0;

  // ===== Layout compacto para la ventana flotante (PiP) =====
  // En PiP la ventana (240×360dp) se usa para vigilar el mapa en vivo: se
  // muestra SOLO el mapa + el indicador de conexión con el servidor (wifi).
  // Nada más: sin banner, paneles, FABs, controles ni modales (la ventana
  // además no recibe toques; el sistema provee expandir/cerrar). Los tabs
  // también se ocultan — ver app/(tabs)/_layout.tsx.
  //
  // IMPORTANTE: la raíz del árbol (SafeAreaView > View > TripMapView) debe ser
  // idéntica a la del layout completo. Si cambia el tipo del nodo raíz, React
  // desmonta el WebView y Leaflet pierde ruta/marcadores justo al minimizar.
  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
      <View style={styles.container}>
        <TripMapView webViewRef={webViewRef} onMessage={handleWebViewMessage} />

        {isInPipMode ? (
          <RealtimeStatusIndicator />
        ) : (
          <>
        <ScheduledDeliveriesPanel scheduledDeliveries={scheduledDeliveries} />

        <RealtimeStatusIndicator />

        {/* Botones de la esquina superior derecha, colapsados en un FAB.
            Orden: primero los permanentes, después las opciones. */}
        <FabMenu accessibilityLabel="Opciones del mapa">
          {(close) => (
            <>
              {/* ── Permanentes ─────────────────────────────── */}
              <CenterLocationButton
                currentPosition={currentPosition}
                onCenter={() => {
                  if (!currentPosition) return;
                  sendToMap({
                    type: "SET_VIEW",
                    latitude: currentPosition.latitude,
                    longitude: currentPosition.longitude,
                    zoom: 16,
                    follow: true,
                  });
                  close();
                }}
              />

              <Pressable
                style={styles.fabMenuItem}
                onPress={() => {
                  handleRefreshRoute();
                  close();
                }}
                disabled={!currentPosition || tripLoading}
                accessibilityRole="button"
                accessibilityLabel="Actualizar ruta"
              >
                <Ionicons name="refresh" size={22} color={CustomColors.textDark} />
              </Pressable>

              {/* Minimizar a ventana flotante (PiP). Visible solo con viaje
                  activo: el propio módulo es no-op si el dispositivo no
                  soporta PiP. */}
              {hasActiveTrip && isPipAvailable && (
                <Pressable
                  style={styles.fabMenuItem}
                  onPress={() => {
                    minimizeToPip();
                    close();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Minimizar a ventana flotante"
                >
                  <Ionicons name="contract" size={22} color={CustomColors.textDark} />
                </Pressable>
              )}

              {/* ── Opciones ────────────────────────────────── */}
              {__DEV__ && groupedWaypoints.length > 0 && (
                <SimulationControls
                  onPress={stepToTargetGroup}
                  disabled={!canStep}
                />
              )}

              {__DEV__ && <ManualLocationControls sendToMap={sendToMap} />}
            </>
          )}
        </FabMenu>

        <View style={styles.stepperContainer}>
          <TripPhaseStepper
            currentGroupType={currentGroup?.type}
            currentGroupStatus={currentGroupStatus}
            isTraveling={isTraveling}
            currentTargetGroupIndex={progression.currentTargetGroupIndex}
            totalGroups={groupedWaypoints.length}
            hasAssignments={hasAssignments}
            isDisabled={!currentGroup || !hasAssignments}
            onPress={() => currentGroup && handleProgressGroup(currentGroup.deliveries)}
          />
        </View>

        <RouteInfoPanel
          pointsCount={groupedWaypoints.length}
          totalDistance={totalDistance}
          totalDuration={totalDuration}
          isTraveling={isTraveling}
          remainingDistance={remainingDistance}
          remainingDuration={remainingDuration}
        />

        {/* FAB for Elements sheet */}
        <Pressable style={fabStyles.fab} onPress={handleOpenSheet}>
          <Ionicons name="list" size={24} color={CustomColors.white} />
        </Pressable>

        {/* Elements Bottom Sheet */}
        <ElementsBottomSheet ref={bottomSheetRef} />

        {tripLoading && tripData && (
          <View style={styles.processingBanner}>
            <ActivityIndicator size="small" color={CustomColors.textLight} />
            <Text style={styles.processingBannerText}>Actualizando ruta...</Text>
          </View>
        )}

        <AssignmentDetailsModal
          visible={assignmentModalVisible && !!selectedAssignment}
          onClose={() => {
            if (!selectedAssignment) {
              console.log("[TripMapScreen][DEBUG] assignmentModal: cerrando sin selectedAssignment");
            }
            setAssignmentModalVisible(false);
            setSelectedAssignment(null);
          }}
          assignment={selectedAssignment ?? ({} as DeliveryItemAdapter)}
          allAssignments={tripDeliveries}
        />

        {groupStatusModalParams && (
          <GroupStatusUpdateModal
            // Remontar por grupo (no solo por estado): si dos grupos tienen el
            // mismo estado, el modal debe arrancar limpio (nota, foto, código).
            key={`${groupStatusModalParams.ids.join("-")}:${groupStatusModalParams.currentStatus}`}
            visible={groupStatusModalVisible}
            onClose={() => setGroupStatusModalVisible(false)}
            onSuccess={(newStatus: string, freshDeliveries: DeliveryItemAdapter[]) =>
              handleGroupCompleted(groupStatusModalParams.ids, newStatus, freshDeliveries)
            }
            ids={groupStatusModalParams.ids}
            assignmentType={groupStatusModalParams.assignmentType}
            groupTitle={groupStatusModalParams.groupTitle}
            currentStatus={groupStatusModalParams.currentStatus}
            totalAmount={groupStatusModalParams.totalAmount}
          />
        )}
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const fabStyles = StyleSheet.create({
  fab: {
    position: "absolute",
    // Justo debajo del botón de wifi (top 16 + 46 de alto + 8 de separación),
    // alineado con su centro horizontal (wifi left 16 + 46/2 - 56/2 = 11).
    top: 70,
    left: 11,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: CustomColors.primary,
    alignItems: "center",
    justifyContent: "center",
    elevation: 8,
    shadowColor: CustomColors.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    zIndex: 100,
  },
});
