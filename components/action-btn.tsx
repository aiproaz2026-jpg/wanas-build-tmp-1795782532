import React, { useRef } from "react";
import { Animated, Text, View, type GestureResponderEvent } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { HEART_RED, shadow } from "@/lib/design";

/**
 * زر فعل مصغّر: أيقونة (أو أي View) + عدّاد اختياري. نشط = توهّج ناعم بلون الفعل، وضغط = تصغير زنبركي.
 * variant "plain" للكارت، "glass" للأزرار فوق الميديا (دائرة شفافة).
 */
export function ActionBtn({ children, count, active = false, tint = HEART_RED, variant = "plain", onPress, onLongPress, label, size = 44 }: {
  children: React.ReactNode; count?: number | string | null; active?: boolean; tint?: string; variant?: "plain" | "glass"; size?: number;
  onPress?: (e: GestureResponderEvent) => void; onLongPress?: (e: GestureResponderEvent) => void; label: string;
}) {
  const s = useRef(new Animated.Value(1)).current;
  const to = (v: number) => Animated.spring(s, { toValue: v, useNativeDriver: true, friction: 5, tension: 220 }).start();
  const glass = variant === "glass";
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} onPressIn={() => to(0.88)} onPressOut={() => to(1)} accessibilityRole="button" accessibilityLabel={label} hitSlop={6}>
      <Animated.View style={{ transform: [{ scale: s }], alignItems: "center", flexDirection: glass ? "column" : "row-reverse", gap: glass ? 4 : 6 }}>
        <View
          style={[
            { minWidth: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center" },
            glass && { backgroundColor: active ? tint + "38" : "rgba(20,20,26,0.4)", borderWidth: 1, borderColor: active ? tint + "88" : "rgba(255,255,255,0.16)" },
            active && shadow.glow(tint),
          ]}
        >
          {children}
        </View>
        {count != null && count !== "" && (
          <Text style={{ color: glass ? "#fff" : active ? tint : colors.muted, fontFamily: "Cairo_700Bold", fontSize: 12 }}>{count}</Text>
        )}
      </Animated.View>
    </Pressable>
  );
}
