import React from "react";
import { StyleSheet, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { CustomColors } from "@/constants/CustomColors";
import { AssignmentType } from "@/utils/enum";
import AnimatedStepButton from "./AnimatedStepButton";
import {
  isPhaseActionable,
  resolveActivePhaseIndex,
  TRIP_PHASES,
  type ActivePhaseInput,
} from "../utils/tripPhases";

const CIRCLE_SIZE = 40;
const FLAG_COLOR = "#F16F63";

interface TripPhaseStepperProps {
  currentGroupType?: AssignmentType | null;
  currentGroupStatus: string | null;
  isTraveling: boolean;
  currentTargetGroupIndex: number;
  totalGroups: number;
  hasAssignments: boolean;
  isDisabled: boolean;
  /** Abre el modal de cambio de estado del grupo activo (flujo existente). */
  onPress: () => void;
}

/**
 * Barra de fases del viaje. Los pasos pendientes se ven como círculos
 * numerados; el activo se expande y muestra la etiqueta de la fase, y la meta
 * se representa con una bandera de ajedrez que se revela al finalizar.
 *
 * La fase activa se deriva del estado existente del viaje (índice de grupo,
 * estado del grupo y tracking GPS), así que no hay estado nuevo que sincronizar.
 */
const TripPhaseStepper: React.FC<TripPhaseStepperProps> = React.memo(
  ({
    currentGroupType,
    currentGroupStatus,
    isTraveling,
    currentTargetGroupIndex,
    totalGroups,
    hasAssignments,
    isDisabled,
    onPress,
  }) => {
    const phaseInput: ActivePhaseInput = {
      assignmentType: currentGroupType,
      status: currentGroupStatus,
      isTraveling,
      currentTargetGroupIndex,
      totalGroups,
    };

    const activePhaseIndex = resolveActivePhaseIndex(phaseInput);
    const actionable = isPhaseActionable(activePhaseIndex, phaseInput) && !isDisabled;

    return (
      <View
        style={[styles.statusBar, !hasAssignments && styles.fadedBar]}
        accessibilityLabel="Progreso del viaje"
      >
        {TRIP_PHASES.slice(0, -1).map((phase, index) => {
          const isActive = index === activePhaseIndex;
          const canPress = isActive && actionable;

          return (
            <AnimatedStepButton
              key={phase.id}
              label={isActive ? phase.label : String(phase.step)}
              variant={isActive ? "active" : "circle"}
              style={isActive ? styles.activeButton : styles.circleButton}
              textStyle={isActive ? styles.activeText : styles.circleText}
              onPress={canPress ? onPress : undefined}
              disable={!canPress}
              accessibilityLabel={
                isActive ? phase.label : `Paso ${phase.step}: ${phase.label}`
              }
            />
          );
        })}

        {activePhaseIndex === 5 ? (
          <AnimatedStepButton
            label="Meta"
            variant="final"
            initialVariant="active"
            style={styles.finalButton}
            textStyle={styles.activeText}
            icon={
              <MaterialCommunityIcons
                name="flag-checkered"
                size={14}
                color={CustomColors.textLight}
              />
            }
            onPress={undefined}
            disable
            accessibilityLabel="Meta: viaje finalizado"
          />
        ) : (
          <View style={styles.flagBadge} accessibilityLabel="Meta del viaje">
            <MaterialCommunityIcons
              name="flag-checkered"
              size={18}
              color={CustomColors.textLight}
            />
          </View>
        )}
      </View>
    );
  },
);

TripPhaseStepper.displayName = "TripPhaseStepper";
export default TripPhaseStepper;

const styles = StyleSheet.create({
  statusBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "nowrap",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 28,
    backgroundColor: CustomColors.backgroundDark,
    borderWidth: 1,
    borderColor: CustomColors.border,
    boxShadow: "0px 2px 4px rgba(17,24,39,0.35)",
  },
  fadedBar: {
    opacity: 0.5,
  },
  circleButton: {
    width: CIRCLE_SIZE,
    height: CIRCLE_SIZE,
    borderRadius: CIRCLE_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  activeButton: {
    flex: 1,
    height: CIRCLE_SIZE,
    paddingHorizontal: 12,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  finalButton: {
    flex: 1,
    height: CIRCLE_SIZE,
    paddingHorizontal: 12,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  flagBadge: {
    width: CIRCLE_SIZE,
    height: CIRCLE_SIZE,
    borderRadius: CIRCLE_SIZE / 2,
    backgroundColor: FLAG_COLOR,
    alignItems: "center",
    justifyContent: "center",
  },
  circleText: {
    color: "#9B99B5",
    fontSize: 12,
    fontWeight: "bold",
    textAlign: "center",
  },
  activeText: {
    color: "#FEF1EF",
    fontSize: 12,
    fontWeight: "bold",
    textAlign: "center",
  },
});
