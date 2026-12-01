import React, { useEffect, useRef } from "react";
import { Animated, StyleSheet, View, type DimensionValue, type ViewStyle } from "react-native";
import { colors } from "@/constants/wanas";

/** pulsing grey placeholder */
export function SkeletonBox({ width = "100%", height = 14, radius = 8, style }: { width?: DimensionValue; height?: number; radius?: number; style?: ViewStyle }) {
  const o = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(o, { toValue: 0.9, duration: 700, useNativeDriver: true }),
      Animated.timing(o, { toValue: 0.45, duration: 700, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [o]);
  return <Animated.View style={[{ width, height, borderRadius: radius, backgroundColor: colors.surface3 ?? colors.border, opacity: o }, style]} />;
}

/** one post placeholder */
export function PostSkeleton() {
  return (
    <View style={s.card}>
      <View style={s.head}>
        <SkeletonBox width={40} height={40} radius={20} />
        <View style={{ flex: 1, gap: 7 }}>
          <SkeletonBox width="45%" height={12} />
          <SkeletonBox width="28%" height={10} />
        </View>
      </View>
      <SkeletonBox height={12} style={{ marginTop: 12 }} />
      <SkeletonBox width="80%" height={12} style={{ marginTop: 8 }} />
      <SkeletonBox height={190} radius={14} style={{ marginTop: 12 }} />
    </View>
  );
}

export function FeedSkeleton({ count = 3 }: { count?: number }) {
  return <View style={{ gap: 12, padding: 14 }}>{Array.from({ length: count }, (_, i) => <PostSkeleton key={i} />)}</View>;
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 18, padding: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
});
