import React from "react";
import { View } from "react-native";
import Svg, { Circle, Polygon, Rect } from "react-native-svg";
import { Ionicons } from "@expo/vector-icons";

type IconName = keyof typeof Ionicons.glyphMap;
type Shape = { color: string; sides: number; rot?: number; icon: IconName };

/** أختام التنبيهات (القسمين 26 و27): لكل نوع شكل ولون وأيقونة ثابتة، بتتحط على صورة صاحب الحدث (أسفل اليمين). */
const SHAPES: Record<string, Shape> = {
  reaction: { color: "#ED5565", sides: 0, icon: "heart" },
  comment: { color: "#6FD593", sides: -1, icon: "chatbubble" },
  voice_comment: { color: "#9B6DE8", sides: -1, icon: "mic" },
  reply: { color: "#4FC3C7", sides: -1, icon: "return-down-back" },
  mention: { color: "#F0A152", sides: 0, icon: "at" },
  friend_request: { color: "#5B8DEF", sides: 0, icon: "person" },
  friend_accept: { color: "#5B8DEF", sides: 0, icon: "checkmark" },
  follow: { color: "#5B8DEF", sides: 0, icon: "person-add" },
  message: { color: "#F0C95A", sides: 6, icon: "mail" },
  council: { color: "#9B6DE8", sides: 0, icon: "headset" },
  live: { color: "#ED5565", sides: -1, icon: "radio" },
  share: { color: "#F07BA8", sides: 6, icon: "arrow-redo" },
  story: { color: "#F07BA8", sides: 0, icon: "eye" },
  clip_ready: { color: "#ED5565", sides: -1, icon: "play" },
  founding_verify: { color: "#F0C95A", sides: 12, icon: "checkmark" },
  thank: { color: "#F07BA8", sides: 8, icon: "gift" },
  system: { color: "#F0C95A", sides: 0, icon: "arrow-down" },
};

function poly(n: number, r: number, c: number, rot = 0) {
  return Array.from({ length: n }, (_, i) => {
    const a = ((Math.PI * 2) / n) * i - Math.PI / 2 + rot;
    return `${(c + r * Math.cos(a)).toFixed(2)},${(c + r * Math.sin(a)).toFixed(2)}`;
  }).join(" ");
}

export function NotifStamp({ kind, size = 22 }: { kind: string; size?: number }) {
  const s = SHAPES[kind] ?? SHAPES.system;
  const c = size / 2;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={{ position: "absolute" }}>
        {s.sides === 0 ? <Circle cx={c} cy={c} r={c - 0.5} fill={s.color} /> : s.sides === -1 ? <Rect x={0.5} y={0.5} width={size - 1} height={size - 1} rx={size * 0.3} fill={s.color} /> : <Polygon points={poly(s.sides, c - 0.5, c, s.rot)} fill={s.color} />}
      </Svg>
      <Ionicons name={s.icon} size={size * 0.55} color="#fff" />
    </View>
  );
}
