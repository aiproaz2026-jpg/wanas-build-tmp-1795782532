/**
 * components/reaction-burst-reanimated.tsx — the "reaction burst" effect, Reanimated version
 *
 * انفجار مرسوم لكل تفاعل: كل واحد من التسعة له شكل وحركة خاصة بيه (قلوب بتطلع، نجوم
 * بتتناثر، ورد بيقع، فقاقيع بترتد...). كله أشكال مرسومة بـ SVG — مفيش إيموجي ولا صور.
 *
 * Why this file exists next to components/reaction-burst.tsx
 * ---------------------------------------------------------
 * The repo already had a burst built on the classic RN `Animated` API. This one is the
 * Reanimated version: every particle runs entirely on the UI thread (native driver), with
 * spring-free, hand-shaped curves per reaction. The props are identical, so it is a
 * drop-in swap: point the import in ReactionPicker at this file (or re-export it).
 * Nothing else needs to change.
 *
 * How to call it
 * --------------
 *   import { ReactionBurst } from "@/components/reaction-burst-reanimated";
 *
 *   {burst && (
 *     <ReactionBurst
 *       type={burst.type}        // ReactionType from constants/wanas
 *       x={burst.x}              // page coordinates of the touch point (px)
 *       y={burst.y}
 *       onDone={() => setBurst(null)}   // optional: fires when the last particle is gone
 *     />
 *   )}
 *
 *   Put it in a full-screen, `pointerEvents="none"` overlay above the reaction bar; it draws
 *   itself absolutely at (x, y) and never blocks touches.
 *
 * Notes
 * -----
 * * The caller plays the sound (lib/sfx `playReactionSfx(type)`); this component is visual only.
 * * Reduced motion: when the OS "reduce motion" switch is on, the burst becomes one soft dot
 *   that fades out in ~220 ms instead of flying shapes.
 * * Particle count is 3–10 per burst and the whole effect is under a second.
 */

import React, { memo, useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Ellipse, Path, Rect } from "react-native-svg";
import type { ReactionType } from "@/constants/wanas";
import { useReducedMotion } from "@/lib/motion";
import { physLeft } from "@/lib/phys";

type ShapeKind = "heart" | "star" | "petal" | "drop" | "dot" | "ray" | "ring" | "spark";
type MotionKind = "burst" | "rise" | "fall" | "bounce" | "ripple" | "swirl" | "drift";

type BurstConfig = {
  shape: ShapeKind;
  motion: MotionKind;
  colors: readonly string[];
  count: number;
  /** how far a particle travels, in px */
  distance: number;
  /** shape size in px */
  size: number;
  /** animation length in ms */
  duration: number;
  /** gap between particles, in ms */
  stagger: number;
};

/**
 * One recipe per reaction. Keep the moods distinct: a heart floats, a sparkle scatters,
 * petals fall, a laugh bounces, a tear drops slowly, a ring ripples.
 */
const BURSTS: Record<ReactionType, BurstConfig> = {
  "أحببته": { shape: "heart", motion: "rise", colors: ["#FF4D6D", "#FF758F", "#E5254B"], count: 7, distance: 100, size: 15, duration: 780, stagger: 55 },
  "مبهر": { shape: "star", motion: "burst", colors: ["#FFD66B", "#B98CFF", "#FFF3C4"], count: 10, distance: 84, size: 14, duration: 640, stagger: 18 },
  "ورود": { shape: "petal", motion: "fall", colors: ["#F2709C", "#FF9D6C", "#B58CF0"], count: 9, distance: 96, size: 12, duration: 920, stagger: 45 },
  "أبكاني": { shape: "drop", motion: "fall", colors: ["#6FA8FF", "#3B63E0", "#9CC3FF"], count: 7, distance: 104, size: 11, duration: 1000, stagger: 60 },
  "سخسخني": { shape: "dot", motion: "bounce", colors: ["#FFB02E", "#FFD84D", "#FF8A3D"], count: 8, distance: 80, size: 10, duration: 780, stagger: 30 },
  "أدعمه": { shape: "ray", motion: "burst", colors: ["#2FB36D", "#7FE0A8", "#1F8A52"], count: 10, distance: 66, size: 6, duration: 560, stagger: 14 },
  "أثر فيّ": { shape: "ring", motion: "ripple", colors: ["#5FD0D0", "#8FE5E5", "#3BB0B0"], count: 3, distance: 0, size: 20, duration: 760, stagger: 160 },
  "ونسّتني": { shape: "spark", motion: "swirl", colors: ["#F2C85B", "#E9A93D", "#FFE08A"], count: 7, distance: 88, size: 9, duration: 880, stagger: 45 },
  "لا أوافقك الرأي": { shape: "dot", motion: "drift", colors: ["#9A9AAE", "#C4C4D0", "#74748A"], count: 6, distance: 62, size: 9, duration: 620, stagger: 32 },
};

