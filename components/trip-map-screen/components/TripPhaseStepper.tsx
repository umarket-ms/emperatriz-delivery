import React from "react";
import { StyleSheet, View } from "react-native";
import { CustomColors } from "@/constants/CustomColors";
import { AssignmentType } from "@/utils/enum";
import AnimatedStepButton from "./AnimatedStepButton";
import {
  getPhaseLabel,
  isPhaseActionable,
  resolveActivePhaseIndex,
  TRIP_PHASES,
  type ActivePhaseInput,
} from "../utils/tripPhases";

const CIRCLE_SIZE = 40;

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
 * Dos fases por grupo: Iniciar Viaje → Finalizar. La activa se deriva
 * del estado del grupo actual, no del GPS, para que al pasar al siguiente
 * assignment el botón vuelva a estar disponible.
 *
 * La fase 1 sólo se ofrece como botón mientras su modal pueda sacar
 * «En progreso»; ya en camino, el botón pasa a ser la fase 2 («Finalizar»),
 * cuyo modal cierra con «Recoger»/«Entregado».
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
        {TRIP_PHASES.map((phase, index) => {
          const isActive = index === activePhaseIndex;
          const label = getPhaseLabel(index, currentGroupType, currentGroupStatus);
          const canPress = isActive && actionable;

          return (
            <AnimatedStepButton
              key={phase.id}
              label={isActive ? label : String(phase.step)}
              variant={isActive ? "active" : "circle"}
              style={isActive ? styles.activeButton : styles.circleButton}
              textStyle={isActive ? styles.activeText : styles.circleText}
              onPress={canPress ? onPress : undefined}
              disable={!canPress}
              accessibilityLabel={
                isActive ? label : `Paso ${phase.step}: ${label}`
              }
            />
          );
        })}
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
  // Los pasos comparten el mismo ancho: flex:1 + minWidth:0 evita que
  // el botón activo (con etiqueta larga) se coma el espacio de los demás.
  circleButton: {
    flex: 1,
    minWidth: 0,
    height: CIRCLE_SIZE,
    borderRadius: CIRCLE_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  activeButton: {
    flex: 1,
    minWidth: 0,
    height: CIRCLE_SIZE,
    borderRadius: CIRCLE_SIZE / 2,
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
