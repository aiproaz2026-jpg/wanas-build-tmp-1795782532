import { useMediaVersion } from "@/lib/media";
import { usePullRefresh } from "@/lib/pull-refresh";
import React, { useCallback, useEffect, useState } from "react";
import { IText } from "@/components/app-icon";
import { ActivityIndicator, Alert, FlatList, Image, StyleSheet, Switch, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { publicMediaUrl } from "@/lib/media";
import { errorMessage } from "@/lib/errors";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

type Memo = { kind: "post" | "story"; id: string; body: string | null; media_url: string | null; media_type: string | null; created_at: string; years_ago: number };

function yearsLabel(n: number) {
  return n === 1 ? "من سنة" : n === 2 ? "من سنتين" : n <= 10 ? `من ${n} سنين` : `من ${n} سنة`;
}

/** في مثل هذا اليوم: منشوراتك وقصصك من نفس التاريخ في السنين اللي فاتت، مع إعادة مشاركة وزر إيقاف. */
export default function OnThisDayScreen() {
  useMediaVersion();
  useThemeContext();
  const router = useRouter();
  const [rows, setRows] = useState<Memo[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const uid = (await supabase.auth.getUser()).data.user?.id;
    if (uid) {
      const { data: pr } = await supabase.from("on_this_day_prefs").select("enabled").eq("user_id", uid).maybeSingle();
      setEnabled(pr?.enabled ?? true);
    }
    const { data } = await supabase.rpc("on_this_day", { p_limit: 50 });
    setRows((data ?? []) as Memo[]);
    setLoading(false);
  }, []);
  const pull = usePullRefresh(() => load());
  useEffect(() => { void load(); }, [load]);

  async function toggle(v: boolean) {
    setEnabled(v);
    const { error } = await supabase.rpc("set_on_this_day", { p_enabled: v });
    if (error) { setEnabled(!v); Alert.alert("مش تم", errorMessage(error)); return; }
    void load();
  }
  function shareAgain(m: Memo) {
    router.push({ pathname: "/post/new", params: { prefill: m.body ?? "" } } as never);
  }

  return (
    <ScreenShell>
      <View style={styles.top}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="رجوع"><Ionicons name="chevron-forward" size={26} color={colors.text} /></Pressable>
        <Text style={styles.title}>في مثل هذا اليوم</Text>
      </View>
      <View style={styles.setRow}>
        <Switch value={enabled} onValueChange={(v) => void toggle(v)} trackColor={{ true: colors.gold }} />
        <Text style={styles.setText}>إظهار ذكريات اليوم</Text>
      </View>
      {loading ? <ActivityIndicator color={colors.gold} style={{ marginTop: 40 }} /> : (
        <FlatList {...pull}
          data={rows}
          keyExtractor={(m) => `${m.kind}:${m.id}`}
          contentContainerStyle={{ padding: 16, gap: 12 }}
          ListEmptyComponent={<Text style={styles.empty}>{enabled ? "مفيش ذكريات من النهارده في السنين اللي فاتت. كمّل انشر وهتلاقيها السنة الجاية" : "الذكريات متقفلة. شغّلها من فوق."}</Text>}
          renderItem={({ item: m }) => (
            <View style={styles.card}>
              <Text style={styles.years}>{yearsLabel(m.years_ago)} · {m.kind === "story" ? "قصة" : "منشور"}</Text>
              {m.media_url && m.media_type !== "video" && m.media_type !== "audio" && m.media_type !== "file" ? (
                <Image source={{ uri: publicMediaUrl(m.media_url) ?? undefined }} style={styles.img} resizeMode="cover" />
              ) : null}
              {m.body ? <Text style={styles.body}>{m.body}</Text> : null}
              <View style={styles.actions}>
                {m.kind === "post" ? <Pressable onPress={() => router.push(`/post/${m.id}` as never)}><Text style={styles.link}>افتح</Text></Pressable> : null}
                <Pressable onPress={() => shareAgain(m)}><Text style={styles.link}>شاركها تاني</Text></Pressable>
              </View>
            </View>
          )}
        />
      )}
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    top: { flexDirection: "row-reverse", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 12 },
    title: { color: colors.text, fontSize: 19, fontFamily: "Cairo_700Bold", flex: 1, textAlign: "right" },
    setRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16 },
    setText: { color: colors.text, fontFamily: "Cairo_600SemiBold", fontSize: 14 },
    empty: { color: colors.muted, textAlign: "center", marginTop: 40, fontFamily: "Cairo_600SemiBold", lineHeight: 24 },
    card: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 8 },
    years: { color: colors.goldText, fontFamily: "Cairo_700Bold", textAlign: "right" },
    img: { width: "100%", height: 220, borderRadius: 12 },
    body: { color: colors.text, fontSize: 15, textAlign: "right", lineHeight: 24, fontFamily: "Cairo_400Regular" },
    actions: { flexDirection: "row-reverse", gap: 20 },
    link: { color: colors.goldText, fontFamily: "Cairo_700Bold" },
  }),
);
