import React, { useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, I18nManager, Modal, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { KeyboardAvoid } from "@/components/keyboard-avoid";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { captureRef } from "react-native-view-shot";
import { Ionicons } from "@expo/vector-icons";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { autoFontSize } from "@/components/text-cards";
import { HStrip } from "@/components/h-strip";
import type { PickedMedia } from "@/lib/media";

/** استوديو «قوالب كتابة»: خلفيات متدرّجة + أنماط + خطوط + محاذاة، ومعاينة حية، والنشر كصورة حقيقية (PNG). */
export type Gradient = { key: string; label: string; from: string; to: string; fg: string };
export const GRADIENTS: Gradient[] = [
  { key: "gold", label: "ذهبي", from: "#3A2C07", to: "#1A1405", fg: "#F2C85B" },
  { key: "night", label: "ليلي", from: "#1F1B4D", to: "#0B0B1A", fg: "#FFFFFF" },
  { key: "sunset", label: "غروب", from: "#7B2FF7", to: "#FF6B35", fg: "#FFFFFF" },
  { key: "ocean", label: "محيط", from: "#0093E9", to: "#00D4AA", fg: "#FFFFFF" },
  { key: "rose", label: "وردي", from: "#ED5565", to: "#FF8FB1", fg: "#FFFFFF" },
  { key: "paper", label: "ورقي", from: "#FFF9EC", to: "#F5EEDC", fg: "#3A2C07" },
  { key: "forest", label: "غابة", from: "#134E5E", to: "#71B280", fg: "#FFFFFF" },
  { key: "dusk", label: "شفق", from: "#2C3E50", to: "#FD746C", fg: "#FFFFFF" },
  { key: "mint", label: "نعناع", from: "#E0F7EF", to: "#B8F1D9", fg: "#0B3D2E" },
  { key: "coal", label: "فحم", from: "#232526", to: "#414345", fg: "#F2C85B" },
];
export const PATTERNS = [
  { key: "none", label: "سادة" },
  { key: "dots", label: "نقط" },
  { key: "stripes", label: "خطوط" },
  { key: "circles", label: "دوائر" },
  { key: "grid", label: "شبكة" },
  { key: "waves", label: "موجات" },
] as const;
export type PatternKey = (typeof PATTERNS)[number]["key"];
export const FONTS = [
  { key: "reg", label: "عادي", family: "Cairo_400Regular" },
  { key: "bold", label: "عريض", family: "Cairo_700Bold" },
  { key: "black", label: "أسود", family: "Cairo_900Black" },
  { key: "serif", label: "كلاسيك", family: "serif" },
  { key: "mono", label: "آلة كاتبة", family: "monospace" },
] as const;
type Align = "right" | "center" | "left";
const ALIGNS: { key: Align; icon: React.ComponentProps<typeof Ionicons>["name"] }[] = [
  { key: "right", icon: "reorder-three-outline" },
  { key: "center", icon: "menu-outline" },
  { key: "left", icon: "list-outline" },
];

function Pattern({ kind, fg }: { kind: PatternKey; fg: string }) {
  const items: React.ReactNode[] = [];
  const stroke = fg;
  if (kind === "dots") {
    for (let x = 6; x < 100; x += 12) for (let y = 6; y < 100; y += 12) items.push(<Circle key={`${x}-${y}`} cx={x} cy={y} r={1.6} fill={fg} opacity={0.22} />);
  } else if (kind === "stripes") {
    for (let i = -100; i < 100; i += 10) items.push(<Path key={i} d={`M${i} 100 L${i + 100} 0`} stroke={stroke} strokeWidth={2.2} opacity={0.12} />);
  } else if (kind === "circles") {
    [[10, 12, 22], [92, 20, 30], [78, 90, 26], [8, 88, 16]].forEach(([cx, cy, r], i) => items.push(<Circle key={i} cx={cx} cy={cy} r={r} fill="none" stroke={stroke} strokeWidth={1.6} opacity={0.2} />));
  } else if (kind === "grid") {
    for (let i = 10; i < 100; i += 10) {
      items.push(<Path key={`v${i}`} d={`M${i} 0 L${i} 100`} stroke={stroke} strokeWidth={0.5} opacity={0.18} />);
      items.push(<Path key={`h${i}`} d={`M0 ${i} L100 ${i}`} stroke={stroke} strokeWidth={0.5} opacity={0.18} />);
    }
  } else if (kind === "waves") {
    for (let y = 12; y < 100; y += 14) items.push(<Path key={y} d={`M0 ${y} Q12.5 ${y - 8} 25 ${y} T50 ${y} T75 ${y} T100 ${y}`} fill="none" stroke={stroke} strokeWidth={1.6} opacity={0.16} />);
  }
  return <>{items}</>;
}

export type TemplateSpec = { grad: string; pattern: PatternKey; font: string; align: Align; size: number; fg?: string };
export const DEFAULT_SPEC: TemplateSpec = { grad: "gold", pattern: "dots", font: "black", align: "center", size: 1 };

/** البطاقة نفسها (للمعاينة والالتقاط). */
export const TemplateCard = React.forwardRef<View, { text: string; spec: TemplateSpec; width?: number }>(function TemplateCard({ text, spec, width }, ref) {
  const g = GRADIENTS.find((x) => x.key === spec.grad) ?? GRADIENTS[0];
  const font = FONTS.find((f) => f.key === spec.font) ?? FONTS[1];
  const fg = spec.fg ?? g.fg;
  const size = Math.round(autoFontSize(text || "اكتب هنا…") * spec.size * ((width ?? 320) / 320));
  return (
    <View ref={ref} collapsable={false} style={[{ aspectRatio: 1, overflow: "hidden", justifyContent: "center", backgroundColor: g.to }, width ? { width } : { width: "100%" }]}>
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={g.from} />
            <Stop offset="1" stopColor={g.to} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={100} height={100} fill="url(#g)" />
        <Pattern kind={spec.pattern} fg={fg} />
      </Svg>
      <Text style={{ color: fg, fontSize: size, lineHeight: size * 1.5, textAlign: spec.align, fontFamily: font.family, paddingHorizontal: 24, writingDirection: "rtl" }}>
        {text.trim() || "اكتب هنا…"}
      </Text>
      <Text style={{ position: "absolute", bottom: 8, left: 12, color: fg, opacity: 0.5, fontSize: 10, fontFamily: "Cairo_700Bold" }}>ونس</Text>
    </View>
  );
});

export function TemplateStudio({
  visible,
  initialText,
  initialGrad,
  onClose,
  onDone,
}: {
  visible: boolean;
  initialText: string;
  initialGrad?: string | null;
  onClose: () => void;
  onDone: (media: PickedMedia, text: string) => void;
}) {
  const [text, setText] = useState(initialText);
  const [spec, setSpec] = useState<TemplateSpec>({ ...DEFAULT_SPEC, grad: initialGrad && GRADIENTS.some((g) => g.key === initialGrad) ? initialGrad : DEFAULT_SPEC.grad });
  const [busy, setBusy] = useState(false);
  const cardRef = useRef<View>(null);
  const insets = useSafeAreaInsets();
  React.useEffect(() => { if (visible) setText(initialText); }, [visible, initialText]);
  const set = (p: Partial<TemplateSpec>) => setSpec((s) => ({ ...s, ...p }));
  const chips = useMemo(() => ({ g: GRADIENTS, p: PATTERNS, f: FONTS }), []);

  async function done() {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const uri = await captureRef(cardRef, { format: "png", quality: 1, result: "tmpfile", width: 1080, height: 1080 });
      onDone({ uri, name: `wanas-card-${Date.now()}.png`, mime: "image/png", kind: "image" }, text.trim());
    } catch {
      Alert.alert("تعذّر عمل الصورة", "مقدرناش نحوّل القالب لصورة. جرّب تاني أو قصّر النص.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoid behavior="padding" style={styles.wrap}>
        <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
          <Pressable onPress={onClose} hitSlop={12}><Ionicons name="close" size={26} color={colors.text} /></Pressable>
          <Text style={styles.title}>قوالب كتابة</Text>
          <Pressable onPress={done} disabled={busy || !text.trim()} style={[styles.use, (!text.trim() || busy) && { opacity: 0.5 }]}>
            {busy ? <ActivityIndicator size="small" color={colors.ink} /> : <Text style={styles.useText}>استخدم</Text>}
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: Math.max(40, insets.bottom + 16) }} keyboardShouldPersistTaps="handled">
          <View style={styles.preview}>
            <TemplateCard ref={cardRef} text={text} spec={spec} />
          </View>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder="اكتب النص اللي هيظهر على الصورة"
            placeholderTextColor={colors.muted}
            multiline
            maxLength={600}
            textAlign="right"
          />
          <Text style={styles.sec}>الخلفية</Text>
          <HStrip>
            {chips.g.map((g) => (
              <Pressable key={g.key} onPress={() => set({ grad: g.key, fg: undefined })} accessibilityLabel={`خلفية ${g.label}`} style={[styles.sw, spec.grad === g.key && styles.swOn]}>
                <Svg width="100%" height="100%" viewBox="0 0 10 10" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
                  <Defs><LinearGradient id={`s${g.key}`} x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor={g.from} /><Stop offset="1" stopColor={g.to} /></LinearGradient></Defs>
                  <Rect x={0} y={0} width={10} height={10} fill={`url(#s${g.key})`} />
                </Svg>
                <Text style={[styles.swText, { color: g.fg }]}>{g.label}</Text>
              </Pressable>
            ))}
          </HStrip>
          <Text style={styles.sec}>النمط</Text>
          <HStrip>
            {chips.p.map((p) => (
              <Pressable key={p.key} onPress={() => set({ pattern: p.key })} style={[styles.chip, spec.pattern === p.key && styles.chipOn]}>
                <Text style={[styles.chipText, spec.pattern === p.key && { color: colors.ink }]}>{p.label}</Text>
              </Pressable>
            ))}
          </HStrip>
          <Text style={styles.sec}>الخط</Text>
          <HStrip>
            {chips.f.map((f) => (
              <Pressable key={f.key} onPress={() => set({ font: f.key })} style={[styles.chip, spec.font === f.key && styles.chipOn]}>
                <Text style={[styles.chipText, { fontFamily: f.family }, spec.font === f.key && { color: colors.ink }]}>{f.label}</Text>
              </Pressable>
            ))}
          </HStrip>
          <Text style={styles.sec}>المحاذاة والحجم</Text>
          <View style={styles.row}>
            {ALIGNS.map((a) => (
              <Pressable key={a.key} onPress={() => set({ align: a.key })} style={[styles.chip, spec.align === a.key && styles.chipOn]} accessibilityLabel={`محاذاة ${a.key}`}>
                <Ionicons name={a.icon} size={18} color={spec.align === a.key ? colors.ink : colors.text} />
              </Pressable>
            ))}
            <Pressable onPress={() => set({ size: Math.max(0.6, +(spec.size - 0.15).toFixed(2)) })} style={styles.chip} accessibilityLabel="تصغير الخط"><Text style={styles.chipText}>A-</Text></Pressable>
            <Pressable onPress={() => set({ size: Math.min(1.6, +(spec.size + 0.15).toFixed(2)) })} style={styles.chip} accessibilityLabel="تكبير الخط"><Text style={styles.chipText}>A+</Text></Pressable>
          </View>
          <Text style={styles.sec}>لون الخط</Text>
          <HStrip>
            {["#FFFFFF", "#F2C85B", "#3A2C07", "#0B0B1A", "#FF8FB1", "#00D4AA"].map((c) => (
              <Pressable key={c} onPress={() => set({ fg: c })} style={[styles.dot, { backgroundColor: c }, spec.fg === c && styles.swOn]} accessibilityLabel={`لون ${c}`} />
            ))}
          </HStrip>
        </ScrollView>
      </KeyboardAvoid>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    wrap: { flex: 1, backgroundColor: colors.background },
    top: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 36, paddingBottom: 10 },
    title: { color: colors.text, fontSize: 19, fontFamily: "Cairo_700Bold", flex: 1, textAlign: "right" },
    use: { backgroundColor: colors.gold, paddingHorizontal: 18, paddingVertical: 9, borderRadius: 999, minWidth: 80, alignItems: "center" },
    useText: { color: colors.ink, fontSize: 14, fontFamily: "Cairo_700Bold" },
    preview: { borderRadius: 20, overflow: "hidden", borderWidth: 1, borderColor: colors.border },
    input: { color: colors.text, backgroundColor: colors.surface, borderRadius: 14, padding: 12, minHeight: 70, fontSize: 15, borderWidth: 1, borderColor: colors.border },
    sec: { color: colors.text, fontSize: 13, textAlign: "right", fontFamily: "Cairo_700Bold" },
    sw: { width: 68, height: 52, borderRadius: 12, overflow: "hidden", alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.border },
    swOn: { borderColor: colors.goldText },
    swText: { fontSize: 12, fontFamily: "Cairo_700Bold" },
    chip: { minHeight: 40, minWidth: 44, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface3, alignItems: "center", justifyContent: "center" },
    chipOn: { backgroundColor: colors.gold, borderColor: colors.goldText },
    chipText: { color: colors.text, fontSize: 13 },
    row: { flexDirection: "row-reverse", gap: 8, flexWrap: "wrap" },
    dot: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: colors.border },
  }),
);
