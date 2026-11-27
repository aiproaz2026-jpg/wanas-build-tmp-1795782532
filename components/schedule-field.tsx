import React, { useMemo, useState } from "react";
import { FlatList, Modal, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { TIMEZONES, deviceTimeZone, formatLocal, tzLabel, zonedToUtc } from "@/lib/timezones";

/** يرجّع لحظة UTC (ISO) أو null لو الجدولة مقفولة. */
export type ScheduleValue = { iso: string | null; tz: string };

const pad = (n: number) => String(n).padStart(2, "0");

/** جدولة: تاريخ + ساعة + منطقة زمنية قابلة للبحث (الافتراضي منطقة الجهاز). يتخزّن UTC ويظهر لكل مشاهد بتوقيته. */
export function ScheduleField({ value, onChange, label = "جدولة النشر" }: { value: ScheduleValue; onChange: (v: ScheduleValue) => void; label?: string }) {
  const on = !!value.iso;
  const [tzOpen, setTzOpen] = useState(false);
  const [q, setQ] = useState("");
  const [day, setDay] = useState(1);
  const [hh, setHh] = useState(20);
  const [mm, setMm] = useState(0);

  const days = useMemo(() => Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.now() + i * 86400000);
    return { i, label: i === 0 ? "النهارده" : i === 1 ? "بكرة" : d.toLocaleDateString("ar-EG", { weekday: "short", day: "numeric", month: "short" }), d };
  }), []);

  function emit(nDay: number, nH: number, nM: number, tz: string) {
    // التاريخ بيتحسب في المنطقة المختارة: نبدأ من اليوم الحالي هناك
    const base = new Date(Date.now() + nDay * 86400000);
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(base).split("-").map(Number);
    const utc = zonedToUtc(tz, parts[0], parts[1], parts[2], nH, nM);
    onChange({ iso: utc.toISOString(), tz });
  }
  const list = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/ /g, "_");
    return (s ? TIMEZONES.filter((z) => z.toLowerCase().includes(s)) : TIMEZONES).slice(0, 200);
  }, [q]);

  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <Switch value={on} onValueChange={(v) => { if (v) emit(day, hh, mm, value.tz); else onChange({ iso: null, tz: value.tz }); }} />
        <Text style={styles.label}>{label}</Text>
      </View>
      {on && (
        <>
          <FlatList horizontal inverted data={days} keyExtractor={(x) => String(x.i)} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 8 }}
            renderItem={({ item }) => (
              <Pressable onPress={() => { setDay(item.i); emit(item.i, hh, mm, value.tz); }} style={[styles.chip, day === item.i && styles.chipOn]}>
                <Text style={[styles.chipText, day === item.i && { color: colors.ink }]}>{item.label}</Text>
              </Pressable>
            )} />
          <View style={styles.time}>
            <Stepper v={mm} step={5} max={55} fmt={pad} onChange={(n) => { setMm(n); emit(day, hh, n, value.tz); }} />
            <Text style={styles.colon}>:</Text>
            <Stepper v={hh} step={1} max={23} fmt={pad} onChange={(n) => { setHh(n); emit(day, n, mm, value.tz); }} />
          </View>
          <Pressable onPress={() => setTzOpen(true)} style={styles.tz} accessibilityLabel="غيّر المنطقة الزمنية">
            <Ionicons name="chevron-back" size={16} color={colors.muted} />
            <Text style={styles.tzText}>{value.tz.replace(/_/g, " ")} · {tzLabel(value.tz)}</Text>
            <Ionicons name="globe-outline" size={18} color={colors.goldText} />
          </Pressable>
          <Text style={styles.hint}>بيتخزّن بتوقيت UTC، وكل واحد بيشوفه بتوقيته. عندك: {formatLocal(value.iso!)}</Text>
        </>
      )}
      <Modal visible={tzOpen} animationType="slide" onRequestClose={() => setTzOpen(false)}>
        <View style={styles.modal}>
          <View style={styles.mHead}>
            <Pressable onPress={() => setTzOpen(false)} hitSlop={12}><Ionicons name="close" size={26} color={colors.text} /></Pressable>
            <Text style={styles.mTitle}>المنطقة الزمنية</Text>
          </View>
          <TextInput style={styles.search} value={q} onChangeText={setQ} placeholder="ابحث: Cairo, Riyadh, London…" placeholderTextColor={colors.muted} autoCapitalize="none" />
          <Pressable style={styles.item} onPress={() => { const z = deviceTimeZone(); emit(day, hh, mm, z); setTzOpen(false); }}>
            <Text style={styles.itemSub}>{tzLabel(deviceTimeZone())}</Text>
            <Text style={[styles.itemText, { color: colors.goldText }]}>منطقة جهازي · {deviceTimeZone().replace(/_/g, " ")}</Text>
          </Pressable>
          <FlatList data={list} keyExtractor={(z) => z} keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <Pressable style={styles.item} onPress={() => { emit(day, hh, mm, item); setTzOpen(false); }}>
                <Text style={styles.itemSub}>{tzLabel(item)}</Text>
                <Text style={styles.itemText}>{item.replace(/_/g, " ")}</Text>
              </Pressable>
            )} />
        </View>
      </Modal>
    </View>
  );
}

