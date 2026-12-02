import React from "react";
import { Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { styles } from "../tripMapStyles";
import { CustomColors } from "@/constants/CustomColors";

interface SimulationControlsProps {
  /** Salta el mensajero a la parada que es destino ahora mismo. */
  onPress: () => void;
  /** Sin paradas pendientes: no hay a dónde saltar. */
  disabled: boolean;
}

/**
 * Botón de simulación de llegada (sólo __DEV__): cada pulsación lleva al
 * mensajero a la parada destino actual. No reproduce la ruta sola, así que no
 * hay estado de reproducción que mostrar.
 */
const SimulationControls: React.FC<SimulationControlsProps> = React.memo(
  ({ onPress, disabled }) => {
    return (
      <Pressable
        style={[styles.fabMenuItem, disabled && localStyles.disabled]}
        onPress={disabled ? undefined : onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Saltar el mensajero a la siguiente parada"
        accessibilityState={{ disabled }}
      >
        <Ionicons
          name="arrow-forward"
          size={22}
          color={CustomColors.textDark}
        />
      </Pressable>
    );
  },
);

SimulationControls.displayName = "SimulationControls";
export default SimulationControls;

const localStyles = StyleSheet.create({
  disabled: {
    opacity: 0.4,
  },
});
