import React, { useCallback, useEffect, useState } from "react";
import { SectionTitle } from "@/components/premium-ui";
import { IText } from "@/components/app-icon";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { VerificationBadge } from "@/components/verification-badge";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { TONE_LABELS, getProfile, type PublicProfile } from "@/lib/social";
import { BADGE_LABELS, type VerificationTone } from "@/components/verification-badge";

const TYPES: [VerificationTone, string, string][] = [
  ["red", "التوثيق الأحمر", "شخصيات عامة / حسابات رسمية"],
  ["orange", "التوثيق البرتقالي", "فئة توثيق بمعايير محددة"],
  ["green", "التوثيق الأخضر", "فئة موثّقة حسب نظام ونس"],
  ["blue", "التوثيق الأزرق", "هوية مؤكدة — تحقق من الهوية"],
  ["yellow", "التوثيق الأصفر", "حسابات مميزة"],
  ["purple", "التوثيق البنفسجي", "فئة خاصة"],
];
const GROUPS: [string, VerificationTone[]][] = [
  ["الألوان الأساسية", ["red", "orange", "green", "blue", "yellow", "purple"]],
  ["الألوان الناعمة", ["pink", "sky", "mint", "rose", "white", "black"]],
  ["الألوان الترابية والهادئة", ["tan", "teal", "olive"]],
];
import { useThemeContext } from "@/lib/theme-provider";
import { themedStyles } from "@/lib/theme-runtime";

import { friendlyError } from "@/lib/error-text";
type RequestRow = { id: string; status: string; created_at: string; reason: string | null };

/**
 * التوثيق وشارات ونس — الشارات الستة بتتحط من فريق المراجعة فقط،
 * والمستخدم بيبعت طلب بسبب واضح ورابط نشاط، وبيقدر يشوف حالة طلباته.
 */
