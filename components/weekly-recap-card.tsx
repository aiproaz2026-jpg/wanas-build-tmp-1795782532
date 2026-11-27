import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/constants/wanas";
import { ShareCardModal } from "@/components/share-card";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";

type Recap = { enabled: boolean; posts: number; reactions: number; comments: number; visits: number; views: number };

/** ملخص أسبوعك: أرقام آخر 7 أيام، بيتشارك كصورة، وفيه زر إيقاف (بيتفعّل تاني من صفحة «في مثل هذا اليوم» ما عدا هنا: من الإعدادات). */
export function WeeklyRecapCard() {
  const [r, setR] = useState<Recap | null>(null);
  const [open, setOpen] = useState(false);
  const [handle, setHandle] = useState<string | null>(null);
  useEffect(() => {
    void (async () => {
      const uid = (await supabase.auth.getUser()).data.user?.id;
      const { data } = await supabase.rpc("weekly_recap");
      setR((data as Recap | null) ?? null);
      if (uid) {
        const { data: p } = await supabase.from("profiles").select("username").eq("id", uid).maybeSingle();
        setHandle(p?.username ?? null);
      }
    })();
  }, []);
  const hide = useCallback(async () => { await supabase.rpc("set_weekly_recap", { p_enabled: false }); setR(null); }, []);
  if (!r || !r.enabled) return null;
  if (!r.posts && !r.comments && !r.reactions && !r.visits) return null;
  const text = `أسبوعي على ونس\n${r.posts} منشور · ${r.reactions} تفاعل · ${r.comments} تعليق${r.visits ? ` · ${r.visits} زيارة للبروفايل` : ""}`;
  return (
    <View style={styles.card}>
      <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 10 }}>
        <Ionicons name="stats-chart-outline" size={21} color={colors.goldText} />
        <Text style={[styles.t, { flex: 1 }]}>ملخص أسبوعك</Text>
        <Pressable onPress={() => void hide()} hitSlop={8} accessibilityLabel="إيقاف ملخص الأسبوع"><Text style={styles.off}>إيقاف</Text></Pressable>
      </View>
      <Text style={styles.s}>{r.posts} منشور · {r.reactions} تفاعل · {r.comments} تعليق{r.visits ? ` · ${r.visits} زيارة` : ""}</Text>
      <Pressable onPress={() => setOpen(true)}><Text style={styles.link}>شاركه كصورة</Text></Pressable>
      <ShareCardModal visible={open} onClose={() => setOpen(false)} text={text} handle={handle} heading="ملخص أسبوعي" />
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    card: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 6 },
    t: { color: colors.text, fontFamily: "Cairo_700Bold", textAlign: "right" },
    s: { color: colors.muted, fontFamily: "Cairo_600SemiBold", textAlign: "right" },
    off: { color: colors.muted, fontSize: 12, fontFamily: "Cairo_600SemiBold" },
    link: { color: colors.goldText, fontFamily: "Cairo_700Bold", textAlign: "right" },
  }),
);
