import React, { memo, useEffect, useRef } from "react";
import { Animated, Easing } from "react-native";
import { SvgXml } from "react-native-svg";
import { REACTION_ART } from "@/lib/reaction-art";
import { useReducedMotion } from "@/lib/motion";

/**
 * أيقونة تفاعل مرسومة (مش إيموجي). المفتاح = اسم التفاعل المخزّن زي ما هو.
 * pop: ظهور بنبضة. idle: حركة هادية خفيفة (طفو/نبض) بتوقف مع «تقليل الحركة».
 */
export const ReactionIcon = memo(function ReactionIcon({ type, size = 24, pop = false, idle = false }: { type: string; size?: number; pop?: boolean; idle?: boolean }) {
  const reduce = useReducedMotion();
  const enter = useRef(new Animated.Value(pop && !reduce ? 0 : 1)).current;
  const loop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (pop && !reduce) Animated.spring(enter, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }).start();
  }, [pop, reduce, enter]);
  useEffect(() => {
    if (!idle || reduce) return;
    const a = Animated.loop(
      Animated.sequence([
        Animated.timing(loop, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(loop, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    a.start();
    return () => a.stop();
  }, [idle, reduce, loop]);
  const xml = REACTION_ART[type];
  if (!xml) return null;
  return (
    <Animated.View
      style={{
        width: size,
        height: size,
        transform: [
          { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
          { scale: loop.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }) },
          { translateY: loop.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.04] }) },
        ],
      }}
    >
      <SvgXml xml={xml} width={size} height={size} />
    </Animated.View>
  );
});