export default function VerificationScreen() {
  const insets = useSafeAreaInsets();
  useThemeContext();
  const router = useRouter();
  const [uid, setUid] = useState<string | null>(null);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [reason, setReason] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data: auth } = await supabase.auth.getUser();
    const id = auth.user?.id ?? null;
    setUid(id);
    if (!id) {
      setLoading(false);
      return;
    }
    const [p, rows] = await Promise.all([
      getProfile(id),
      supabase.from("verification_requests").select("id, status, created_at, reason").eq("user_id", id).order("created_at", { ascending: false }).limit(10),
    ]);
    setProfile(p);
    setRequests((rows.data ?? []) as RequestRow[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const PRIMARY = ["red", "orange", "green", "blue", "yellow", "purple"];
  const [isOwner, setIsOwner] = useState(false);
  const [founding, setFounding] = useState<{ seq: number; claimed_at: string | null } | null>(null);
  useEffect(() => {
    void (async () => {
      const uid = (await supabase.auth.getUser()).data.user?.id;
      if (!uid) return;
      const { data } = await supabase.rpc("has_paid_tier", { p_uid: uid });
      setIsOwner(data === true);
      const f = await supabase.from("founding_members").select("seq,claimed_at").eq("user_id", uid).maybeSingle();
      if (f.data) setFounding(f.data as { seq: number; claimed_at: string | null });
    })();
  }, []);
  const [selTone, setSelTone] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  async function applyTone() {
    if (!selTone || applying) return;
    setApplying(true); setError(null);
    const ok = await pickTone(selTone);
    setApplying(false);
    if (ok) setSelTone(null);
    setConfirmed(ok);
  }
  const [confirmed, setConfirmed] = useState(false);

  /** الشارات المتاحة للعرض: المالك كل حاجة، أول 100 التسعة بتاعتهم، الباقي بعد التوثيق. */
  function toneAllowed(t: string) {
    if (isOwner) return true;
    if (PRIMARY.includes(t)) return false;
    if (founding) return true;
    return !!profile?.is_verified;
  }

  /** الحكم النهائي على السيرفر (set_my_badge_tone) — الواجهة بتعرض وتنفّذ بس. */
  async function pickTone(t: string): Promise<boolean> {
    const { error: err } = await supabase.rpc("set_my_badge_tone", { p_tone: t });
    if (err) { setError(friendlyError(err)); return false; }
    setProfile((p) => (p ? { ...p, is_verified: true, verification_tone: t as VerificationTone } : p));
    if (founding && !founding.claimed_at) setFounding({ ...founding, claimed_at: new Date().toISOString() });
    return true;
  }

  const pending = requests.some((r) => r.status === "pending");

  async function send() {
    if (!uid) return;
    if (reason.trim().length < 20) {
      setError("اكتب سبب واضح (20 حرف على الأقل) عشان المراجعة.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { error: err } = await supabase
        .from("verification_requests")
        .insert({ user_id: uid, reason: reason.trim(), link_url: link.trim() || null });
      if (err) throw err;
      setSent(true);
      setReason("");
      setLink("");
      await load();
    } catch (e) {
      setError(friendlyError(e, "مقدرناش نبعت الطلب"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScreenShell>
      <View style={styles.topBar}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/guide"))} hitSlop={10}>
          <Ionicons name="chevron-forward" size={22} color={colors.text} />
        </Pressable>
        <Text style={styles.topTitle}>التوثيق وشارات ونس</Text>
        <View style={{ width: 22 }} />
      </View>
      {loading ? (
        <ActivityIndicator color={colors.gold} style={{ marginTop: 40 }} />
      ) : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 12) + 96 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <View style={styles.statusRow}>
              {profile?.is_verified ? <VerificationBadge tone={profile.verification_tone ?? "yellow"} size={26} /> : <Ionicons name="shield-outline" size={26} color={colors.muted} />}
              <View style={{ flex: 1 }}>
                <Text style={styles.statusTitle}>
                  {profile?.is_verified ? `ركنك موثّق · ${TONE_LABELS[profile.verification_tone ?? "yellow"] ?? "شارة ذهبية"}` : "ركنك لسه مش موثّق"}
                </Text>
                <Text style={styles.statusSub}>
                  {pending ? "طلبك تحت المراجعة — هنرد عليك بأول قرار." : "الشارة بتتحط بعد المراجعة فقط، ومفيش حد يقدر يزوّرها من التطبيق."}
                </Text>
              </View>
            </View>
          </View>

          <SectionTitle icon="shield" title="أنواع التوثيق" />
          <Text style={styles.label}>مجاني لكل المستخدمين · الشكل مطابق للتصميم المعتمد</Text>
          <View style={[styles.card, { flexDirection: "row-reverse", flexWrap: "wrap", justifyContent: "space-between", rowGap: 14 }]}>
            {TYPES.map(([t, name, sub]) => (
              <View key={t} style={{ width: "46%", alignItems: "center", gap: 4 }}>
                <VerificationBadge tone={t} size={56} />
                <Text style={styles.typeName}>{name}</Text>
                <Text style={styles.toneText}>{sub}</Text>
              </View>
            ))}
          </View>

          {founding && !founding.claimed_at && !profile?.is_verified && (
            <View style={styles.card}>
              <Text style={styles.groupTitle}>إنت من أول 100 مستخدم · رقمك #{founding.seq}</Text>
              <Text style={styles.label}>اختار لون من الألوان المتاحة ليك تحت وشارتك تتفعّل فورًا، وتقدر تغيّرها بعد كده في أي وقت.</Text>
            </View>
          )}
          {!isOwner && <Pressable onPress={() => router.push("/subscription" as never)} style={styles.card}>
            <Text style={styles.groupTitle}>اشتراك ونس · افتح الألوان الأساسية الستة</Text>
            <Text style={styles.label}>اطلب الاشتراك وصاحب ونس بيفعّله بعد تأكيد التحويل.</Text>
          </Pressable>}
          <SectionTitle icon="star" title="ألوان الشارات" />
          <Text style={styles.label}>
            {isOwner
              ? "إنت مالك ونس: تقدر تغيّر لأي شارة من الستة في أي وقت، من غير موافقة."
              : founding
                ? "إنت من أول 100: تقدر تتنقّل بين الألوان المتاحة ليك في أي وقت."
                : profile?.is_verified
                  ? "اضغط على لون عشان تغيّر لون شارتك."
                  : "الشكل النهائي: الختم المتعرج المجسّم بعلامة صح بيضاء وحدود داكنة"}
          </Text>
          {GROUPS.map(([title, tones]) => (
            <View key={title} style={styles.card}>
              <Text style={styles.groupTitle}>{title}{title === "الألوان الأساسية" && !isOwner ? "  (للمالك والفئة المدفوعة)" : ""}</Text>
              <View style={{ flexDirection: "row-reverse", flexWrap: "wrap", rowGap: 12 }}>
                {tones.map((t) => (
                  <Pressable
                    key={t}
                    disabled={!toneAllowed(t)}
                    onPress={() => { setError(null); setConfirmed(false); setSelTone(t); }}
                    style={{ width: "33.33%", alignItems: "center", gap: 4, opacity: !toneAllowed(t) ? 0.35 : profile?.is_verified && profile.verification_tone !== t ? 0.7 : 1 }}
                  >
                    <View style={selTone === t ? { borderWidth: 2, borderColor: colors.gold, borderRadius: 22, padding: 4 } : { padding: 6 }}><VerificationBadge tone={t} size={36} /></View>
                    <Text style={[styles.toneText, (selTone ?? profile?.verification_tone) === t && { color: colors.goldText }]}>{BADGE_LABELS[t as keyof typeof BADGE_LABELS]}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ))}

          {sent && (
            <View style={styles.success}>
              <Ionicons name="checkmark-circle" size={18} color={colors.green} />
              <Text style={styles.successText}>وصل طلبك هيراجعه الفريق وهنبلغك بالقرار.</Text>
            </View>
          )}

          {!profile?.is_verified && <SectionTitle icon="check" title="اطلب التوثيق" />}
          {!profile?.is_verified && (
          <View style={styles.card}>
            <Text style={styles.label}>ليه محتاج التوثيق؟</Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              maxLength={500}
              placeholder="مثال: منشئ محتوى معروف ولديّ حضور جماهيري موثّق…"
              placeholderTextColor={colors.muted}
              multiline
              style={[styles.input, { minHeight: 90, textAlignVertical: "top" }]}
            />
            <Text style={{ color: reason.trim().length < 20 ? colors.muted : colors.goldText, fontSize: 11, textAlign: "left" }}>{reason.length}/500</Text>
            <Text style={styles.label}>رابط يوضح نشاطك (اختياري)</Text>
            <TextInput
              value={link}
              onChangeText={setLink}
              placeholder="https://"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              style={styles.input}
            />
            {!!error && <Text style={styles.error}>{error}</Text>}
            <Pressable style={[styles.primary, busy && { opacity: 0.6 }]} onPress={send} disabled={busy || pending}>
              {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.primaryText}>{pending ? "طلبك تحت المراجعة" : "ابعت الطلب"}</Text>}
            </Pressable>
          </View>
          )}

          <SectionTitle icon="doc" title="طلباتي" />
          {requests.length === 0 ? (
            <Text style={styles.empty}>مفيش طلبات لسه.</Text>
          ) : (
            requests.map((r) => (
              <View key={r.id} style={styles.requestRow}>
                <Ionicons
                  name={r.status === "approved" ? "checkmark-circle" : r.status === "rejected" ? "close-circle" : "time-outline"}
                  size={18}
                  color={r.status === "approved" ? colors.green : r.status === "rejected" ? colors.red : colors.goldText}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.requestTitle}>
                    {r.status === "approved" ? "تمت الموافقة" : r.status === "rejected" ? "مرفوض" : "تحت المراجعة"}
                  </Text>
                  <Text style={styles.requestSub} numberOfLines={2}>
                    {r.reason ?? "—"}
                  </Text>
                </View>
                <Text style={styles.requestDate}>{new Date(r.created_at).toLocaleDateString("ar-EG-u-nu-latn")}</Text>
              </View>
            ))
          )}
        </ScrollView>
      )}
      {!loading && (
        <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 10) + 6, backgroundColor: colors.background, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border }}>
          {!!error && <Text style={styles.error}>{error}</Text>}
          {confirmed && !error && <Text style={{ color: colors.green, textAlign: "center", fontFamily: "Cairo_700Bold", marginBottom: 6 }}>اتفعّلت شارتك</Text>}
          <Pressable
            style={[styles.primary, (!selTone || applying) && { opacity: 0.5 }]}
            disabled={!selTone || applying}
            onPress={() => void applyTone()}
            accessibilityLabel="تأكيد الاختيار"
          >
            {applying ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.primaryText}>{selTone ? "تأكيد الاختيار" : "اختار لون الشارة الأول"}</Text>}
          </Pressable>
        </View>
      )}
    </ScreenShell>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  topBar: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4, paddingVertical: 8 },
  topTitle: { color: colors.text, fontSize: 17, fontFamily: "Cairo_700Bold" },
  card: { backgroundColor: colors.surface, borderRadius: 24, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 10 },
  statusRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  statusTitle: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold", textAlign: "right" },
  statusSub: { color: colors.muted, fontSize: 11, textAlign: "right", lineHeight: 18, marginTop: 2 },
  toneRow: { flexDirection: "row-reverse", justifyContent: "space-between", paddingTop: 6 },
  typeName: { color: colors.text, fontSize: 12, fontFamily: "Cairo_700Bold" },
  groupTitle: { color: colors.goldText, fontSize: 12, textAlign: "right", fontFamily: "Cairo_700Bold" },
  toneText: { color: colors.muted, fontSize: 10 },
  section: { color: colors.text, fontSize: 15, fontFamily: "Cairo_700Bold", textAlign: "right", marginTop: 6 },
  label: { color: colors.muted, fontSize: 12, textAlign: "right" },
  input: { backgroundColor: colors.background, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 12, color: colors.text, textAlign: "right" },
  primary: { backgroundColor: colors.gold, borderRadius: 999, minHeight: 48, alignItems: "center", justifyContent: "center", marginTop: 4 },
  primaryText: { color: colors.ink, fontSize: 14, fontFamily: "Cairo_700Bold" },
  error: { color: colors.red, fontSize: 12, textAlign: "right" },
  success: { flexDirection: "row-reverse", alignItems: "center", gap: 8, backgroundColor: colors.surface, borderRadius: 12, padding: 10, borderWidth: 1, borderColor: colors.border },
  successText: { color: colors.text, fontSize: 12, flex: 1, textAlign: "right" },
  empty: { color: colors.muted, fontSize: 12, textAlign: "right" },
  requestRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12 },
  requestTitle: { color: colors.text, fontSize: 13, fontFamily: "Cairo_700Bold", textAlign: "right" },
  requestSub: { color: colors.muted, fontSize: 11, textAlign: "right" },
  requestDate: { color: colors.muted, fontSize: 10 },
}));
