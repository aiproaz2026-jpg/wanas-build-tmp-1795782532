import React, { useMemo, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Modal, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { KeyboardAvoid } from "@/components/keyboard-avoid";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { deviceTimezone, formatLocal, searchTimezones, tzLabel, zonedToUtc } from "@/lib/timezones";
import { themedStyles } from "@/lib/theme-runtime";

export type ScheduleValue = { enabled: boolean; date: string; time: string; tz: string; utc: Date | null };
export function defaultSchedule(): ScheduleValue {
  const d = new Date(Date.now() + 3600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return { enabled: false, date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:00`, tz: deviceTimezone(), utc: null };
}
/** Recompute the UTC instant after any field change. */
export function withUtc(v: ScheduleValue): ScheduleValue { return { ...v, utc: v.enabled ? zonedToUtc(v.date, v.time, v.tz) : null }; }

/** Schedule block: switch + date + time + searchable timezone list (all IANA zones, default = device). Use value.utc (UTC Date) with scheduleItem() or majlis_rooms.scheduled_at. */
export function SchedulePicker({ value, onChange }: { value: ScheduleValue; onChange: (v: ScheduleValue) => void }) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const zones = useMemo(() => searchTimezones(q), [q]);
  const set = (patch: Partial<ScheduleValue>) => onChange(withUtc({ ...value, ...patch }));
  const bad = value.enabled && (!value.utc || value.utc.getTime() < Date.now() + 60_000);
  return (
    <View style={{ gap: 10 }}>
      <View style={s.row}>
        <Switch value={value.enabled} onValueChange={(v) => set({ enabled: v })} trackColor={{ true: colors.gold, false: colors.surface3 }} />
        <Text style={s.text}>جدولة النشر</Text>
      </View>
      {value.enabled && (
        <>
          <View style={{ flexDirection: "row-reverse", gap: 8 }}>
            <TextInput style={[s.input, { flex: 1 }]} value={value.date} onChangeText={(t) => set({ date: t })} placeholder="2026-12-05" placeholderTextColor={colors.muted} textAlign="center" keyboardType="numbers-and-punctuation" maxLength={10} />
            <TextInput style={[s.input, { width: 90 }]} value={value.time} onChangeText={(t) => set({ time: t })} placeholder="21:30" placeholderTextColor={colors.muted} textAlign="center" keyboardType="numbers-and-punctuation" maxLength={5} />
          </View>
          <Pressable style={s.input} onPress={() => setOpen(true)}><View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 8 }}><Ionicons name="globe-outline" size={18} color={colors.text} /><Text style={s.text}>{tzLabel(value.tz)}</Text></View></Pressable>
          <Text style={[s.hint, bad && { color: colors.red }]}>
            {bad ? "اكتب تاريخ ووقت صح في المستقبل (YYYY-MM-DD و HH:mm)" : `هيتنشر ${formatLocal(value.utc as Date, value.tz)} بتوقيت ${value.tz.replace(/_/g, " ")} — وكل واحد هيشوفه بتوقيته المحلي.`}
          </Text>
        </>
      )}
      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <KeyboardAvoid behavior="padding" style={s.backdrop}>
          <View style={[s.sheet, { paddingBottom: Math.max(16, insets.bottom + 8) }]}>
            <TextInput style={s.input} value={q} onChangeText={setQ} placeholder="ابحث عن مدينة أو منطقة زمنية (Cairo, Tokyo…)" placeholderTextColor={colors.muted} textAlign="right" autoCorrect={false} autoCapitalize="none" />
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 420 }}>
              {zones.map((z) => (
                <Pressable key={z} style={[s.zone, z === value.tz && { backgroundColor: colors.surface3 }]} onPress={() => { set({ tz: z }); setOpen(false); setQ(""); }}>
                  <Text style={s.text}>{tzLabel(z)}{z === deviceTimezone() ? "  (جهازك)" : ""}</Text>
                </Pressable>
              ))}
              {zones.length === 0 && <Text style={s.hint}>مفيش نتيجة</Text>}
            </ScrollView>
            <Pressable style={[s.input, { marginTop: 8 }]} onPress={() => setOpen(false)}><Text style={s.text}>إغلاق</Text></Pressable>
          </View>
        </KeyboardAvoid>
      </Modal>
    </View>
  );
}
const s = themedStyles(() => StyleSheet.create({
  row: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  text: { color: colors.text, fontSize: 14, textAlign: "right" },
  hint: { color: colors.muted, fontSize: 12, textAlign: "right" },
  input: { backgroundColor: colors.surface2 ?? colors.surface3, borderRadius: 12, padding: 12, color: colors.text, alignItems: "center" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.background, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, gap: 8 },
  zone: { padding: 12, borderRadius: 10 },
}));
