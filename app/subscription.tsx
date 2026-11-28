import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { ScreenShell } from "@/components/wanas-ui";
import { VerificationBadge } from "@/components/verification-badge";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";

type Sub = { id: string; user_id: string; plan: "monthly" | "yearly"; status: string; created_at: string; ends_at: string | null };
const PLANS: { key: "monthly" | "yearly"; name: string; sub: string }[] = [
  { key: "monthly", name: "اشتراك شهري", sub: "30 يوم · الألوان الأساسية الستة" },
  { key: "yearly", name: "اشتراك سنوي", sub: "365 يوم · الألوان الأساسية الستة" },
];
const ST: Record<string, string> = { pending: "تحت المراجعة", active: "شغّال", rejected: "اترفض", expired: "خلص" };

/** اشتراك ونس: طلب + موافقة المالك. مفيش معالجة دفع داخل التطبيق؛ التحويل يدوي ويأكّده المالك. */
export default function SubscriptionScreen() {
  const [plan, setPlan] = useState<"monthly" | "yearly">("monthly");
  const [mine, setMine] = useState<Sub[]>([]);
  const [queue, setQueue] = useState<Sub[]>([]);
  const [owner, setOwner] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [uid, setUid] = useState<string | null>(null);

  const load = useCallback(async () => {
    const id = (await supabase.auth.getUser()).data.user?.id ?? null;
    setUid(id);
    if (!id) return;
    const { data: o } = await supabase.rpc("is_owner_admin", { p_uid: id });
    setOwner(o === true);
    const { data } = await supabase.from("subscriptions").select("id,user_id,plan,status,created_at,ends_at").order("created_at", { ascending: false }).limit(50);
    const all = (data ?? []) as Sub[];
    setMine(all.filter((s) => s.user_id === id));
    setQueue(o === true ? all.filter((s) => s.status === "pending") : []);
  }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);

  const pending = mine.some((s) => s.status === "pending");
  async function request() {
    if (!uid || pending) return;
    setBusy(true); setMsg(null);
    const { error } = await supabase.from("subscriptions").insert({ user_id: uid, plan, status: "pending" });
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    setMsg("طلبك اتبعت. صاحب ونس هيأكّد التحويل ويفعّل الألوان.");
    void load();
  }
  async function decide(id: string, ok: boolean) {
    const { error } = await supabase.rpc("decide_subscription", { p_id: id, p_approve: ok });
    if (error) setMsg(error.message); else void load();
  }

  return (
    <ScreenShell>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <Text style={s.title}>اشتراك ونس</Text>
        <Text style={s.sub}>الاشتراك بيفتح الألوان الأساسية الستة للشارة. باقي الألوان متاحة للجميع.</Text>
        <View style={[s.card, { flexDirection: "row-reverse", flexWrap: "wrap", justifyContent: "space-around" }]}>
          {(["red", "orange", "green", "blue", "yellow", "purple"] as const).map((t) => <VerificationBadge key={t} tone={t} size={40} />)}
        </View>
        {PLANS.map((p) => (
          <Pressable key={p.key} onPress={() => setPlan(p.key)} style={[s.card, plan === p.key && { borderColor: colors.gold, borderWidth: 2 }]}>
            <Text style={s.name}>{p.name}</Text>
            <Text style={s.sub}>{p.sub}</Text>
          </Pressable>
        ))}
        <View style={s.card}>
          <Text style={s.name}>طريقة الدفع</Text>
          <Text style={s.sub}>تحويل يدوي: ابعت الطلب وصاحب ونس هيتواصل معاك بتفاصيل التحويل ويأكّده. مفيش بيانات بطاقة بتتدخل في التطبيق.</Text>
        </View>
        <Pressable onPress={() => void request()} disabled={busy || pending} style={[s.btn, (busy || pending) && { opacity: 0.6 }]}>
          {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={s.btnText}>{pending ? "طلبك تحت المراجعة" : "ابعت طلب الاشتراك"}</Text>}
        </Pressable>
        {msg && <Text style={s.sub}>{msg}</Text>}
        {mine.length > 0 && <Text style={s.name}>طلباتي</Text>}
        {mine.map((m) => (
          <View key={m.id} style={s.card}>
            <Text style={s.sub}>{m.plan === "yearly" ? "سنوي" : "شهري"} · {ST[m.status] ?? m.status}{m.ends_at && m.status === "active" ? ` · لحد ${new Date(m.ends_at).toLocaleDateString("ar-EG-u-nu-latn")}` : ""}</Text>
          </View>
        ))}
        {owner && queue.length > 0 && <Text style={s.name}>طلبات الاشتراك (للمالك)</Text>}
        {owner && queue.map((q) => (
          <View key={q.id} style={s.card}>
            <Text style={s.sub}>{q.plan === "yearly" ? "سنوي" : "شهري"} · {q.user_id.slice(0, 8)}</Text>
            <View style={{ flexDirection: "row-reverse", gap: 8, marginTop: 8 }}>
              <Pressable onPress={() => void decide(q.id, true)} style={[s.btn, { flex: 1, marginTop: 0 }]}><Text style={s.btnText}>وافق وفعّل</Text></Pressable>
              <Pressable onPress={() => void decide(q.id, false)} style={[s.btn, { flex: 1, marginTop: 0, backgroundColor: colors.surface }]}><Text style={[s.btnText, { color: colors.text }]}>ارفض</Text></Pressable>
            </View>
          </View>
        ))}
      </ScrollView>
    </ScreenShell>
  );
}
const s = themedStyles(() => StyleSheet.create({
  title: { color: colors.text, fontSize: 22, fontFamily: "Cairo_700Bold", textAlign: "right" },
  name: { color: colors.text, fontSize: 15, fontFamily: "Cairo_700Bold", textAlign: "right" },
  sub: { color: colors.muted, fontSize: 13, fontFamily: "Cairo_400Regular", textAlign: "right" },
  card: { backgroundColor: colors.surface, borderRadius: 16, padding: 14, gap: 4, borderWidth: 1, borderColor: colors.border },
  btn: { backgroundColor: colors.gold, borderRadius: 999, minHeight: 48, alignItems: "center", justifyContent: "center", marginTop: 4 },
  btnText: { color: colors.ink, fontSize: 14, fontFamily: "Cairo_700Bold" },
}));
