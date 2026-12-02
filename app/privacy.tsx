import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Switch, TextInput } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Pressable } from "@/components/sound-pressable";
import { DrawnIcon } from "@/components/premium-ui";
import { ScreenShell, Avatar } from "@/components/wanas-ui";
import { SettingsSearch } from "@/components/settings-search";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { showSnack, designedAlert } from "@/lib/dialog";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

type Person = { id: string; username: string | null; display_name: string | null };
const nameOf = (p: Person) => {
  const d = (p.display_name ?? "").trim();
  return d && d.replace(/^@/, "") !== p.username ? d : p.username ?? d.replace(/^@/, "") ?? "بدون اسم";
};
const TAN = "#C19A6B";

/**
 * الخصوصية: كل أدوات الخصوصية في مكان واحد.
 * قفل الحساب، إخفاء القوائم، الدائرة القريبة (المقرّبين)، والمخفي عنهم منشوراتي واستوريهاتي.
 * كله بيتطبّق من السيرفر (RLS)، مش بس في الواجهة.
 */
export default function PrivacyScreen() {
  useThemeContext();
  const router = useRouter();
  const [me, setMe] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);
  const [tagPolicy, setTagPolicy] = useState<"everyone" | "following" | "nobody">("everyone");
  const [lp, setLp] = useState({ followers: false, following: false, friends: false });
  const [circle, setCircle] = useState<Person[]>([]);
  const [friends, setFriends] = useState<Person[]>([]);
  const [hiddenFrom, setHiddenFrom] = useState<Person[]>([]);
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    const uid = (await supabase.auth.getUser()).data.user?.id ?? null;
    setMe(uid);
    if (!uid) { setLoading(false); return; }
    const [{ data: pr }, { data: cc }, { data: fr }, { data: hf }] = await Promise.all([
      supabase.from("profiles").select("account_locked, hide_followers, hide_following, hide_friends, tag_policy").eq("id", uid).maybeSingle(),
      supabase.from("close_circle").select("friend_id").eq("user_id", uid),
      supabase.from("friends").select("user_a, user_b").or(`user_a.eq.${uid},user_b.eq.${uid}`).limit(500),
      supabase.from("hidden_from_viewers").select("viewer_id").eq("owner_id", uid),
    ]);
    const d = pr as { account_locked?: boolean; hide_followers?: boolean; hide_following?: boolean; hide_friends?: boolean } | null;
    setLocked(!!d?.account_locked);
    { const tp = (pr as { tag_policy?: string } | null)?.tag_policy; if (tp === "following" || tp === "nobody") setTagPolicy(tp); }
    setLp({ followers: !!d?.hide_followers, following: !!d?.hide_following, friends: !!d?.hide_friends });
    const circleIds = ((cc ?? []) as { friend_id: string }[]).map((r) => r.friend_id);
    const friendIds = ((fr ?? []) as { user_a: string; user_b: string }[]).map((r) => (r.user_a === uid ? r.user_b : r.user_a));
    const hiddenIds = ((hf ?? []) as { viewer_id: string }[]).map((r) => r.viewer_id);
    const all = Array.from(new Set([...circleIds, ...friendIds, ...hiddenIds]));
    const map = new Map<string, Person>();
    if (all.length) {
      const { data: ps } = await supabase.from("profiles").select("id, username, display_name").in("id", all);
      ((ps ?? []) as Person[]).forEach((p) => map.set(p.id, p));
    }
    const pick = (ids: string[]) => ids.map((i) => map.get(i)).filter(Boolean) as Person[];
    setCircle(pick(circleIds));
    setFriends(pick(friendIds));
    setHiddenFrom(pick(hiddenIds));
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function toggleLock(v: boolean) {
    setLocked(v);
    const { error } = await supabase.rpc("set_account_locked", { p_locked: v });
    if (error) { setLocked(!v); showSnack("ما قدرناش نحفظ، جرّب تاني"); }
    else showSnack(v ? "الحساب اتقفل" : "الحساب اتفتح");
  }
  async function saveLp(next: typeof lp) {
    const prev = lp;
    setLp(next);
    const { error } = await supabase.rpc("set_list_privacy", { p_followers: next.followers, p_following: next.following, p_friends: next.friends });
    if (error) { setLp(prev); showSnack("ما قدرناش نحفظ، جرّب تاني"); }
  }
  async function saveTagPolicy(v: "everyone" | "following" | "nobody") {
    if (!me) return;
    const prev = tagPolicy;
    setTagPolicy(v);
    const { error } = await supabase.from("profiles").update({ tag_policy: v }).eq("id", me);
    if (error) { setTagPolicy(prev); showSnack("ما قدرناش نحفظ، جرّب تاني"); }
  }
  async function addToCircle(p: Person) {
    if (!me) return;
    const { error } = await supabase.from("close_circle").insert({ user_id: me, friend_id: p.id });
    if (error && error.code !== "23505") { showSnack("ما قدرناش نضيفه، جرّب تاني"); return; }
    setCircle((c) => (c.some((x) => x.id === p.id) ? c : [...c, p]));
    showSnack(`${nameOf(p)} اتضاف للدائرة القريبة`);
  }
  function removeFromCircle(p: Person) {
    designedAlert("شيل من الدائرة القريبة؟", `${nameOf(p)} مش هيشوف قصصك ومنشوراتك اللي للمقرّبين تاني.`, [
      { text: "إلغاء", style: "cancel" },
      { text: "شيل", style: "destructive", onPress: async () => {
        if (!me) return;
        const { error } = await supabase.from("close_circle").delete().eq("user_id", me).eq("friend_id", p.id);
        if (error) { showSnack("ما قدرناش نشيله، جرّب تاني"); return; }
        setCircle((c) => c.filter((x) => x.id !== p.id));
        showSnack("اتشال من الدائرة القريبة");
      } },
    ]);
  }
  async function unhide(p: Person) {
    const { error } = await supabase.rpc("set_hidden_from", { p_viewer: p.id, p_hidden: false });
    if (error) { showSnack("ما قدرناش نرجّعه، جرّب تاني"); return; }
    setHiddenFrom((h) => h.filter((x) => x.id !== p.id));
    showSnack("رجّعنا ظهور منشوراتك واستوريهاتك له");
  }

  const candidates = useMemo(() => {
    const inCircle = new Set(circle.map((c) => c.id));
    const t = q.trim().toLowerCase();
    return friends.filter((f) => !inCircle.has(f.id) && (!t || `${nameOf(f)} ${f.username ?? ""}`.toLowerCase().includes(t)));
  }, [friends, circle, q]);

  const signOutOthers = () => {
    designedAlert("الخروج من الأجهزة التانية؟", "هتطلع من كل الأجهزة ما عدا الجهاز ده.", [
      { text: "إلغاء", style: "cancel" },
      { text: "اخرج منها", style: "destructive", onPress: async () => {
        const { error } = await supabase.auth.signOut({ scope: "others" });
        showSnack(error ? "ماقدرناش، جرّب تاني" : "اتعمل. الأجهزة التانية اتفصلت.");
      } },
    ]);
  };
  const Row = ({ p, action, label, danger }: { p: Person; action: () => void; label: string; danger?: boolean }) => (
    <View style={styles.personRow}>
      <Pressable onPress={() => router.push({ pathname: "/user/[id]", params: { id: p.id } })} style={{ flexDirection: "row-reverse", alignItems: "center", gap: 10, flex: 1 }} accessibilityRole="button" accessibilityLabel="عرض الملف الشخصي">
        <Avatar initial={nameOf(p).replace(/^@/, "")[0] ?? "؟"} color={colors.surface3} size={38} userId={p.id} />
        <View style={{ flex: 1 }}>
          <Text style={styles.personName} numberOfLines={1}>{nameOf(p)}</Text>
          {!!p.username && <Text style={styles.personHandle} numberOfLines={1}>@{p.username}</Text>}
        </View>
      </Pressable>
      <Pressable onPress={action} style={[styles.smallBtn, danger && { backgroundColor: colors.surface3 }]} accessibilityRole="button"><Text style={[styles.smallBtnText, danger && { color: colors.text }]}>{label}</Text></Pressable>
    </View>
  );

  return (
    <ScreenShell>
      <View style={styles.topBar}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/(tabs)"))} hitSlop={12}>
          <Ionicons name="arrow-forward" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>الخصوصية</Text>
      </View>
      {loading ? <ActivityIndicator color={colors.goldText} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
          <SettingsSearch />
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <DrawnIcon name="lock-closed-outline" size={16} color={colors.goldText} />
              <Text style={styles.cardTitle}>قفل الحساب</Text>
              <Switch value={locked} onValueChange={(v) => void toggleLock(v)} trackColor={{ true: colors.gold, false: colors.surface3 }} thumbColor={colors.text} accessibilityLabel="قفل الحساب" />
            </View>
            <Text style={styles.meta}>اللي مش صديقك ومش متابعة متبادلة بيشوف بس الصورة والاسم واليوزر مع «الحساب مقفول». المنشورات والقصص والمتابعين والإحصائيات ما بتظهرش له، والمنع من السيرفر.</Text>
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <DrawnIcon name="shield-checkmark-outline" size={16} color={colors.goldText} />
              <Text style={styles.cardTitle}>الأمان</Text>
            </View>
            <Pressable onPress={() => router.push("/two-factor" as never)} style={styles.switchRow} accessibilityRole="button" accessibilityLabel="التحقق بخطوتين">
              <Text style={styles.switchLabel}>التحقق بخطوتين</Text>
              <Ionicons name="chevron-back" size={16} color={colors.muted} />
            </Pressable>
            <Pressable onPress={signOutOthers} style={styles.switchRow} accessibilityRole="button" accessibilityLabel="اخرج من الأجهزة التانية">
              <Text style={styles.switchLabel}>اخرج من الأجهزة التانية</Text>
              <Ionicons name="chevron-back" size={16} color={colors.muted} />
            </Pressable>
            <Text style={styles.meta}>حسابك بيفضل مفتوح على الجهاز ده لحد ما تطلع بنفسك. لو شكّيت في حاجة، اخرج من الأجهزة التانية وغيّر كلمة المرور.</Text>
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <DrawnIcon name="people-outline" size={16} color={colors.goldText} />
              <Text style={styles.cardTitle}>إخفاء القوائم</Text>
            </View>
            {([["followers", "إخفاء قائمة المتابعين"], ["following", "إخفاء قائمة اللي بتابعهم"], ["friends", "إخفاء قائمة الأصدقاء"]] as const).map(([k, label]) => (
              <View key={k} style={styles.switchRow}>
                <Text style={styles.switchLabel}>{label}</Text>
                <Switch value={lp[k]} onValueChange={(v) => void saveLp({ ...lp, [k]: v })} trackColor={{ true: colors.gold, false: colors.surface3 }} thumbColor={colors.text} accessibilityLabel={label} />
              </View>
            ))}
            <Text style={styles.meta}>لو شغّلتها، محدش غيرك بيشوف القايمة دي ولا عددها، والمنع من السيرفر. إنت بتشوف قوايمك عادي.</Text>
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <DrawnIcon name="pricetag-outline" size={16} color={colors.goldText} />
              <Text style={styles.cardTitle}>مين يقدر يوسمني؟</Text>
            </View>
            {([["everyone", "الكل"], ["following", "اللي بتتابعهم بس"], ["nobody", "محدش"]] as const).map(([k, label]) => (
              <Pressable key={k} onPress={() => void saveTagPolicy(k)} style={styles.switchRow} accessibilityRole="radio" accessibilityState={{ selected: tagPolicy === k }} accessibilityLabel={label}>
                <Text style={styles.switchLabel}>{label}</Text>
                <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.goldText, backgroundColor: tagPolicy === k ? colors.goldText : "transparent" }} />
              </Pressable>
            ))}
            <Text style={styles.meta}>اللي مش مسموحله يوسمك مش بيظهر في بحث الوسم، والمنع من السيرفر. الوسوم القديمة مش بتتأثر، وتقدر تشيل وسمك من «متوسم فيها».</Text>
          </View>

          <View style={[styles.card, { borderColor: TAN }]}>
            <View style={styles.cardHeader}>
              <DrawnIcon name="heart-circle-outline" size={16} color={TAN} />
              <Text style={styles.cardTitle}>الدائرة القريبة (المقرّبين)</Text>
              <Text style={[styles.meta, { color: TAN }]}>{circle.length}</Text>
            </View>
            <Text style={styles.meta}>إنت اللي بتختارهم. القصص والمنشورات اللي بتنشرها «للمقرّبين» محدش غيرهم بيشوفها: القصة بحلقة لبني، والمنشور بإطار أزرق غامق.</Text>
            {circle.length === 0 && <Text style={styles.empty}>لسه مفيش حد في الدائرة. ضيف من أصدقائك تحت.</Text>}
            {circle.map((p) => <Row key={p.id} p={p} label="شيل" danger action={() => removeFromCircle(p)} />)}
            <Text style={[styles.cardTitle, { fontSize: 13, marginTop: 6 }]}>ضيف من أصدقائك</Text>
            <View style={styles.searchWrap}>
              <Ionicons name="search-outline" size={16} color={colors.muted} />
              <TextInput style={styles.search} placeholder="ابحث في أصدقائك" placeholderTextColor={colors.muted} value={q} onChangeText={setQ} />
            </View>
            {friends.length === 0 && <Text style={styles.empty}>مفيش أصدقاء لسه. اتعرف على ناس الأول.</Text>}
            {candidates.slice(0, 30).map((p) => <Row key={p.id} p={p} label="ضيف" action={() => void addToCircle(p)} />)}
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <DrawnIcon name="eye-outline" size={16} color={colors.goldText} />
              <Text style={styles.cardTitle}>مخفي عنهم منشوراتي واستوريهاتي</Text>
              <Text style={styles.meta}>{hiddenFrom.length}</Text>
            </View>
            <Text style={styles.meta}>الأشخاص دول فاضلين في أصدقائك ومتابعينك، بس مش بيشوفوا منشوراتك ولا استوريهاتك. تضيف حد من صفحته، وترجّعه من هنا.</Text>
            {hiddenFrom.length === 0 && <Text style={styles.empty}>مفيش حد مخفي عنه حاجة.</Text>}
            {hiddenFrom.map((p) => <Row key={p.id} p={p} label="رجّع الظهور" action={() => void unhide(p)} />)}
          </View>
        </ScrollView>
      )}
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    card: { backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 10 },
    cardHeader: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
    cardTitle: { color: colors.text, fontSize: 15, fontFamily: "Cairo_700Bold", textAlign: "right", flex: 1 },
    meta: { color: colors.muted, fontSize: 11.5, textAlign: "right", lineHeight: 18 },
    empty: { color: colors.muted, fontSize: 12.5, textAlign: "center", paddingVertical: 6 },
    switchRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingVertical: 4 },
    switchLabel: { color: colors.text, fontSize: 13.5, fontFamily: "Cairo_600SemiBold" },
    personRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingVertical: 4 },
    personName: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold", textAlign: "right" },
    personHandle: { color: colors.muted, fontSize: 11, textAlign: "right" },
    smallBtn: { minHeight: 36, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    smallBtnText: { color: "#1a1a1a", fontSize: 12.5, fontFamily: "Cairo_700Bold" },
    searchWrap: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingHorizontal: 12, borderRadius: 14, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border },
    search: { flex: 1, paddingVertical: 9, color: colors.text, textAlign: "right", fontFamily: "Cairo_600SemiBold" },
  }),
);
