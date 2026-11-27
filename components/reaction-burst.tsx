import React, { useEffect, useRef } from "react";
import { Animated, Easing, View } from "react-native";
import type { ReactionType } from "@/constants/wanas";

/**
 * انفجار مرسوم لكل تفاعل (أشكال بالـ View، من غير إيموجي): كل تفاعل له شكل وحركة مختلفة.
 * بيتشغّل مرة عند الاختيار فوق مكان الأيقونة.
 */
type Kind = "heart" | "star" | "petal" | "drop" | "dot" | "ray" | "ring" | "steam";
type Mode = "rise" | "radial" | "fall" | "hop" | "ripple";
type Cfg = { kind: Kind; mode: Mode; colors: string[]; n: number; dist: number; size: number };

const CFG: Record<ReactionType, Cfg> = {
  "أحببته": { kind: "heart", mode: "rise", colors: ["#FF4D6D", "#FF758F", "#E5254B"], n: 7, dist: 120, size: 14 },
  "مبهر": { kind: "star", mode: "radial", colors: ["#FFD66B", "#B98CFF", "#FFF3C4"], n: 9, dist: 86, size: 13 },
  "ورود": { kind: "petal", mode: "fall", colors: ["#F2709C", "#FF9D6C", "#B58CF0"], n: 9, dist: 100, size: 12 },
  "أبكاني": { kind: "drop", mode: "fall", colors: ["#6FA8FF", "#3B63E0", "#9CC3FF"], n: 7, dist: 110, size: 12 },
  "سخسخني": { kind: "dot", mode: "hop", colors: ["#FFB02E", "#FFD84D", "#FF8A3D"], n: 8, dist: 90, size: 9 },
  "أدعمه": { kind: "ray", mode: "radial", colors: ["#2FB36D", "#7FE0A8"], n: 8, dist: 70, size: 5 },
  "أثر فيّ": { kind: "ring", mode: "ripple", colors: ["#5FD0D0", "#8FE5E5", "#3BB0B0"], n: 3, dist: 70, size: 34 },
  "ونسّتني": { kind: "steam", mode: "rise", colors: ["#F2C85B", "#E9A93D", "#FFE08A"], n: 4, dist: 100, size: 8 },
  "لا أوافقك الرأي": { kind: "dot", mode: "fall", colors: ["#9A9AAE", "#C4C4D0", "#74748A"], n: 6, dist: 70, size: 9 },
};

function Shape({ kind, size, color }: { kind: Kind; size: number; color: string }) {
  switch (kind) {
    case "heart":
      return (
        <View style={{ width: size * 1.6, height: size * 1.6, alignItems: "center", justifyContent: "center" }}>
          <View style={{ position: "absolute", width: size, height: size, backgroundColor: color, transform: [{ rotate: "45deg" }] }} />
          <View style={{ position: "absolute", width: size, height: size, borderRadius: size / 2, backgroundColor: color, left: 0, top: size * 0.1 }} />
          <View style={{ position: "absolute", width: size, height: size, borderRadius: size / 2, backgroundColor: color, right: 0, top: size * 0.1 }} />
        </View>
      );
    case "star":
      return (
        <View style={{ width: size * 1.6, height: size * 1.6, alignItems: "center", justifyContent: "center" }}>
          <View style={{ position: "absolute", width: size * 1.5, height: size * 0.45, borderRadius: size, backgroundColor: color }} />
          <View style={{ position: "absolute", width: size * 0.45, height: size * 1.5, borderRadius: size, backgroundColor: color }} />
          <View style={{ position: "absolute", width: size * 0.9, height: size * 0.3, borderRadius: size, backgroundColor: color, transform: [{ rotate: "45deg" }] }} />
          <View style={{ position: "absolute", width: size * 0.9, height: size * 0.3, borderRadius: size, backgroundColor: color, transform: [{ rotate: "-45deg" }] }} />
        </View>
      );
    case "petal":
      return <View style={{ width: size * 0.8, height: size * 1.5, borderRadius: size, backgroundColor: color }} />;
    case "drop":
      return <View style={{ width: size, height: size, backgroundColor: color, borderTopLeftRadius: 0, borderTopRightRadius: size, borderBottomLeftRadius: size, borderBottomRightRadius: size, transform: [{ rotate: "-45deg" }] }} />;
    case "ray":
      return <View style={{ width: size, height: size * 4, borderRadius: size, backgroundColor: color }} />;
    case "ring":
      return <View style={{ width: size * 2, height: size * 2, borderRadius: size, borderWidth: 3, borderColor: color }} />;
    case "steam":
      return <View style={{ width: size * 0.5, height: size * 3.4, borderRadius: size, backgroundColor: color, transform: [{ skewX: "-12deg" }] }} />;
    default:
      return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
  }
}

export function ReactionBurst({ type, x, y, onDone }: { type: ReactionType; x: number; y: number; onDone?: () => void }) {
  const cfg = CFG[type];
  const p = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(p, { toValue: 1, duration: 780, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => onDone?.());
  }, [p, onDone]);
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: x, top: y, width: 0, height: 0 }}>
      {Array.from({ length: cfg.n }).map((_, i) => {
        const a = (i / cfg.n) * Math.PI * 2 + (i % 2) * 0.35;
        const col = cfg.colors[i % cfg.colors.length];
        const sway = (i % 2 ? 1 : -1) * (10 + (i % 3) * 6);
        let tx: Animated.AnimatedInterpolation<number>, ty: Animated.AnimatedInterpolation<number>;
        let rot = "0deg";
        if (cfg.mode === "radial") {
          tx = p.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(a) * cfg.dist] });
          ty = p.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(a) * cfg.dist] });
          rot = `${(a * 180) / Math.PI + 90}deg`;
        } else if (cfg.mode === "rise") {
          const dx = (i - cfg.n / 2) * 9;
          tx = p.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, sway, dx] });
          ty = p.interpolate({ inputRange: [0, 1], outputRange: [0, -cfg.dist - (i % 3) * 14] });
        } else if (cfg.mode === "fall") {
          const dx = (i - cfg.n / 2) * 16;
          tx = p.interpolate({ inputRange: [0, 1], outputRange: [0, dx] });
          ty = p.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, -30 - (i % 3) * 10, cfg.dist] });
          rot = `${i * 40}deg`;
        } else if (cfg.mode === "hop") {
          const dx = (i - cfg.n / 2) * 14;
          tx = p.interpolate({ inputRange: [0, 1], outputRange: [0, dx] });
          ty = p.interpolate({ inputRange: [0, 0.3, 0.55, 0.8, 1], outputRange: [0, -50, -8, -34, 0] });
        } else {
          tx = p.interpolate({ inputRange: [0, 1], outputRange: [0, 0] });
          ty = p.interpolate({ inputRange: [0, 1], outputRange: [0, 0] });
        }
        const scale = cfg.mode === "ripple"
          ? p.interpolate({ inputRange: [0, 1], outputRange: [0.2 + i * 0.1, 2.4 + i * 0.5] })
          : p.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.2, 1.15, 0.8] });
        const opacity = p.interpolate({ inputRange: [0, 0.15, 0.7, 1], outputRange: [0, 1, 0.9, 0] });
        return (
          <Animated.View key={i} style={{ position: "absolute", left: -cfg.size, top: -cfg.size, opacity, transform: [{ translateX: tx }, { translateY: ty }, { scale }, { rotate: rot }] }}>
            <Shape kind={cfg.kind} size={cfg.size} color={col} />
          </Animated.View>
        );
      })}
    </View>
  );
}
