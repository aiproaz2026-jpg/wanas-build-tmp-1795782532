import React, { useEffect, useRef } from "react";
import { Animated, Easing, View } from "react-native";
import { colors } from "@/constants/wanas";

/** حلقة كلام متحركة حوالين الصورة: بتنبض لما الشخص بيتكلم. */
export function SpeakingRing({ active, size, children }: { active: boolean; size: number; children: React.ReactNode }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) { pulse.stopAnimation(); pulse.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 520, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 520, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [active, pulse]);
  const outer = size + 14;
  return (
    <View style={{ width: outer, height: outer, alignItems: "center", justifyContent: "center" }}>
      <Animated.View pointerEvents="none" style={{ position: "absolute", width: outer, height: outer, borderRadius: outer / 2, borderWidth: 3, borderColor: colors.goldText, opacity: active ? pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) : 0, transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }) }] }} />
      <View style={{ borderWidth: 2, borderColor: active ? colors.goldText : "transparent", borderRadius: (size + 8) / 2, padding: 3 }}>{children}</View>
    </View>
  );
}
