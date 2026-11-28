import { usePullRefresh } from "@/lib/pull-refresh";
import React, { useCallback, useEffect, useState } from "react";
import { SectionTitle } from "@/components/premium-ui";
import { ActivityIndicator, Alert, TextInput, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { loadAppConfig } from "@/lib/app-config";
import { myEarnings, myId, type EarningRow } from "@/lib/social";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

/**
 * نظام الربح — نقاط ونس:
 * المستخدم بيبعت هدية (1 · 5 · 10 · 25 · 50 · 100) لأي منشئ، والهدية بتتسجل في `gifts`
 * والرصيد بيتحسب تلقائيًا في `creator_earnings` (1 نقطة = 0.05 جنيه).
 * مفيش أرقام وهمية: كل صف هنا متسجل فعليًا بقاعدة البيانات.
 */
export default function EarningsScreen() {
  useThemeContext();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<EarningRow[]>([]);
  const [total, setTotal] = useState(0);
  const [minEgp, setMinEgp] = useState(200);
  const [withdrawals, setWithdrawals] = useState<{ id: string; amount: number; status: string; created_at: string }[]>([]);
  const [method, setMethod] = useState("");
  const [sending, setSending] = useState(false);
  useEffect(() => { void loadAppConfig().then((c) => setMinEgp(c.withdrawMinEgp)); }, []);
  async function requestWithdraw() {
    if (total < minEgp) return;
    if (method.trim().length < 5) { Alert.alert("بيانات التحويل", "اكتب وسيلة التحويل (محفظة/حساب) ورقمها."); return; }
    setSending(true);
    try {
      const uid = await myId();
      if (!uid) return;
      const { error } = await supabase.rpc("request_withdrawal", { p_details: method.trim() });
      if (error) {
        const m = error.message ?? "";
        Alert.alert("ماتبعتش", m.includes("pending_exists") ? "عندك طلب سحب لسه تحت المراجعة." : m.includes("below_minimum") ? `الحد الأدنى ${minEgp} جنيه.` : "جرّب تاني بعد شوية.");
        return;
      }
      Alert.alert("اتبعت الطلب", "هنراجع بياناتك ونحوّل الرصيد قريب.");
      setMethod("");
    } catch { Alert.alert("ماتبعتش", "جرّب تاني بعد شوية."); } finally { setSending(false); }
  }

  const load = useCallback(async () => {
    try {
      const uid = await myId();
      if (!uid) return;
      const money = await myEarnings(uid);
      setRows(money.rows);
      const { data: avail } = await supabase.rpc("withdraw_available");
      setTotal(avail != null ? Number(avail) : money.total);
      const { data: wr } = await supabase.from("withdraw_requests").select("id, amount, status, created_at").order("created_at", { ascending: false }).limit(10);
      setWithdrawals((wr ?? []) as { id: string; amount: number; status: string; created_at: string }[]);
    } finally {
      setLoading(false);
    }
  }, []);
  const pull = usePullRefresh(() => load());

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ScreenShell>
      <View style={styles.topBar}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/(tabs)/profile"))} hitSlop={10}>
          <Ionicons name="arrow-forward" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>نظام الربح ونقاط ونس</Text>
      </View>
      <ScrollView {...pull} contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>رصيدك الحالي</Text>
          <Text style={styles.balance}>{total.toFixed(2)} <Text style={styles.currency}>جنيه</Text></Text>
          <Text style={styles.balanceHint}>بيتحسب من الهدايا اللي وصلك · 1 نقطة ونس = 0.05 جنيه</Text>
        </View>
        <View style={styles.howCard}>
          <Text style={styles.howTitle}>إزاي بتكسب؟</Text>
          <Text style={styles.howLine}>• حد يبعتلك هدية على منشورك أو على ركنك (1 · 5 · 10 · 25 · 50 · 100 نقطة).</Text>
          <Text style={styles.howLine}>• كل هدية بتتسجل فورًا في حسابك — من غير تأخير.</Text>
          <Text style={styles.howLine}>• أقل مبلغ للسحب {minEgp} جنيه، والتحويل بيتم بعد التحقق من بياناتك.</Text>
        </View>
        <View style={styles.howCard}>
          <Text style={styles.howTitle}>اسحب رصيدك</Text>
          {total < minEgp ? (
            <Text style={styles.howLine}>باقي {(minEgp - total).toFixed(2)} جنيه ويفتح السحب.</Text>
          ) : (
            <>
              <TextInput value={method} onChangeText={setMethod} placeholder="وسيلة التحويل ورقمها (مثلاً محفظة 01xxxxxxxxx)" placeholderTextColor={colors.muted} style={{ backgroundColor: colors.surface2, borderRadius: 16, padding: 12, color: colors.text, textAlign: "right", borderWidth: 1, borderColor: colors.border }} />
              <Pressable onPress={requestWithdraw} disabled={sending} style={{ backgroundColor: colors.gold, minHeight: 48, borderRadius: 999, alignItems: "center", justifyContent: "center", opacity: sending ? 0.5 : 1 }}>
                <Text style={{ color: colors.ink, fontFamily: "Cairo_700Bold" }}>اطلب سحب {total.toFixed(2)} جنيه</Text>
              </Pressable>
            </>
          )}
        </View>
        {withdrawals.length > 0 && (
          <View style={styles.howCard}>
            <Text style={styles.howTitle}>طلبات السحب</Text>
            {withdrawals.map((w) => (
              <Text key={w.id} style={styles.howLine}>• {Number(w.amount).toFixed(2)} جنيه — {({ pending: "تحت المراجعة", approved: "اتوافق عليه", paid: "اتحوّل", rejected: "مرفوض" } as Record<string, string>)[w.status] ?? w.status}</Text>
            ))}
          </View>
        )}
        <SectionTitle icon="chart" title="سجل الأرباح" />
        {loading && <ActivityIndicator color={colors.goldText} />}
        {!loading && rows.length === 0 && (
          <Text style={styles.empty}>لسه مفيش أرباح — أول هدية توصلك هتظهر هنا فورًا.</Text>
        )}
        {rows.map((r) => (
          <View key={r.id} style={styles.row}>
            <Ionicons name="gift-outline" size={18} color={colors.goldText} />
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{r.note ?? "هدية ونس"}</Text>
              <Text style={styles.rowMeta}>{new Date(r.created_at).toLocaleString("ar-EG-u-nu-latn")}</Text>
            </View>
            <Text style={styles.amount}>+{Number(r.amount).toFixed(2)}</Text>
          </View>
        ))}
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    title: { color: colors.text, fontSize: 18, fontFamily: "Cairo_900Black", fontWeight: "900" },
    balanceCard: { backgroundColor: colors.goldSoft, borderRadius: 24, padding: 18, gap: 4, borderWidth: 1, borderColor: colors.gold },
    balanceLabel: { color: colors.goldText, fontSize: 12, textAlign: "right" },
    balance: { color: colors.text, fontSize: 30, fontFamily: "Cairo_900Black", fontWeight: "900", textAlign: "right" },
    currency: { fontSize: 15, color: colors.muted },
    balanceHint: { color: colors.muted, fontSize: 11, textAlign: "right" },
    howCard: { backgroundColor: colors.surface, borderRadius: 24, padding: 14, gap: 6, borderWidth: 1, borderColor: colors.border },
    howTitle: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    howLine: { color: colors.muted, fontSize: 12, textAlign: "right", lineHeight: 19 },
    section: { color: colors.muted, fontSize: 12, textAlign: "right", marginTop: 6 },
    row: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: colors.surface, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: colors.border },
    rowTitle: { color: colors.text, fontSize: 13, textAlign: "right" },
    rowMeta: { color: colors.muted, fontSize: 10.5, textAlign: "right", marginTop: 2 },
    amount: { color: colors.green, fontSize: 14, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    empty: { color: colors.muted, fontSize: 12, textAlign: "center", marginTop: 14 },
  }),
);
