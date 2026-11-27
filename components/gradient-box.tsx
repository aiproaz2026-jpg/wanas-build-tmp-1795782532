import React, { useId } from "react";
import { StyleSheet } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

/** خلفية متدرّجة بالـ SVG (من غير مكتبات جديدة). حطها أول ابن جوه View بـ overflow hidden وborderRadius. */
export function GradientFill({ colors, angle = 135 }: { colors: string[]; angle?: number }) {
  const id = "g" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const r = (angle * Math.PI) / 180;
  const x2 = 0.5 + Math.sin(r) / 2, y2 = 0.5 - Math.cos(r) / 2;
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none" pointerEvents="none">
      <Defs>
        <LinearGradient id={id} x1={1 - x2} y1={1 - y2} x2={x2} y2={y2}>
          {colors.map((c, i) => <Stop key={i} offset={`${(i / Math.max(1, colors.length - 1)) * 100}%`} stopColor={c} />)}
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}
