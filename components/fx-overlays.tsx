import React, { useEffect, useMemo, useRef } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { effectFx, type FxKind } from "@/lib/story-effects";

/**
 * طبقات الجسيمات المولّدة بالكود (ثلج، مطر، نجوم، لمعان، قلوب، بوكيه، غبار، تسرّب ضوء، فلير).
 * Animated من React Native بالـnative driver، بدون ملفات خارجية ولا تراخيص.
 */
const rnd = (seed: number) => { const x = Math.sin(seed * 9301 + 49297) * 233280; return x - Math.floor(x); };

function Falling({ n, glyph, size, color, speed, drift, seed }: { n: number; glyph?: string; size: [number, number]; color: string; speed: number; drift: number; seed: number }) {
  const items = useMemo(() => Array.from({ length: n }, (_, i) => ({ x: rnd(seed + i) * 100, s: size[0] + rnd(seed + i * 3) * (size[1] - size[0]), d: rnd(seed + i * 7) * speed, dur: speed * (0.7 + rnd(seed + i * 5) * 0.8), dr: (rnd(seed + i * 11) - 0.5) * drift })), [n, size, speed, drift, seed]);
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>{items.map((it, i) => <Fall key={i} {...it} glyph={glyph} color={color} />)}</View>;
}
function Fall({ x, s, d, dur, dr, glyph, color }: { x: number; s: number; d: number; dur: number; dr: number; glyph?: string; color: string }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: dur, delay: d, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [v, dur, d]);
  return (
    <Animated.View style={{ position: "absolute", left: `${x}%`, top: -30, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, 900] }) }, { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, dr] }) }], opacity: v.interpolate({ inputRange: [0, 0.08, 0.9, 1], outputRange: [0, 1, 1, 0] }) }}>
      {glyph ? <Text style={{ fontSize: s, color }}>{glyph}</Text> : <View style={{ width: s, height: s, borderRadius: s / 2, backgroundColor: color }} />}
    </Animated.View>
  );
}
function Rain({ seed }: { seed: number }) {
  const items = useMemo(() => Array.from({ length: 46 }, (_, i) => ({ x: rnd(seed + i) * 100, d: rnd(seed + i * 7) * 900, dur: 650 + rnd(seed + i * 5) * 500 })), [seed]);
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>{items.map((it, i) => <Streak key={i} {...it} />)}</View>;
}
function Streak({ x, d, dur }: { x: number; d: number; dur: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { const l = Animated.loop(Animated.timing(v, { toValue: 1, duration: dur, delay: d, easing: Easing.linear, useNativeDriver: true })); l.start(); return () => l.stop(); }, [v, dur, d]);
  return <Animated.View style={{ position: "absolute", left: `${x}%`, top: -40, width: 1.5, height: 26, backgroundColor: "#DCEBFF99", transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, 950] }) }, { rotate: "12deg" }], opacity: v.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 1, 0.9] }) }} />;
}
function Twinkle({ n, glyph, color, seed, size }: { n: number; glyph: string; color: string; seed: number; size: [number, number] }) {
  const items = useMemo(() => Array.from({ length: n }, (_, i) => ({ x: rnd(seed + i) * 94, y: rnd(seed + i * 3) * 88, s: size[0] + rnd(seed + i * 9) * (size[1] - size[0]), d: rnd(seed + i * 5) * 2000, dur: 900 + rnd(seed + i * 13) * 1400 })), [n, seed, size]);
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>{items.map((it, i) => <Tw key={i} {...it} glyph={glyph} color={color} />)}</View>;
}
function Tw({ x, y, s, d, dur, glyph, color }: { x: number; y: number; s: number; d: number; dur: number; glyph: string; color: string }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { const l = Animated.loop(Animated.sequence([Animated.timing(v, { toValue: 1, duration: dur, delay: d, useNativeDriver: true }), Animated.timing(v, { toValue: 0, duration: dur, useNativeDriver: true })])); l.start(); return () => l.stop(); }, [v, dur, d]);
  return <Animated.Text style={{ position: "absolute", left: `${x}%`, top: `${y}%`, fontSize: s, color, opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.15] }) }] }}>{glyph}</Animated.Text>;
}
function Bokeh({ seed, warm }: { seed: number; warm: boolean }) {
  const cols = warm ? ["#FFD27A", "#FFB347", "#FFE9B8"] : ["#FFFFFF", "#CFE8FF", "#FFD6F0"];
  const items = useMemo(() => Array.from({ length: 14 }, (_, i) => ({ x: rnd(seed + i) * 100, y: rnd(seed + i * 3) * 100, s: 18 + rnd(seed + i * 7) * 46, c: cols[i % cols.length], d: rnd(seed + i * 5) * 2500, dur: 2200 + rnd(seed + i * 9) * 2600 })), [seed, warm]); // eslint-disable-line react-hooks/exhaustive-deps
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>{items.map((it, i) => <Blob key={i} {...it} />)}</View>;
}
function Blob({ x, y, s, c, d, dur }: { x: number; y: number; s: number; c: string; d: number; dur: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { const l = Animated.loop(Animated.sequence([Animated.timing(v, { toValue: 1, duration: dur, delay: d, useNativeDriver: true }), Animated.timing(v, { toValue: 0, duration: dur, useNativeDriver: true })])); l.start(); return () => l.stop(); }, [v, dur, d]);
  return <Animated.View style={{ position: "absolute", left: `${x}%`, top: `${y}%`, width: s, height: s, borderRadius: s / 2, backgroundColor: c, opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.04, 0.32] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.2] }) }] }} />;
}
function Leak({ warm }: { warm: boolean }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { const l = Animated.loop(Animated.sequence([Animated.timing(v, { toValue: 1, duration: 4200, useNativeDriver: true }), Animated.timing(v, { toValue: 0, duration: 4200, useNativeDriver: true })])); l.start(); return () => l.stop(); }, [v]);
  const c = warm ? "#FF8A3D" : "#5AA9FF";
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.55] }) }]}>
      <View style={{ position: "absolute", top: -60, right: -60, width: 260, height: 260, borderRadius: 130, backgroundColor: `${c}55` }} />
      <View style={{ position: "absolute", top: -20, right: -20, width: 150, height: 150, borderRadius: 75, backgroundColor: `${c}66` }} />
    </Animated.View>
  );
}
function Flare() {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { const l = Animated.loop(Animated.sequence([Animated.timing(v, { toValue: 1, duration: 3000, useNativeDriver: true }), Animated.timing(v, { toValue: 0, duration: 3000, useNativeDriver: true })])); l.start(); return () => l.stop(); }, [v]);
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.9] }) }]}>
      <View style={{ position: "absolute", top: 40, left: -10, width: "120%", height: 3, backgroundColor: "#FFE9B855", transform: [{ rotate: "-8deg" }] }} />
      <View style={{ position: "absolute", top: 34, left: 24, width: 16, height: 16, borderRadius: 8, backgroundColor: "#FFF3D6AA" }} />
    </Animated.View>
  );
}

