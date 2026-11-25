import React, { useEffect, useState } from "react";
import { TouchableOpacity, View } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

/**
 * Botón del stepper del viaje. Tres variantes:
 * - `circle`: círculo gris con el número del paso.
 * - `active`: píldora azul que revela la etiqueta de la fase actual.
 * - `final`: píldora coral de la meta.
 *
 * Adaptado de driver-app (features/trips/screens/running) a los colores y
 * dependencias de delivery. Reanimated ya está instalado en este proyecto.
 */
export type StepButtonVariant = "circle" | "active" | "final";

const VARIANT_INDEX: Record<StepButtonVariant, number> = {
  circle: 0,
  active: 1,
  final: 2,
};

// El orden coincide con VARIANT_INDEX: [circle, active, final].
const BG_COLORS = ["#E9E9EF", "#25215F", "#F16F63"];
const TEXT_COLORS = ["#9B99B5", "#FEF1EF", "#FEF1EF"];

const COLOR_DURATION = 200;
const FADE_DURATION = 100;

const AnimatedTouchable = Animated.createAnimatedComponent(TouchableOpacity);

interface AnimatedStepButtonProps {
  label: string;
  variant: StepButtonVariant;
  style?: any;
  textStyle?: any;
  onPress?: () => void;
  disable?: boolean;
  icon?: React.ReactNode;
  /** Variante desde la que animar el color en el primer montaje. */
  initialVariant?: StepButtonVariant;
  accessibilityLabel?: string;
}

const AnimatedStepButton: React.FC<AnimatedStepButtonProps> = ({
  label,
  variant,
  style,
  textStyle,
  onPress,
  disable,
  icon,
  initialVariant,
  accessibilityLabel,
}) => {
  const colorIndex = useSharedValue(VARIANT_INDEX[initialVariant ?? variant]);
  const textOpacity = useSharedValue(1);
  // Inicializador lazy: el label se congela en el montaje y se re-sincroniza
  // solo en el valle del fade (ver efecto más abajo).
  const [displayLabel, setDisplayLabel] = useState(() => label);

  // Transición suave de color al cambiar de variante.
  useEffect(() => {
    colorIndex.value = withTiming(VARIANT_INDEX[variant], {
      duration: COLOR_DURATION,
    });
  }, [variant, colorIndex]);

  // Fade out, swap del texto en el valle y fade in.
  useEffect(() => {
    if (label === displayLabel) return;
    textOpacity.value = withTiming(
      0,
      { duration: FADE_DURATION },
      (finished) => {
        if (finished) scheduleOnRN(setDisplayLabel, label);
      },
    );
  }, [label, displayLabel, textOpacity]);

  useEffect(() => {
    textOpacity.value = withTiming(1, { duration: FADE_DURATION });
  }, [displayLabel, textOpacity]);

  const animatedContainerStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(colorIndex.value, [0, 1, 2], BG_COLORS),
  }));

  const animatedTextStyle = useAnimatedStyle(() => ({
    color: interpolateColor(colorIndex.value, [0, 1, 2], TEXT_COLORS),
    opacity: textOpacity.value,
  }));

  return (
    <AnimatedTouchable
      style={[style, animatedContainerStyle]}
      onPress={onPress}
      disabled={disable}
      hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disable }}
    >
      {icon ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          <Animated.Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
            style={[textStyle, animatedTextStyle]}
          >
            {displayLabel}
          </Animated.Text>
          {icon}
        </View>
      ) : (
        <Animated.Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
          style={[textStyle, animatedTextStyle]}
        >
          {displayLabel}
        </Animated.Text>
      )}
    </AnimatedTouchable>
  );
};

AnimatedStepButton.displayName = "AnimatedStepButton";
export default AnimatedStepButton;
