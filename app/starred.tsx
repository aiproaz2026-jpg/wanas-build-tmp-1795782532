import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Pressable } from "@/components/sound-pressable";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { tr } from "@/lib/i18n-runtime";
import { useResync } from "@/lib/resync";
import { themedStyles } from "@/lib/theme-runtime";
import { showSnack } from "@/lib/dialog";
import { getDms } from "@/lib/dm-gw";

type Row = { id: string; peer: string; peerName: string; mine: boolean; body: string; mediaType: string | null; at: string };
const FWD = "↪ ";
const KIND: Record<string, string> = { audio: "رسالة صوتية", video: "فيديو", sticker: "ستيكر", file: "ملف", location: "موقع على الخريطة", contact: "جهة اتصال", poll: "استفتاء" };

export default function StarredScreen() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data: auth } = await supabase.auth.getUser();
      const me = auth.user?.id;
      if (!me) return;
      const { data: st, error } = await supabase.from("starred_messages").select("message_id, created_at").eq("user_id", me).order("created_at", { ascending: false }).limit(300);
      if (error) throw error;
      const ids = ((st ?? []) as { message_id: string }[]).map((r) => r.message_id);
      if (!ids.length) { setRows([]); setFailed(false); return; }
      const { data: dms } = await supabase.from("direct_messages").select("id, sender_id, recipient_id, body, media_type, created_at").in("id", ids).is("deleted_at", null);
      const gwDms = await getDms(ids);
      const have = new Set((dms ?? []).map((d) => d.id));
      const list = [...(dms ?? []), ...(gwDms.data?.messages ?? []).filter((d) => !have.has(d.id) && !d.deleted_at)] as { id: string; sender_id: string; recipient_id: string; body: string | null; media_type: string | null; created_at: string }[];
      const peers = Array.from(new Set(list.map((d) => (d.sender_id === me ? d.recipient_id : d.sender_id))));
      const { data: profs } = await supabase.from("profiles").select("id, username, display_name").in("id", peers);
      const names = new Map(((profs ?? []) as { id: string; username: string; display_name: string | null }[]).map((p) => [p.id, p.display_name || p.username]));
      const order = new Map(ids.map((id, i) => [id, i]));
      setRows(list.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)).map((d) => {
        const peer = d.sender_id === me ? d.recipient_id : d.sender_id;
        return { id: d.id, peer, peerName: names.get(peer) ?? "", mine: d.sender_id === me, body: (d.body ?? "").startsWith(FWD) ? (d.body ?? "").slice(FWD.length) : d.body ?? "", mediaType: d.media_type, at: d.created_at };
      }));
      setFailed(false);
    } catch { setFailed(true); setRows((cur) => cur ?? []); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useResync(load, 0);

  async function unstar(id: string) {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return;
    setRows((cur) => (cur ?? []).filter((r) => r.id !== id));
    const { error } = await supabase.from("starred_messages").delete().eq("user_id", auth.user.id).eq("message_id", id);
    if (error) { showSnack(tr("تعذّر شيل التمييز")); void load(); }
  }

  return (
    <ScreenShell>
      <View style={s.top}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel={tr("رجوع")}>
          <Ionicons name="arrow-forward" size={24} color={colors.text} />
        </Pressable>
        <Text style={s.title}>{tr("رسائل مميزة")}</Text>
      </View>
      {rows === null ? <ActivityIndicator color={colors.goldText} style={{ marginTop: 40 }} /> : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.id}
          contentContainerStyle={{ padding: 14, gap: 10, paddingBottom: 40 }}
          ListEmptyComponent={
            <View style={s.empty}>
              <Ionicons name="star-outline" size={34} color={colors.muted} />
              <Text style={s.emptyText}>{failed ? tr("تعذّر التحميل، اسحب وجرّب تاني") : tr("لسه ما مميزتش أي رسالة. اضغط مطولًا على رسالة واختار «رسالة مميزة».")}</Text>
              {failed ? <Pressable onPress={() => void load()} style={s.retry}><Text style={s.retryText}>{tr("حاول تاني")}</Text></Pressable> : null}
            </View>
          }
          renderItem={({ item }) => (
            <Pressable style={s.card} onPress={() => router.push({ pathname: "/chat/[id]", params: { id: item.peer, name: item.peerName } } as never)}>
              <View style={{ flex: 1 }}>
                <View style={s.head}>
                  <Text style={s.who}>{item.mine ? `${tr("أنت")} ← ${item.peerName}` : item.peerName}</Text>
                  <Text style={s.time}>{new Date(item.at).toLocaleDateString()}</Text>
                </View>
                <Text style={s.body} numberOfLines={3}>{item.body && item.mediaType !== "audio" && item.mediaType !== "sticker" ? item.body : tr(KIND[item.mediaType ?? ""] ?? "مرفق")}</Text>
              </View>
              <Pressable onPress={() => void unstar(item.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr("شيل التمييز")}>
                <Ionicons name="star" size={20} color={colors.gold} />
              </Pressable>
            </Pressable>
          )}
        />
      )}
    </ScreenShell>
  );
}

const s = themedStyles(() => StyleSheet.create({
  top: { flexDirection: "row-reverse", alignItems: "center", gap: 12, padding: 16 },
  title: { color: colors.text, fontSize: 22, fontFamily: "Cairo_900Black" },
  card: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: colors.border },
  head: { flexDirection: "row-reverse", justifyContent: "space-between", marginBottom: 4 },
  who: { color: colors.goldText, fontSize: 12.5, fontFamily: "Cairo_700Bold" },
  time: { color: colors.muted, fontSize: 11 },
  body: { color: colors.text, fontSize: 14, lineHeight: 22, textAlign: "right" },
  empty: { alignItems: "center", gap: 10, paddingTop: 70, paddingHorizontal: 30 },
  emptyText: { color: colors.muted, fontSize: 13.5, textAlign: "center", lineHeight: 22 },
  retry: { backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 22, paddingVertical: 10 },
  retryText: { color: colors.ink, fontFamily: "Cairo_700Bold" },
}));
