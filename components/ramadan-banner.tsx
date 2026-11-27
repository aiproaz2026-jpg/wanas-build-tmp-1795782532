import React, { useEffect, useState } from "react";
import { View, Text } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { useRouter } from "expo-router";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { loadRamadanCfg, ramadanGreeting, ramadanInfo, ramadanTimes, scheduleRamadanReminders, type RamadanInfo } from "@/lib/ramadan";
import { formatClock, methodForCountry, type MethodKey } from "@/lib/prayer";

/** بانر رمضان في الرئيسية: تحية + مواعيد السحور/الإفطار، وبيجدول التذكيرات. ما بيظهرش خارج رمضان. */
export function RamadanBanner() {
  const router = useRouter();
  const [info, setInfo] = useState<RamadanInfo | null>(null);
  const [line, setLine] = useState("");
  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const cfg = await loadRamadanCfg();
        const ri = ramadanInfo(new Date(), cfg.dayOffset);
        if (!cfg.enabled || !ri.active) return;
        const { data: u } = await supabase.auth.getUser();
        if (!u.user) return;
        const { data: ps } = await supabase.from("prayer_settings").select("*").eq("user_id", u.user.id).maybeSingle();
        const lat = Number(ps?.latitude ?? 30.0444), lng = Number(ps?.longitude ?? 31.2357);
        const country = String(ps?.country ?? "مصر");
        const method = (ps?.method as MethodKey | undefined) ?? methodForCountry(country);
        const hanafi = Number(ps?.asr_madhab) === 1;
        const t = ramadanTimes(new Date(), lat, lng, country, method, hanafi, cfg);
        const { data: p } = await supabase.from("profiles").select("full_name").eq("id", u.user.id).maybeSingle();
        void scheduleRamadanReminders(lat, lng, country, method, hanafi);
        if (!dead) { setInfo(ri); setLine(`${ramadanGreeting(ri, (p?.full_name as string | undefined) ?? null)}\nالسحور ${formatClock(t.suhoor)} · الإفطار ${formatClock(t.iftar)}`); }
      } catch { /* البانر اختياري */ }
    })();
    return () => { dead = true; };
  }, []);
  if (!info) return null;
  return (
    <Pressable onPress={() => router.push("/ramadan" as never)}>
      <View style={{ marginHorizontal: 16, marginBottom: 10, padding: 12, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
        <Text style={{ color: colors.text, textAlign: "right", lineHeight: 24 }}>{line}</Text>
      </View>
    </Pressable>
  );
}
