import { usePullRefresh } from "@/lib/pull-refresh";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { errorMessage } from "@/lib/errors";
import { getRemixSettings, respondRemix, setRemixSettings } from "@/lib/remix";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

type Row = {
  id: string;
  post_id: string;
  requester_id: string;
  owner_id: string;
  status: "pending" | "approved" | "declined" | "canceled";
  created_at: string;
};

const STATUS_AR: Record<Row["status"], string> = { pending: "مستني موافقة", approved: "متاح", declined: "مرفوض", canceled: "ملغي" };

/** إعدادات الريميكس: السماح العام، الموافقة التلقائية، والطلبات الواردة والصادرة. */
export default function RemixScreen() {
  useThemeContext();
  const router = useRouter();
  const [uid, setUid] = useState<string | null>(null);
  const [allow, setAllow] = useState(true);
  const [auto, setAuto] = useState(false);
  const [incoming, setIncoming] = useState<Row[]>([]);
  const [outgoing, setOutgoing] = useState<Row[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const id = (await supabase.auth.getUser()).data.user?.id ?? null;
    setUid(id);
    if (!id) {
      setLoading(false);
      return;
    }
    const s = await getRemixSettings().catch(() => ({ allow: true, auto_approve: false }));
    setAllow(s.allow);
    setAuto(s.auto_approve);
    const { data } = await supabase
      .from("remix_requests")
      .select("id, post_id, requester_id, owner_id, status, created_at")
      .or(`owner_id.eq.${id},requester_id.eq.${id}`)
      .order("created_at", { ascending: false })
      .limit(60);
    const rows = (data ?? []) as Row[];
    setIncoming(rows.filter((r) => r.owner_id === id));
    setOutgoing(rows.filter((r) => r.requester_id === id));
    const ids = Array.from(new Set(rows.flatMap((r) => [r.requester_id, r.owner_id]))).filter((x) => x !== id);
    if (ids.length) {
      const { data: profs } = await supabase.from("profiles").select("id, username, display_name").in("id", ids);
      const map: Record<string, string> = {};
      ((profs ?? []) as { id: string; username: string | null; display_name: string | null }[]).forEach((p) => {
        map[p.id] = p.display_name || p.username || "ونس";
      });
      setNames(map);
    }
    setLoading(false);
  }, []);
  const pull = usePullRefresh(() => load());

  useEffect(() => {
    void load();
  }, [load]);

  async function save(nextAllow: boolean, nextAuto: boolean) {
    setAllow(nextAllow);
    setAuto(nextAuto);
    try {
      await setRemixSettings(nextAllow, nextAuto);
    } catch (e) {
      Alert.alert("مش تم", errorMessage(e));
      void load();
    }
  }

  async function respond(r: Row, approve: boolean) {
    setBusy(r.id);
    try {
      await respondRemix(r.id, approve);
      setIncoming((list) => list.map((x) => (x.id === r.id ? { ...x, status: approve ? "approved" : "declined" } : x)));
    } catch (e) {
      Alert.alert("مش تم", errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const pending = incoming.filter((r) => r.status === "pending");

  return (
    <ScreenShell>
      <View style={styles.top}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/(tabs)"))} hitSlop={12} accessibilityLabel="رجوع">
          <Ionicons name="arrow-forward" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>الريميكس</Text>
      </View>
      <ScrollView {...pull} contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }}>
        <Text style={styles.intro}>
          الريميكس بيعمل فيديو جديد فيه الأصل جنب كليبك انت، وباسم صاحب الأصل كريدت. مفيش ريميكس من غير موافقتك، إلا لو فعّلت الموافقة التلقائية.
        </Text>

        <View style={styles.card}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>اسمح بالريميكس لمحتواي</Text>
              <Text style={styles.hint}>لما تقفلها، زر الريميكس بيتقفل عند كل الناس على كل فيديوهاتك.</Text>
            </View>
            <Switch value={allow} onValueChange={(v) => void save(v, v ? auto : false)} trackColor={{ true: colors.gold, false: colors.border }} thumbColor={allow ? colors.ink : colors.text} />
          </View>
          <View style={[styles.row, styles.sub, !allow && { opacity: 0.45 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>موافقة تلقائية</Text>
              <Text style={styles.hint}>أي حد يطلب ريميكس ياخد موافقة فورية، ويوصلك إشعار بإنه عمله.</Text>
            </View>
            <Switch value={auto} disabled={!allow} onValueChange={(v) => void save(allow, v)} trackColor={{ true: colors.gold, false: colors.border }} thumbColor={auto ? colors.ink : colors.text} />
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.row}>
            <Ionicons name="options-outline" size={18} color={colors.goldText} />
            <Text style={[styles.label, { flex: 1 }]}>استثناء لفيديو واحد</Text>
          </View>
          <Text style={styles.hint}>من قائمة الفيديو (⋯) → إعدادات الريميكس جوه خيارات المنشور، تقدر تسمح أو تمنع فيديو معيّن لوحده.</Text>
        </View>

        <Text style={styles.sec}>طلبات مستنية ({pending.length})</Text>
        {loading && <ActivityIndicator color={colors.gold} />}
        {!loading && pending.length === 0 && <Text style={styles.empty}>مفيش طلبات مستنية.</Text>}
        {pending.map((r) => (
          <View key={r.id} style={styles.card}>
            <View style={styles.row}>
              <Ionicons name="git-compare-outline" size={18} color={colors.goldText} />
              <Text style={[styles.label, { flex: 1 }]} numberOfLines={1}>{names[r.requester_id] ?? "مستخدم"}</Text>
            </View>
            <Text style={styles.hint}>عايز يعمل ريميكس لفيديو من فيديوهاتك.</Text>
            <View style={styles.actions}>
              <Pressable style={styles.primaryBtn} disabled={busy === r.id} onPress={() => void respond(r, true)} accessibilityLabel="موافقة">
                {busy === r.id ? <ActivityIndicator size="small" color={colors.ink} /> : <Ionicons name="checkmark" size={16} color={colors.ink} />}
                <Text style={styles.primaryText}>موافق</Text>
              </Pressable>
              <Pressable style={styles.ghostBtn} disabled={busy === r.id} onPress={() => void respond(r, false)} accessibilityLabel="رفض">
                <Text style={styles.ghostText}>رفض</Text>
              </Pressable>
              <Pressable style={styles.ghostBtn} onPress={() => router.push(`/post/${r.post_id}` as never)} accessibilityLabel="شوف الفيديو">
                <Text style={styles.ghostText}>الفيديو</Text>
              </Pressable>
            </View>
          </View>
        ))}

        <Text style={styles.sec}>طلباتي اللي بعتها ({outgoing.length})</Text>
        {!loading && outgoing.length === 0 && <Text style={styles.empty}>مفيش طلبات بعتها.</Text>}
        {outgoing.map((r) => (
          <View key={r.id} style={[styles.card, styles.rowBetween]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label} numberOfLines={1}>فيديو {names[r.owner_id] ?? ""}</Text>
              <Text style={styles.hint}>{new Date(r.created_at).toLocaleDateString("ar-EG-u-nu-latn")}</Text>
            </View>
            <Text style={[styles.status, r.status === "approved" && { color: colors.green }, r.status === "declined" && { color: colors.red }]}>{STATUS_AR[r.status]}</Text>
          </View>
        ))}
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    top: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6 },
    title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_700Bold", fontWeight: "bold", flex: 1, textAlign: "right" },
    intro: { color: colors.muted, fontSize: 12.5, lineHeight: 20, textAlign: "right", fontFamily: "Cairo_400Regular" },
    card: { backgroundColor: colors.surface, borderRadius: 18, padding: 14, gap: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    row: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
    rowBetween: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 10 },
    sub: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 10 },
    label: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold", textAlign: "right" },
    hint: { color: colors.muted, fontSize: 11.5, lineHeight: 18, textAlign: "right", fontFamily: "Cairo_400Regular" },
    sec: { color: colors.goldText, fontSize: 12.5, fontFamily: "Cairo_700Bold", textAlign: "right", marginTop: 6 },
    empty: { color: colors.muted, fontSize: 12, textAlign: "right", paddingVertical: 6 },
    actions: { flexDirection: "row-reverse", gap: 8, marginTop: 4 },
    primaryBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 6, backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9, minWidth: 92, justifyContent: "center" },
    primaryText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontSize: 13 },
    ghostBtn: { alignItems: "center", justifyContent: "center", borderRadius: 999, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 9 },
    ghostText: { color: colors.text, fontFamily: "Cairo_600SemiBold", fontSize: 12.5 },
    status: { color: colors.muted, fontSize: 12, fontFamily: "Cairo_700Bold" },
  })
);