/** Drawn shape in a 24×24 box. No glyphs, no images — just paths. */
const Shape = memo(function Shape({ kind, size, color }: { kind: ShapeKind; size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none">
      {kind === "heart" ? (
        <Path
          d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
          fill={color}
        />
      ) : kind === "star" ? (
        <Path d="M12 1.6l2.35 8.05L22.4 12l-8.05 2.35L12 22.4l-2.35-8.05L1.6 12l8.05-2.35z" fill={color} />
      ) : kind === "petal" ? (
        <Ellipse cx="12" cy="12" rx="5.4" ry="10.6" fill={color} />
      ) : kind === "drop" ? (
        <Path d="M12 1.8c3.6 5.2 6.2 8.6 6.2 11.8A6.2 6.2 0 0 1 5.8 13.6C5.8 10.4 8.4 7 12 1.8z" fill={color} />
      ) : kind === "dot" ? (
        <Circle cx="12" cy="12" r="9.4" fill={color} />
      ) : kind === "ray" ? (
        <Rect x="10.4" y="1.2" width="3.2" height="21.6" rx="1.6" fill={color} />
      ) : kind === "ring" ? (
        <Circle cx="12" cy="12" r="9.6" fill="none" stroke={color} strokeWidth="2.6" />
      ) : (
        <Path d="M12 2.2l9.8 9.8-9.8 9.8L2.2 12z" fill={color} />
      )}
    </Svg>
  );
});

/**
 * One flying shape. Everything below runs in a worklet on the UI thread: no JS frame work,
 * so the burst stays smooth even while the feed is scrolling behind the modal.
 */
const Particle = memo(function Particle({
  config,
  index,
  angle,
  delay,
}: {
  config: BurstConfig;
  index: number;
  angle: number;
  delay: number;
}) {
  const { motion, distance, size, duration } = config;
  const t = useSharedValue(0);
  // each particle gets its own lane so a burst never collapses into one blob
  const laneMul = motion === "bounce" ? 3.2 : motion === "drift" ? 2.0 : 1.75;
  const lane = (index - (config.count - 1) / 2) * size * laneMul;
  const spin = (index % 2 ? 1 : -1) * (90 + (index % 3) * 70);
  // where a falling particle is launched from, fanned across the top half
  const launch = Math.PI * (0.14 + 0.72 * (index / Math.max(1, config.count - 1)));

  useEffect(() => {
    t.value = 0;
    t.value = withDelay(delay, withTiming(1, { duration, easing: Easing.linear }));
  }, [delay, duration, t]);

  const style = useAnimatedStyle(() => {
    const p = t.value;
    // easing helpers (kept inline: worklets cannot call out to JS helpers)
    const easeOutCubic = 1 - (1 - p) * (1 - p) * (1 - p);
    const easeOutQuad = 1 - (1 - p) * (1 - p);
    let tx = 0;
    let ty = 0;
    let scale = 1;
    let scaleX = 1;
    let scaleY = 1;
    let rotate = 0;
    let opacity = 1;

    if (motion === "burst") {
      tx = Math.cos(angle) * distance * easeOutCubic;
      ty = Math.sin(angle) * distance * easeOutCubic;
      scale = 0.35 + 0.78 * easeOutCubic;
      rotate = (angle * 180) / Math.PI + 90 + spin * easeOutCubic;
      opacity = interpolate(p, [0, 0.08, 0.72, 1], [0, 1, 0.85, 0]);
    } else if (motion === "rise") {
      // hearts float up in a loose column, each on its own lane, swaying as they go
      ty = -distance * easeOutQuad - (index % 3) * 12;
      tx = lane * 0.7 + Math.sin(p * Math.PI * 1.15 + index * 0.8) * (6 + (index % 4) * 2.5);
      scale = (0.55 + 0.5 * easeOutCubic) * (1 - 0.18 * p);
      rotate = (index % 2 ? 1 : -1) * 16 * p;
      opacity = interpolate(p, [0, 0.12, 0.78, 1], [0, 1, 0.9, 0]);
    } else if (motion === "fall") {
      // launched up and out like confetti, then gravity takes over
      tx = Math.cos(launch) * distance * 0.52 * easeOutCubic + lane * 0.22 * p;
      ty = -Math.sin(launch) * distance * 0.5 * easeOutCubic + distance * 0.95 * p * p;
      scale = 0.55 + 0.45 * easeOutQuad;
      rotate = spin * 1.6 * p;
      opacity = interpolate(p, [0, 0.1, 0.82, 1], [0, 1, 0.9, 0]);
    } else if (motion === "bounce") {
      const hop = Math.abs(Math.sin(p * Math.PI * 2));
      const height = Math.max(24, distance * 0.5) * (0.65 + 0.35 * ((index % 3) / 2));
      ty = -height * hop * (1 - 0.3 * p);
      tx = lane * 0.9 * p;
      // squash on the way down, stretch on the way up
      scaleY = 0.84 + 0.34 * hop;
      scaleX = 1.06 - 0.16 * hop;
      opacity = interpolate(p, [0, 0.06, 0.84, 1], [0, 1, 1, 0]);
    } else if (motion === "ripple") {
      scale = 0.3 + 1.35 * easeOutQuad;
      opacity = (1 - p) * (index === 0 ? 0.85 : index === 1 ? 0.36 : 0.24);
    } else if (motion === "swirl") {
      const spinAngle = angle + p * 2.3;
      const r = distance * (0.3 + 0.7 * easeOutQuad);
      tx = Math.cos(spinAngle) * r;
      ty = Math.sin(spinAngle) * r * 0.72 - 12 * p;
      scale = 0.45 + 0.65 * easeOutQuad;
      rotate = spin * 2 * p;
      opacity = interpolate(p, [0, 0.12, 0.78, 1], [0, 1, 0.85, 0]);
    } else {
      // drift: a quiet sideways "no" — dots step apart and settle as they fade
      tx = lane * 0.9 + (index % 2 ? 1 : -1) * 10 * easeOutCubic;
      ty = (index % 3 - 1) * 7 + 8 * p - 5 * Math.sin(Math.PI * p);
      scale = 0.95 - 0.3 * p;
      opacity = interpolate(p, [0, 0.1, 0.72, 1], [0, 1, 0.8, 0]);
    }

    return {
      opacity,
      transform: [{ translateX: tx }, { translateY: ty }, { rotate: `${rotate}deg` }, { scale }, { scaleX }, { scaleY }],
    };
  });

  return (
    <Animated.View
      style={[
        { position: "absolute", width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2 },
        style,
      ]}
    >
      <Shape kind={config.shape} size={size} color={config.colors[index % config.colors.length]} />
    </Animated.View>
  );
});

