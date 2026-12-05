import { AppIcon } from "@/components/app-icon";
import React, { useEffect, useState } from "react";
import { View, Text, Switch, StyleSheet, ScrollView } from "react-native";
import { RefreshControl } from "@/components/sound-refresh-control";
import { Pressable } from "@/components/sound-pressable";
import { RamadanHome } from "@/components/ramadan-home";
import { ScreenShell, Header } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { loadRamadanCfg, saveRamadanCfg, type RamadanCfg, RAMADAN_DEFAULTS } from "@/lib/ramadan";

/** إعدادات رمضان: تفعيل + تذكير السحور/الإفطار + تعديل يوم الهلال (±1). المواقيت من نفس إعدادات «هدوء الصلاة». */
export default function RamadanSettings() {
  useThemeContext();
  const [cfg, setCfg] = useState<RamadanCfg>(RAMADAN_DEFAULTS);
  const [refreshing, setRefreshing] = useState(false);
  async function onPullRefresh() {
    setRefreshing(true);
    try { setCfg(await loadRamadanCfg()); } finally { setRefreshing(false); }
  }
  useEffect(() => { void loadRamadanCfg().then(setCfg); }, []);
  const set = (p: Partial<RamadanCfg>) => { setCfg({ ...cfg, ...p }); void saveRamadanCfg(p); };
  const step = (k: "suhoorMin" | "iftarMin", d: number) => set({ [k]: Math.max(5, Math.min(120, cfg[k] + d)) } as Partial<RamadanCfg>);
  return (
    <ScreenShell>
      <Header title="رمضان" />
      <ScrollView showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onPullRefresh()} tintColor={colors.goldText} />}>
      <RamadanHome />
      <View style={s.card}>
        <View style={s.row}><Switch value={cfg.enabled} onValueChange={(v) => set({ enabled: v })} /><Text style={s.tx}>تفعيل وضع رمضان</Text></View>
        <View style={s.row}><View style={s.steps}><Pressable onPress={() => step("suhoorMin", -5)}><Text style={s.btn}>−</Text></Pressable><Text style={s.tx}>{cfg.suhoorMin}</Text><Pressable onPress={() => step("suhoorMin", 5)}><Text style={s.btn}>+</Text></Pressable></View><Text style={s.tx}>تذكير السحور قبل الفجر (دقيقة)</Text></View>
        <View style={s.row}><View style={s.steps}><Pressable onPress={() => step("iftarMin", -5)}><Text style={s.btn}>−</Text></Pressable><Text style={s.tx}>{cfg.iftarMin}</Text><Pressable onPress={() => step("iftarMin", 5)}><Text style={s.btn}>+</Text></Pressable></View><Text style={s.tx}>تذكير الإفطار قبل المغرب (دقيقة)</Text></View>
        <View style={s.row}><View style={s.steps}>
          {([-1, 0, 1] as const).map((d) => (<Pressable key={d} onPress={() => set({ dayOffset: d })}><Text style={[s.btn, cfg.dayOffset === d && { color: colors.goldText }]}>{d > 0 ? "+1" : String(d)}</Text></Pressable>))}
        </View><Text style={s.tx}>تعديل بداية رمضان (يوم)</Text></View>
        <Text style={s.note}>المواقيت بتتحسب على الجهاز من موقعك أو مدينتك في «هدوء الصلاة» بطريقة الهيئة المصرية، من غير إنترنت.</Text>
      </View>
      </ScrollView>
    </ScreenShell>
  );
}
const s = themedStyles(() => StyleSheet.create({
  card: { margin: 16, padding: 16, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: 18 },
  row: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 10 },
  steps: { flexDirection: "row", alignItems: "center", gap: 14 },
  tx: { color: colors.text, fontSize: 15, textAlign: "right", flexShrink: 1 },
  btn: { color: colors.text, fontSize: 22, paddingHorizontal: 8 },
  note: { color: colors.muted, fontSize: 12, textAlign: "right", lineHeight: 20 },
}));
