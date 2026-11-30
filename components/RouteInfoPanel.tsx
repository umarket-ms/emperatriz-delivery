import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/Themed';
import { CustomColors } from '@/constants/CustomColors';

interface RouteInfoPanelProps {
  pointsCount: number;
  totalDistance: number; // meters
  totalDuration: number; // seconds
  isTraveling?: boolean;
  remainingDistance?: number; // meters
  remainingDuration?: number; // seconds
}

/**
 * Resumen de la ruta en UNA sola línea: icono + valor para puntos, distancia
 * y tiempo. Los iconos sustituyen a las etiquetas para ahorrar horizontal.
 * Mantiene la misma información (total / restante según isTraveling).
 */
const RouteInfoPanel: React.FC<RouteInfoPanelProps> = ({
  pointsCount,
  totalDistance,
  totalDuration,
  isTraveling = false,
  remainingDistance,
  remainingDuration,
}) => {
  const distance = (
    (isTraveling && remainingDistance !== undefined ? remainingDistance : totalDistance) / 1000
  ).toFixed(2);
  const minutes = Math.round(
    (isTraveling && remainingDuration !== undefined ? remainingDuration : totalDuration) / 60,
  );
  const distanceLabel = isTraveling ? 'Distancia restante' : 'Distancia total';
  const timeLabel = isTraveling ? 'Tiempo restante' : 'Tiempo estimado';

  return (
    <View style={styles.infoPanel}>
      <View style={styles.infoPanelRow}>
        <View style={styles.infoPanelItem} accessibilityLabel={`Puntos de entrega: ${pointsCount}`}>
          <Ionicons name="people-outline" size={15} style={styles.icon} />
          <Text style={styles.infoPanelValue} numberOfLines={1}>{pointsCount}</Text>
        </View>

        <View style={styles.infoPanelItem} accessibilityLabel={`${distanceLabel}: ${distance} kilómetros`}>
          <Ionicons name="navigate-outline" size={15} style={styles.icon} />
          <Text style={styles.infoPanelValue} numberOfLines={1}>{distance} km</Text>
        </View>

        <View style={styles.infoPanelItem} accessibilityLabel={`${timeLabel}: ${minutes} minutos`}>
          <Ionicons name="time-outline" size={15} style={styles.icon} />
          <Text style={styles.infoPanelValue} numberOfLines={1}>{minutes} min</Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  infoPanel: {
    position: 'absolute',
    bottom: 8,
    left: 12,
    right: 12,
    backgroundColor: CustomColors.backgroundDark,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    boxShadow: '0px 2px 4px rgba(0,0,0,0.3)',
  },
  infoPanelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  infoPanelItem: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: 4,
  },
  icon: {
    color: CustomColors.textLight,
    opacity: 0.75,
  },
  infoPanelValue: {
    color: CustomColors.textLight,
    fontSize: 13,
    fontWeight: 'bold',
  },
});

export default RouteInfoPanel;