/** Soft flash at the touch point, so the burst feels attached to the finger. */
const Halo = memo(function Halo({ color }: { color: string }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.quad) });
  }, [t]);
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [0, 0.25, 1], [0.35, 0.22, 0]),
    transform: [{ scale: interpolate(t.value, [0, 1], [0.5, 2.1]) }],
  }));
  return (
    <Animated.View
      style={[{ position: "absolute", width: 22, height: 22, marginLeft: -11, marginTop: -11 }, style]}
    >
      <Svg width={22} height={22} viewBox="0 0 24 24" pointerEvents="none">
        <Circle cx="12" cy="12" r="11" fill={color} opacity={0.5} />
      </Svg>
    </Animated.View>
  );
});

/** Reduced-motion version: one dot, one fade, no travel. */
function CalmBurst({ color, size }: { color: string; size: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(1, { duration: 240, easing: Easing.out(Easing.quad) });
  }, [t]);
  const style = useAnimatedStyle(() => ({ opacity: interpolate(t.value, [0, 0.35, 1], [0, 0.85, 0]) }));
  return (
    <Animated.View
      style={[{ position: "absolute", width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2 }, style]}
    >
      <Shape kind="dot" size={size} color={color} />
    </Animated.View>
  );
}

export function ReactionBurst({
  type,
  x,
  y,
  onDone,
}: {
  type: ReactionType;
  x: number;
  y: number;
  onDone?: () => void;
}) {
  const config = BURSTS[type];
  const reduce = useReducedMotion();
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  const total = reduce
    ? 260
    : Math.max(...Array.from({ length: config.count }, (_, i) => i * config.stagger + config.duration)) + 60;

  useEffect(() => {
    const timer = setTimeout(() => doneRef.current?.(), total);
    return () => clearTimeout(timer);
  }, [total]);

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.anchor, { ...physLeft(x), top: y }]}
    >
      {reduce ? (
        <CalmBurst color={config.colors[0]} size={config.size * 1.4} />
      ) : (
        <>
          <Halo color={config.colors[0]} />
          {Array.from({ length: config.count }).map((_, i) => (
            <Particle
              key={`${type}-${i}`}
              config={config}
              index={i}
              // even fan with a little organic jitter
              angle={(i / config.count) * Math.PI * 2 + (i % 3) * 0.21}
              delay={i * config.stagger}
            />
          ))}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: { position: "absolute", width: 0, height: 0 },
});
