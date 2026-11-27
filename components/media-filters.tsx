import React from "react";
import Svg, { Defs, Filter, FeColorMatrix, Image as SvgImage } from "react-native-svg";
import { FlatList, Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { EFFECTS, EFFECT_GROUPS, blendM, effectMatrix } from "@/lib/story-effects";
import { FxImage, skiaAvailable } from "@/components/fx-canvas";
import { FxOverlays } from "@/components/fx-overlays";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";

/** فلتر = طبقتين لون (أعلى/أسفل) بتترسم فوق الصورة أو الفيديو مباشرة — معاينة حية وبتتشاف عند كل المشاهدين. */
export type MediaFilter = { key: string; label: string; swatch: string; top: string; bottom: string };

// القائمة مشتقة من مكتبة التأثيرات (lib/story-effects.ts). top/bottom بيستخدموا كبديل بسيط لما مفيش صورة للمعاينة.
export const MEDIA_FILTERS: (MediaFilter & { group?: string })[] = [
  { key: "none", label: "أصلي", swatch: "transparent", top: "", bottom: "" },
  ...EFFECTS.map((e) => ({ key: e.key, label: e.label, swatch: e.swatch, top: e.swatch, bottom: e.swatch, group: e.group })),
];

export type FilterStrength = 1 | 2 | 3;
export const STRENGTHS: { key: FilterStrength; label: string; alpha: number }[] = [
  { key: 1, label: "خفيف", alpha: 0.16 },
  { key: 2, label: "متوسط", alpha: 0.3 },
  { key: 3, label: "قوي", alpha: 0.46 },
];

function withAlpha(hex: string, a: number): string {
  if (!hex) return "transparent";
  return `${hex}${Math.round(Math.min(1, a) * 255).toString(16).padStart(2, "0")}`;
}

export function filterByKey(key?: string | null): MediaFilter | undefined {
  return MEDIA_FILTERS.find((f) => f.key === key);
}

function mix(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return "#" + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, "0")).join("");
}


const STRENGTH_T: Record<number, number> = { 1: 0.45, 2: 0.75, 3: 1 };

/** الصورة نفسها بفلتر حقيقي (SVG color matrix). بتتحط فوق الصورة الأصلية بنفس الحجم والقص. */
export function FilteredImage({ uri, filter, strength = 2 }: { uri: string; filter: string; strength?: number | null }) {
  const m = effectMatrix(filter);
  if (!m) return null;
  const v = blendM(m, STRENGTH_T[strength ?? 2] ?? 0.75).map((x) => x.toFixed(4)).join(" ");
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          <Filter id="wf" x="0" y="0" width="100%" height="100%">
            <FeColorMatrix type="matrix" values={v} />
          </Filter>
        </Defs>
        <SvgImage href={{ uri }} width="100%" height="100%" preserveAspectRatio="xMidYMid slice" filter="url(#wf)" />
      </Svg>
    </View>
  );
}

/** طبقة الفلتر: لو في صورة وSkia متاحة بيترسم بالشيدر الحقيقي (جلتش/تموّج/شحذ/حبيبات)، وإلا مصفوفة SVG، وإلا تدرّج لون. + جسيمات (ثلج/مطر/نجوم...) فوقها. */
export function FilterLayers({ filter, strength = 2, uri }: { filter?: string | null; strength?: number | null; uri?: string | null }) {
  const f = filterByKey(filter);
  if (!f || f.key === "none") return null;
  const t = STRENGTH_T[strength ?? 2] ?? 0.75;
  let base: React.ReactNode = null;
  if (uri && skiaAvailable()) base = <FxImage uri={uri} filter={f.key} strength={t} />;
  else if (uri && effectMatrix(f.key)) base = <FilteredImage uri={uri} filter={f.key} strength={strength} />;
  else if (f.top) {
    const alpha = (STRENGTHS.find((s) => s.key === strength) ?? STRENGTHS[1]).alpha * 0.75;
    const dark = f.key === "mono" || f.key === "noir" || f.key === "night";
    const a = dark ? alpha * 1.1 : alpha;
    const bands = Array.from({ length: 8 }, (_, i) => withAlpha(mix(f.top, f.bottom || f.top, i / 7), a));
    base = (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {bands.map((c, i) => <View key={i} style={{ flex: 1, backgroundColor: c }} />)}
      </View>
    );
  }
  return (
    <>
      {base}
      <FxOverlays filter={f.key} />
    </>
  );
}

/**
 * شريط التأثيرات (زي فيسبوك لكن أوسع): تبويبات مجموعات، معاينة دائرية بصورتك، اسم تحت كل تأثير،
 * شدة، «قارن» (اضغط واستمر لرؤية الأصل)، وزر ✓ للتطبيق و✕ للإلغاء (بيرجّع اللي كان قبل الفتح).
 */
