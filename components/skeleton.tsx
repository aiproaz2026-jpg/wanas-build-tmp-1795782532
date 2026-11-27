import React, { useEffect, useRef } from "react";
import { Animated, View, type DimensionValue } from "react-native";
import { colors } from "@/constants/wanas";
import { useReducedMotion } from "@/lib/motion";

/** مكان محتوى بيتحمّل: نبض هادي (ثابت مع «تقليل الحركة»). */
export function Skeleton({ w = "100%", h = 12, r = 8 }: { w?: DimensionValue; h?: number; r?: number }) {
  const a = useRef(new Animated.Value(0.5)).current;
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) return;
    const l = Animated.loop(Animated.sequence([Animated.timing(a, { toValue: 1, duration: 800, useNativeDriver: true }), Animated.timing(a, { toValue: 0.5, duration: 800, useNativeDriver: true })]));
    l.start();
    return () => l.stop();
  }, [a, reduce]);
  return <Animated.View style={{ width: w, height: h, borderRadius: r, backgroundColor: colors.surface2, opacity: a }} />;
}

export function PostSkeleton() {
  return (
    <View style={{ marginHorizontal: 12, padding: 14, borderRadius: 30, backgroundColor: colors.surface, gap: 12 }}>
      <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 10 }}>
        <Skeleton w={42} h={42} r={21} />
        <View style={{ flex: 1, gap: 7 }}>
          <Skeleton w="40%" h={11} />
          <Skeleton w="25%" h={9} />
        </View>
      </View>
      <Skeleton h={250} r={22} />
      <Skeleton w="92%" h={11} />
      <Skeleton w="70%" h={11} />
    </View>
  );
}
