import React, { useEffect } from "react";
import { AccessibilityInfo, View } from "react-native";
import Svg, {
  Circle,
  Ellipse,
  G,
  Line,
  Path,
  Rect,
} from "react-native-svg";
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { COLORS } from "@/theme/tokens";

export type PipPose =
  | "peeking"
  | "kindleCap"
  | "magnifyingGlass"
  | "flashcards"
  | "pencilCheer"
  | "scholarCap"
  | "compass"
  | "brassKey";

const AnimatedG = Animated.createAnimatedComponent(G);

export function PipMascot({
  pose = "peeking",
  size = 64,
  animated = true,
}: {
  pose?: PipPose;
  size?: number;
  animated?: boolean;
}) {
  const floatY = useSharedValue(0);
  const blinkScale = useSharedValue(1);
  const sparkleOpacity = useSharedValue(0.4);
  const reduceMotion = useSharedValue(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (!mounted) return;
      reduceMotion.value = enabled;
      if (enabled || !animated) return;

      floatY.value = withRepeat(
        withSequence(
          withTiming(-4, { duration: 1600, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration: 1600, easing: Easing.inOut(Easing.sin) })
        ),
        -1,
        false
      );

      blinkScale.value = withRepeat(
        withSequence(
          withDelay(3400, withTiming(0.12, { duration: 90 })),
          withTiming(1, { duration: 120 })
        ),
        -1,
        false
      );

      sparkleOpacity.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 850, easing: Easing.inOut(Easing.ease) }),
          withTiming(0.35, { duration: 850, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        false
      );
    });
    return () => {
      mounted = false;
    };
  }, [animated, blinkScale, floatY, reduceMotion, sparkleOpacity]);

  const containerStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: floatY.value }],
  }));

  const eyeProps = useAnimatedProps(() => ({
    transform: [
      { translateY: 35 },
      { scaleY: blinkScale.value },
      { translateY: -35 },
    ],
  }));

  const sparkleProps = useAnimatedProps(() => ({
    opacity: sparkleOpacity.value,
  }));

  return (
    <Animated.View style={[{ width: size, height: size }, containerStyle]}>
      <Svg width={size} height={size} viewBox="0 0 80 80" fill="none">
        {/* Fluffy Striped Tail (shown on standing/full-pose variants) */}
        {(pose === "scholarCap" || pose === "compass" || pose === "brassKey" || pose === "pencilCheer") && (
          <G>
            <Path
              d="M55 58 C69 56, 74 44, 67 36 C61 30, 53 39, 52 50 Z"
              fill={COLORS.pipFur}
              stroke={COLORS.pipEspresso}
              strokeWidth={1.6}
            />
            <Path
              d="M61 48 C64 45, 67 41, 65 38"
              stroke={COLORS.pipEspresso}
              strokeWidth={2.2}
              strokeLinecap="round"
            />
            <Path
              d="M58 53 C61 52, 64 49, 64 47"
              stroke={COLORS.pipEspresso}
              strokeWidth={2}
              strokeLinecap="round"
            />
          </G>
        )}

        {/* Torso / Belly for full-body poses */}
        {pose !== "peeking" && pose !== "kindleCap" && (
          <G>
            <Ellipse
              cx={40}
              cy={58}
              rx={15}
              ry={13}
              fill={COLORS.pipFur}
              stroke={COLORS.pipEspresso}
              strokeWidth={1.5}
            />
            <Ellipse cx={40} cy={60} rx={9} ry={8.5} fill={COLORS.pipCream} />
          </G>
        )}

        {/* Ears */}
        <Circle cx={22} cy={22} r={7.5} fill={COLORS.pipEspresso} />
        <Circle cx={22} cy={22} r={3.8} fill={COLORS.pipCream} />
        <Circle cx={58} cy={22} r={7.5} fill={COLORS.pipEspresso} />
        <Circle cx={58} cy={22} r={3.8} fill={COLORS.pipCream} />

        {/* Kindle Reading Cap */}
        {pose === "kindleCap" && (
          <G>
            <Path d="M23 21 C26 9, 54 9, 57 21 Z" fill={COLORS.secondaryDeep} />
            <Path
              d="M19 21 Q40 25 61 21"
              stroke="#2F5A47"
              strokeWidth={2.8}
              strokeLinecap="round"
            />
            <Circle cx={40} cy={11} r={2.8} fill={COLORS.tertiaryFixed} />
          </G>
        )}

        {/* Scholar Mortarboard Cap */}
        {pose === "scholarCap" && (
          <G>
            <Path
              d="M40 7 L60 15 L40 22 L20 15 Z"
              fill={COLORS.pipEspresso}
              stroke={COLORS.pipBrass}
              strokeWidth={1.2}
            />
            <Rect x={30} y={18} width={20} height={6} rx={2} fill={COLORS.pipEspresso} />
            <Line x1={56} y1={16} x2={58} y2={28} stroke={COLORS.pipBrass} strokeWidth={1.8} />
            <Circle cx={58} cy={29} r={2.2} fill={COLORS.pipBrass} />
          </G>
        )}

        {/* Head */}
        <Ellipse
          cx={40}
          cy={36}
          rx={20}
          ry={17}
          fill={COLORS.pipFur}
          stroke={COLORS.pipEspresso}
          strokeWidth={1.4}
        />

        {/* Cream Cheeks & Muzzle */}
        <Ellipse cx={28} cy={40} rx={7.5} ry={5.5} fill={COLORS.pipCream} />
        <Ellipse cx={52} cy={40} rx={7.5} ry={5.5} fill={COLORS.pipCream} />
        <Ellipse cx={40} cy={42} rx={6} ry={4.5} fill={COLORS.pipCream} />

        {/* Tiny Round Brass Reading Glasses */}
        <Circle
          cx={31}
          cy={35}
          r={5.8}
          stroke={COLORS.pipBrass}
          strokeWidth={2}
          fill="rgba(255,248,240,0.22)"
        />
        <Circle
          cx={49}
          cy={35}
          r={5.8}
          stroke={COLORS.pipBrass}
          strokeWidth={2}
          fill="rgba(255,248,240,0.22)"
        />
        <Line x1={36.8} y1={35} x2={43.2} y2={35} stroke={COLORS.pipBrass} strokeWidth={2} />

        {/* Animated Blinking Eyes */}
        <AnimatedG animatedProps={eyeProps}>
          <Circle cx={31} cy={35} r={2.3} fill={COLORS.textPrimary} />
          <Circle cx={49} cy={35} r={2.3} fill={COLORS.textPrimary} />
          <Circle cx={30.3} cy={34.2} r={0.7} fill="#FFFFFF" />
          <Circle cx={48.3} cy={34.2} r={0.7} fill="#FFFFFF" />
        </AnimatedG>

        {/* Nose & Warm Smile */}
        <Ellipse cx={40} cy={40.8} rx={2.8} ry={2} fill={COLORS.textPrimary} />
        <Path
          d="M37 44 Q40 46.8 43 44"
          stroke={COLORS.textPrimary}
          strokeWidth={1.6}
          strokeLinecap="round"
        />

        {/* Sage-Green Knitted Scarf */}
        <Path
          d="M23 49 Q40 56 57 49 L54 57 Q40 62 26 57 Z"
          fill={COLORS.pipScarf}
          stroke="#2F5A47"
          strokeWidth={1.2}
        />
        <Path d="M46 53 L50 64 L42 64 Z" fill={COLORS.pipScarfDark} />

        {/* Pose-Specific Accessories */}
        {pose === "magnifyingGlass" && (
          <G>
            <Circle
              cx={61}
              cy={56}
              r={8.5}
              fill="rgba(255,248,240,0.85)"
              stroke={COLORS.pipBrass}
              strokeWidth={2.5}
            />
            <Line
              x1={67}
              y1={62}
              x2={74}
              y2={70}
              stroke={COLORS.pipEspresso}
              strokeWidth={3.5}
              strokeLinecap="round"
            />
          </G>
        )}

        {pose === "flashcards" && (
          <G>
            <Rect
              x={11}
              y={52}
              width={18}
              height={14}
              rx={3}
              fill="#FFFFFF"
              stroke={COLORS.pipBrass}
              strokeWidth={1.6}
              transform="rotate(-10 20 59)"
            />
            <Line x1={15} y1={57} x2={24} y2={56} stroke={COLORS.primary} strokeWidth={1.6} />
            <Line x1={15} y1={61} x2={22} y2={60} stroke={COLORS.textSecondary} strokeWidth={1.4} />
          </G>
        )}

        {pose === "pencilCheer" && (
          <G>
            <Path
              d="M57 43 L68 32 L72 36 L61 47 Z"
              fill={COLORS.tertiary}
              stroke={COLORS.pipEspresso}
              strokeWidth={1.3}
            />
            <Path d="M57 43 L54 49 L61 47 Z" fill={COLORS.pipCream} stroke={COLORS.pipEspresso} strokeWidth={1.1} />
          </G>
        )}

        {pose === "compass" && (
          <G>
            <Circle
              cx={19}
              cy={58}
              r={8}
              fill="#FFF8F0"
              stroke={COLORS.pipBrass}
              strokeWidth={2.2}
            />
            <Path d="M19 52 L21.5 58 L19 64 L16.5 58 Z" fill={COLORS.primary} />
          </G>
        )}

        {pose === "brassKey" && (
          <G>
            <Circle cx={17} cy={55} r={5} fill="none" stroke={COLORS.pipBrass} strokeWidth={2.4} />
            <Line x1={22} y1={55} x2={34} y2={55} stroke={COLORS.pipBrass} strokeWidth={2.4} strokeLinecap="round" />
            <Line x1={30} y1={55} x2={30} y2={59} stroke={COLORS.pipBrass} strokeWidth={2} strokeLinecap="round" />
            <Line x1={33} y1={55} x2={33} y2={59} stroke={COLORS.pipBrass} strokeWidth={2} strokeLinecap="round" />
          </G>
        )}

        {/* Twinkling Sparkles on Mastery / Scholar Cap */}
        {pose === "scholarCap" && (
          <AnimatedG animatedProps={sparkleProps}>
            <Path
              d="M11 22 L12.5 17 L14 22 L19 23.5 L14 25 L12.5 30 L11 25 L6 23.5 Z"
              fill={COLORS.tertiary}
            />
            <Path
              d="M68 18 L69 14 L70 18 L74 19 L70 20 L69 24 L68 20 L64 19 Z"
              fill={COLORS.primary}
            />
          </AnimatedG>
        )}
      </Svg>
    </Animated.View>
  );
}

export function PipBadgeRow({
  pose,
  title,
  subtitle,
  size = 56,
}: {
  pose: PipPose;
  title: string;
  subtitle?: string;
  size?: number;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <PipMascot pose={pose} size={size} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Animated.Text
            style={{
              fontFamily: "Literata_700Bold",
              fontSize: 18,
              color: COLORS.textPrimary,
            }}
          >
            {title}
          </Animated.Text>
        </View>
        {subtitle ? (
          <Animated.Text
            style={{
              fontFamily: "PlusJakartaSans_400Regular",
              fontSize: 13,
              color: COLORS.textSecondary,
              marginTop: 2,
            }}
          >
            {subtitle}
          </Animated.Text>
        ) : null}
      </View>
    </View>
  );
}