/** الجسيمات المناسبة لتأثير معيّن (مفتاحه من story-effects). */
export function FxOverlays({ filter, extra }: { filter?: string | null; extra?: FxKind[] }) {
  const fx = [...effectFx(filter), ...(extra ?? [])];
  if (!fx.length) return null;
  const has = (k: FxKind) => fx.includes(k);
  const warm = ["goldenhour", "film90", "faded70", "desert", "cairo", "citylights", "cozy", "ramadan", "dusk", "faded70"].includes(filter ?? "");
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {has("leak") && <Leak warm={warm || (filter ?? "") !== "nile"} />}
      {has("flare") && <Flare />}
      {has("bokeh") && <Bokeh seed={3} warm={warm} />}
      {has("snow") && <Falling n={fx.filter((k) => k === "snow").length > 1 ? 54 : 32} size={[3, 8]} color="#FFFFFFDD" speed={7000} drift={50} seed={5} />}
      {has("rain") && <Rain seed={9} />}
      {has("dust") && <Falling n={16} size={[1.5, 3.5]} color="#FFF3D6AA" speed={9000} drift={30} seed={11} />}
      {has("stars") && <Twinkle n={18} glyph="✦" color="#FFFFFFEE" seed={21} size={[8, 16]} />}
      {has("sparkle") && <Twinkle n={14} glyph="✧" color="#FFE9B8" seed={31} size={[10, 20]} />}
      {has("hearts") && <Falling n={10} glyph="♥" size={[12, 22]} color="#FF5C8AE6" speed={7500} drift={40} seed={41} />}
    </View>
  );
}
