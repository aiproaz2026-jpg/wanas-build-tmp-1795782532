import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";

const K = "wanas.ramadan.tools.v1";
const DHIKR = ["سبحان الله", "الحمد لله", "الله أكبر", "لا إله إلا الله", "أستغفر الله"];
type St = { count: number; dhikr: number; juz: number[] };

/** مسبحة وتتبّع ختمة (30 جزء). محفوظة على الجهاز. */
export function RamadanTools() {
  const [st, setSt] = useState<St>({ count: 0, dhikr: 0, juz: [] });
  useEffect(() => { void AsyncStorage.getItem(K).then((r) => { if (r) try { setSt(JSON.parse(r) as St); } catch { /* تجاهل */ } }); }, []);
  const save = (n: St) => { setSt(n); void AsyncStorage.setItem(K, JSON.stringify(n)).catch(() => undefined); };
  const toggle = (j: number) => save({ ...st, juz: st.juz.includes(j) ? st.juz.filter((x) => x !== j) : [...st.juz, j] });
  return (
    <View style={s.wrap}>
      <Pressable style={s.card} onPress={() => save({ ...st, count: st.count + 1 })} accessibilityLabel="سبّح — الكارت كله بيتعدّ">
        <Text style={s.head}>المسبحة</Text>
        <View style={s.chips}>
          {DHIKR.map((d, i) => (
            <Pressable key={d} onPress={() => save({ ...st, dhikr: i, count: 0 })} style={[s.chip, st.dhikr === i && s.chipOn]}><Text style={[s.chipTx, st.dhikr === i && s.chipTxOn]}>{d}</Text></Pressable>
          ))}
        </View>
        <Pressable onPress={() => save({ ...st, count: st.count + 1 })} style={s.tap} accessibilityLabel="سبّح">
          <Text style={s.num}>{st.count}</Text>
          <Text style={s.tapSub}>{DHIKR[st.dhikr]}</Text>
        </Pressable>
        <Pressable onPress={() => save({ ...st, count: 0 })}><Text style={s.reset}>تصفير</Text></Pressable>
      </Pressable>
      <View style={s.card}>
        <Text style={s.head}>ختمتي: {st.juz.length} من 30 جزء</Text>
        <View style={s.bar}><View style={[s.barFill, { width: `${(st.juz.length / 30) * 100}%` }]} /></View>
        <View style={s.grid}>
          {Array.from({ length: 30 }, (_, i) => i + 1).map((j) => (
            <Pressable key={j} onPress={() => toggle(j)} style={[s.cell, st.juz.includes(j) && s.cellOn]}><Text style={[s.cellTx, st.juz.includes(j) && s.cellTxOn]}>{j}</Text></Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

const s = themedStyles(() => StyleSheet.create({
  wrap: { gap: 12 },
  card: { backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 10 },
  head: { color: colors.text, fontSize: 15, fontFamily: "Cairo_700Bold", textAlign: "right" },
  chips: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface2 },
  chipOn: { backgroundColor: colors.gold, borderColor: colors.goldText },
  chipTx: { color: colors.text, fontSize: 12.5, fontFamily: "Cairo_700Bold" },
  chipTxOn: { color: colors.ink },
  tap: { alignSelf: "center", width: 150, height: 150, borderRadius: 75, borderWidth: 2, borderColor: colors.goldText, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface2 },
  num: { color: colors.text, fontSize: 44, fontFamily: "Cairo_700Bold" },
  tapSub: { color: colors.muted, fontSize: 12 },
  reset: { color: colors.muted, fontSize: 12, textAlign: "center" },
  bar: { height: 8, borderRadius: 4, backgroundColor: colors.surface3, overflow: "hidden" },
  barFill: { height: 8, backgroundColor: colors.gold },
  grid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8, justifyContent: "center" },
  cell: { width: 44, height: 40, borderRadius: 10, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface2 },
  cellOn: { backgroundColor: colors.gold, borderColor: colors.goldText },
  cellTx: { color: colors.text, fontSize: 13 },
  cellTxOn: { color: colors.ink, fontFamily: "Cairo_700Bold" },
}));