function Stepper({ v, step, max, fmt, onChange }: { v: number; step: number; max: number; fmt: (n: number) => string; onChange: (n: number) => void }) {
  return (
    <View style={styles.stepper}>
      <Pressable hitSlop={8} onPress={() => onChange(v + step > max ? 0 : v + step)}><Ionicons name="chevron-up" size={22} color={colors.goldText} /></Pressable>
      <Text style={styles.stepText}>{fmt(v)}</Text>
      <Pressable hitSlop={8} onPress={() => onChange(v - step < 0 ? max : v - step)}><Ionicons name="chevron-down" size={22} color={colors.goldText} /></Pressable>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    box: { backgroundColor: colors.surface, borderRadius: 16, padding: 12, borderWidth: 1, borderColor: colors.border },
    row: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", minHeight: 44 },
    label: { color: colors.text, fontSize: 15, fontFamily: "Cairo_600SemiBold" },
    chip: { paddingHorizontal: 14, minHeight: 40, borderRadius: 14, justifyContent: "center", backgroundColor: colors.surface3, borderWidth: 1, borderColor: colors.border },
    chipOn: { backgroundColor: colors.gold, borderColor: colors.goldText },
    chipText: { color: colors.text, fontSize: 13, fontFamily: "Cairo_600SemiBold" },
    time: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 14, paddingVertical: 6 },
    colon: { color: colors.text, fontSize: 28, fontFamily: "Cairo_700Bold" },
    stepper: { alignItems: "center", gap: 2 },
    stepText: { color: colors.text, fontSize: 28, fontFamily: "Cairo_700Bold", minWidth: 48, textAlign: "center" },
    tz: { flexDirection: "row-reverse", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 10, borderRadius: 12, backgroundColor: colors.surface2 },
    tzText: { flex: 1, color: colors.text, fontSize: 13, textAlign: "right", fontFamily: "Cairo_600SemiBold" },
    hint: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 6 },
    modal: { flex: 1, backgroundColor: colors.background, paddingTop: 48 },
    mHead: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 10 },
    mTitle: { color: colors.text, fontSize: 18, fontFamily: "Cairo_700Bold" },
    search: { marginHorizontal: 16, marginBottom: 8, backgroundColor: colors.surface, borderRadius: 14, padding: 12, color: colors.text, borderWidth: 1, borderColor: colors.border, textAlign: "right" },
    item: { flexDirection: "row-reverse", justifyContent: "space-between", paddingVertical: 13, paddingHorizontal: 18, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    itemText: { color: colors.text, fontSize: 14, fontFamily: "Cairo_600SemiBold" },
    itemSub: { color: colors.muted, fontSize: 12 },
  }),
);