export function FilterPicker({
  value,
  strength,
  onChange,
  onStrength,
  uri,
  onClose,
}: {
  uri?: string | null;
  value: string | null;
  strength: FilterStrength;
  onChange: (key: string | null) => void;
  onStrength: (s: FilterStrength) => void;
  onClose?: () => void;
}) {
  const current = value ?? "none";
  const initial = React.useRef({ value, strength });
  const [group, setGroup] = React.useState<string>("all");
  const [comparing, setComparing] = React.useState(false);
  const saved = React.useRef<string | null>(null);
  const list = group === "all" ? MEDIA_FILTERS : MEDIA_FILTERS.filter((f) => f.key === "none" || f.group === group);
  const active = MEDIA_FILTERS.find((f) => f.key === current);
  const pick = (k: string) => { Haptics.selectionAsync().catch(() => undefined); onChange(k === "none" ? null : k); };
  return (
    <View style={styles.wrap}>
      <View style={styles.titleRow}>
        <Pressable onPress={() => { onChange(initial.current.value); onStrength(initial.current.strength); onClose?.(); }} style={[styles.actBtn, { backgroundColor: colors.surface3 }]} accessibilityLabel="إلغاء التأثير">
          <Ionicons name="close" size={20} color={colors.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.activeName}>{active && active.key !== "none" ? active.label : "من غير تأثير"}</Text>
          <Text style={styles.title}>{MEDIA_FILTERS.length - 1} تأثير · معاينة حية على صورتك</Text>
        </View>
        {current !== "none" && (
          <Pressable
            onPressIn={() => { saved.current = value; setComparing(true); onChange(null); }}
            onPressOut={() => { setComparing(false); onChange(saved.current); }}
            style={[styles.actBtn, { backgroundColor: colors.surface3, width: "auto" as never, paddingHorizontal: 12 }]}
            accessibilityLabel="قارن بالأصل"
          >
            <Text style={styles.cmp}>{comparing ? "الأصل" : "قارن"}</Text>
          </Pressable>
        )}
        <Pressable onPress={() => onClose?.()} style={[styles.actBtn, { backgroundColor: colors.gold }]} accessibilityLabel="تطبيق التأثير">
          <Ionicons name="checkmark" size={22} color={colors.ink} />
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
        {EFFECT_GROUPS.map((g) => (
          <Pressable key={g.key} onPress={() => setGroup(g.key)} style={[styles.tab, group === g.key && styles.tabOn]}>
            <Text style={[styles.tabText, group === g.key && { color: colors.ink, fontWeight: "bold" }]}>{g.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <FlatList
        horizontal
        inverted
        data={list}
        keyExtractor={(f) => f.key}
        showsHorizontalScrollIndicator={false}
        initialNumToRender={7}
        maxToRenderPerBatch={6}
        windowSize={5}
        contentContainerStyle={styles.row}
        renderItem={({ item: f }) => (
          <Pressable onPress={() => pick(f.key)} style={styles.item} accessibilityRole="button" accessibilityLabel={`تأثير ${f.label}`}>
            <View style={[styles.swatch, current === f.key && styles.swatchOn]}>
              {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface3 }]} />}
              {!uri && f.swatch !== "transparent" && <View style={[StyleSheet.absoluteFill, { backgroundColor: f.swatch, opacity: 0.85 }]} />}
              {!!uri && f.key !== "none" && effectMatrix(f.key) && <FilteredImage uri={uri} filter={f.key} strength={3} />}
              {f.key === "none" && <Ionicons name="ban-outline" size={22} color="#fff" style={{ position: "absolute", alignSelf: "center", top: 20, opacity: 0.8 }} />}
            </View>
            <Text numberOfLines={1} style={[styles.label, current === f.key && { color: colors.goldText, fontWeight: "bold" }]}>{f.label}</Text>
          </Pressable>
        )}
      />
      {current !== "none" && (
        <View style={styles.strengths}>
          {STRENGTHS.map((s) => (
            <Pressable key={s.key} onPress={() => onStrength(s.key)} style={[styles.sChip, strength === s.key && styles.sChipOn]}>
              <Text style={[styles.sText, strength === s.key && { color: colors.ink, fontWeight: "bold" }]}>{s.label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    wrap: { gap: 8 },
    title: { color: colors.muted, fontSize: 11, textAlign: "center" },
    row: { flexDirection: "row-reverse", gap: 10, paddingVertical: 2 },
    item: { alignItems: "center", gap: 4, width: 72 },
    swatch: { width: 64, height: 64, borderRadius: 32, overflow: "hidden", borderWidth: 2.5, borderColor: colors.border },
    titleRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
    activeName: { color: colors.text, fontSize: 15, fontWeight: "800", textAlign: "center", fontFamily: "Cairo_700Bold" },
    actBtn: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
    cmp: { color: colors.text, fontSize: 12.5, fontFamily: "Cairo_600SemiBold" },
    tabs: { flexDirection: "row-reverse", gap: 8, paddingVertical: 2 },
    tab: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
    tabOn: { backgroundColor: colors.gold, borderColor: colors.gold },
    tabText: { color: colors.text, fontSize: 12 },
    swatchOn: { borderColor: colors.goldText },
    label: { color: colors.text, fontSize: 11 },
    strengths: { flexDirection: "row-reverse", gap: 8 },
    sChip: { minHeight: 40, justifyContent: "center", paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface3 },
    sChipOn: { backgroundColor: colors.gold, borderColor: colors.goldText },
    sText: { color: colors.text, fontSize: 12 },
  }),
);
