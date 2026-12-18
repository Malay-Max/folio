import React, { useEffect, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  Easing,
  FadeInDown,
  interpolate,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";
import { COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export function StaggerCard({
  index = 0,
  style,
  children,
}: {
  index?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  return (
    <Animated.View
      entering={FadeInDown.delay(Math.min(index, 8) * 60)
        .duration(320)
        .easing(Easing.out(Easing.cubic))}
      style={[styles.card, style]}
    >
      {children}
    </Animated.View>
  );
}

export function SpringPressable({
  children,
  style,
  onPress,
  disabled,
  ...rest
}: PressableProps & {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const scale = useSharedValue(1);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const flat = (StyleSheet.flatten(style) || {}) as Record<string, unknown>;
  const outerLayoutStyle: Record<string, unknown> = {};
  for (const key of [
    "flex",
    "flexGrow",
    "flexShrink",
    "flexBasis",
    "width",
    "minWidth",
    "maxWidth",
    "alignSelf",
    "margin",
    "marginTop",
    "marginBottom",
    "marginLeft",
    "marginRight",
    "marginHorizontal",
    "marginVertical",
  ]) {
    if (flat[key] !== undefined) outerLayoutStyle[key] = flat[key];
  }

  return (
    <Pressable
      disabled={disabled}
      style={outerLayoutStyle as ViewStyle}
      onPressIn={() => {
        if (!disabled) {
          scale.value = withSpring(0.96, { damping: 14, stiffness: 280 });
        }
      }}
      onPressOut={() => {
        scale.value = withSpring(1, { damping: 12, stiffness: 260 });
      }}
      onPress={onPress}
      {...rest}
    >
      <Animated.View
        style={[
          animStyle,
          disabled && { opacity: 0.45 },
          style,
          outerLayoutStyle.flex !== undefined ? { flex: undefined, width: "100%" } : null,
          Platform.OS === "web" ? ({ cursor: disabled ? "default" : "pointer" } as ViewStyle) : null,
        ]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}

export function LivePulseDot({
  color = COLORS.secondary,
  size = 8,
}: {
  color?: string;
  size?: number;
}) {
  const pulse = useSharedValue(1);

  useEffect(() => {
    pulse.value = withRepeat(
      withSequence(
        withTiming(1.6, { duration: 900, easing: Easing.linear }),
        withTiming(1, { duration: 900, easing: Easing.linear })
      ),
      -1,
      false
    );
  }, [pulse]);

  const haloStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
    opacity: interpolate(pulse.value, [1, 1.6], [0.55, 0]),
  }));

  return (
    <View style={{ width: size * 2, height: size * 2, alignItems: "center", justifyContent: "center" }}>
      <Animated.View
        style={[
          {
            position: "absolute",
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: color,
          },
          haloStyle,
        ]}
      />
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

export function AnimatedProgressRing({
  progressPct,
  size = 84,
  strokeWidth = 8,
  color = COLORS.secondary,
  trackColor = COLORS.surfaceContainerHigh,
  label,
}: {
  progressPct: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  trackColor?: string;
  label?: string;
}) {
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, progressPct));
  const targetOffset = circumference * (1 - pct / 100);
  const animOffset = useSharedValue(circumference);

  useEffect(() => {
    animOffset.value = withTiming(targetOffset, {
      duration: 650,
      easing: Easing.out(Easing.cubic),
    });
  }, [animOffset, targetOffset]);

  const circleProps = useAnimatedProps(() => ({
    strokeDashoffset: animOffset.value,
  }));

  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: "-90deg" }] }}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={trackColor}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeLinecap="round"
          fill="none"
          animatedProps={circleProps}
        />
      </Svg>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text
            style={{
              fontFamily: FONTS.sansBold,
              fontSize: Math.round(size * 0.22),
              color: COLORS.textPrimary,
            }}
          >
            {label ?? `${Math.round(pct)}%`}
          </Text>
        </View>
      </View>
    </View>
  );
}

export function FlipFlashcard3D({
  front,
  back,
  calloutType = "flashcard",
}: {
  front: string;
  back: string;
  calloutType?: string;
}) {
  const flipped = useSharedValue(0);
  const [frontH, setFrontH] = useState(132);
  const [backH, setBackH] = useState(132);
  const cardHeight = Math.max(132, frontH, backH);

  const toggle = () => {
    flipped.value = withSpring(flipped.value === 0 ? 1 : 0, {
      damping: 16,
      stiffness: 180,
    });
  };

  const frontStyle = useAnimatedStyle(() => {
    const rotate = interpolate(flipped.value, [0, 1], [0, 180]);
    return {
      transform: [{ perspective: 900 }, { rotateY: `${rotate}deg` }],
      backfaceVisibility: "hidden",
      opacity: flipped.value < 0.5 ? 1 : 0,
    };
  });

  const backStyle = useAnimatedStyle(() => {
    const rotate = interpolate(flipped.value, [0, 1], [180, 360]);
    return {
      transform: [{ perspective: 900 }, { rotateY: `${rotate}deg` }],
      backfaceVisibility: "hidden",
      opacity: flipped.value >= 0.5 ? 1 : 0,
    };
  });

  return (
    <Pressable onPress={toggle} style={{ minHeight: cardHeight, marginBottom: 10 }}>
      <Animated.View
        onLayout={(e) => setFrontH(Math.ceil(e.nativeEvent.layout.height))}
        style={[
          styles.flashcardFace,
          styles.flashcardFront,
          { minHeight: cardHeight },
          frontStyle,
        ]}
      >
        <View style={styles.flashcardTopRow}>
          <Text style={styles.flashcardTag}>{calloutType.toUpperCase()}</Text>
          <Text style={styles.flashcardHint}>Tap to flip ↻</Text>
        </View>
        <Text style={styles.flashcardFrontText}>{front}</Text>
      </Animated.View>

      <Animated.View
        onLayout={(e) => setBackH(Math.ceil(e.nativeEvent.layout.height))}
        style={[
          styles.flashcardFace,
          styles.flashcardBack,
          { position: "absolute", top: 0, left: 0, right: 0, minHeight: cardHeight },
          backStyle,
        ]}
      >
        <View style={styles.flashcardTopRow}>
          <Text style={[styles.flashcardTag, { color: COLORS.secondaryDeep }]}>ANSWER</Text>
          <Text style={styles.flashcardHint}>Tap to return ↻</Text>
        </View>
        <Text style={styles.flashcardBackText}>{back}</Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surfaceCard,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    padding: 16,
    ...SHADOWS.card,
  },
  flashcardFace: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: 16,
    minHeight: 132,
    justifyContent: "space-between",
    ...SHADOWS.subtle,
  },
  flashcardFront: {
    backgroundColor: COLORS.surfaceCard,
    borderColor: COLORS.borderHairline,
  },
  flashcardBack: {
    backgroundColor: COLORS.secondarySoft,
    borderColor: COLORS.secondaryContainer,
  },
  flashcardTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  flashcardTag: {
    fontFamily: FONTS.monoMedium,
    fontSize: 10,
    color: COLORS.primaryDeep,
    letterSpacing: 0.6,
  },
  flashcardHint: {
    fontFamily: FONTS.sansMedium,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  flashcardFrontText: {
    fontFamily: FONTS.serifSemiBold,
    fontSize: 15,
    lineHeight: 22,
    color: COLORS.textPrimary,
  },
  flashcardBackText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 14,
    lineHeight: 21,
    color: COLORS.textPrimary,
  },
});
