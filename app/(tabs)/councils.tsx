import React, { useCallback, useEffect, useRef, useState } from "react";
import { readCache, writeCache } from "@/lib/swr-cache";
import { useKeyboardLift } from "@/lib/keyboard-lift";
import { GradientFill } from "@/components/gradient-box";
import { View, Text, StyleSheet, ScrollView, Modal, TextInput, ActivityIndicator, Switch } from "react-native";
import { RefreshControl } from "@/components/sound-refresh-control";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { SectionHeader } from "@/components/section-header";
import { useChatTheme } from "@/lib/chat-themes";
import { colors } from "@/constants/wanas";
import { listCouncils, createCouncil, type CouncilRoom } from "@/lib/councils";
import { useContentPrefs } from "@/lib/content-prefs";
import { supabase } from "@/lib/supabase";

import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
const SPEAK_POLICIES = [
  { key: "host", label: "المضيف بس" },
  { key: "request", label: "بطلب" },
  { key: "everyone", label: "الكل" },
];

/**
 * المجالس — القسم 22 من دليل الهوية.
 * «افتح مجلس»: نوع المجلس (عام/خاص)، مين يتكلم، جدولة + تذكير،
 * التسجيل بإذن المشاركين، ثم الدخول لجوّه المجلس.
 */
const rank = (r: CouncilRoom): number => {
  const x = r as CouncilRoom & { status?: string };
  return x.status === "live" || r.is_live ? 0 : x.status === "scheduled" ? 1 : 2;
};

/** تصنيفات المجالس من دليل الهوية: حكايات · نقاش · قرآن وذكر · تعلّم */
const COUNCIL_CATEGORIES = ["حكايات", "نقاش", "قرآن وذكر", "تعلّم"];

export default function CouncilsScreen() {
  const { lift } = useKeyboardLift();
  useThemeContext();
  const { theme } = useChatTheme();
  const router = useRouter();
  const [rooms, setRooms] = useState<CouncilRoom[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    const ids = rooms.map((r) => r.id);
    if (!ids.length) return;
    void supabase.from("majlis_members").select("room_id").in("room_id", ids).is("left_at", null).then(({ data }) => {
      const m: Record<string, number> = {};
      for (const r of (data ?? []) as { room_id: string }[]) m[r.room_id] = (m[r.room_id] ?? 0) + 1;
      setCounts(m);
    });
  }, [rooms]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [createVisible, setCreateVisible] = useState(false);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [description, setDescription] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [kind, setKind] = useState<"public" | "private">("public");
  const [policy, setPolicy] = useState("request");
  const [scheduledFor, setScheduledFor] = useState<string>("");
  const [reminder, setReminder] = useState(true);
  const [qaOn, setQaOn] = useState(false);
  const [followersOnly, setFollowersOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const queryRef = useRef<TextInput>(null);
  const [cat, setCat] = useState<string>("");
  const [newCat, setNewCat] = useState<string>("");
  // اقتراح مواضيع للمتابعة (إعداد «اقتراح مواضيع» في إعدادات المجالس)
  const majlisPrefs = useContentPrefs("majlis");
  const followTopics = majlisPrefs.vals.followTopics !== false;
  const [interests, setInterests] = useState<string[]>([]);
  useEffect(() => {
    if (!followTopics) return;
    let live = true;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const { data } = await supabase.from("profiles").select("interests").eq("id", auth.user.id).maybeSingle();
      const raw = (data as { interests?: unknown } | null)?.interests;
      const list = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
      if (live) setInterests(list.slice(0, 6));
    })();
    return () => { live = false; };
  }, [followTopics]);
  const topics = React.useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of rooms) {
      const x = r as CouncilRoom & { topic?: string; settings?: { tags?: string[] } | null };
      const t = String(x.topic ?? "").trim();
      if (t) counts[t] = (counts[t] ?? 0) + 1;
      for (const tag of x.settings?.tags ?? []) if (tag) counts[tag] = (counts[tag] ?? 0) + 1;
    }
    const out = [...interests];
    for (const [k] of Object.entries(counts).sort((a, b) => b[1] - a[1])) if (!out.includes(k)) out.push(k);
    return out.slice(0, 8);
  }, [rooms, interests]);

  const fresh = React.useRef(false);
  useEffect(() => {
    let live = true;
    void readCache<CouncilRoom[]>("councils").then((r) => {
      if (!live || !r || fresh.current) return;
      setRooms(r); setLoading(false);
    });
    return () => { live = false; };
  }, []);

  const load = useCallback(async () => {
    try {
      setError(null);
      const fr = await listCouncils();
      fresh.current = true;
      writeCache("councils", fr);
      setRooms(fr);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر تحميل المجالس");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    listCouncils()
      .then((r) => {
        if (active) { fresh.current = true; writeCache("councils", r); setRooms(r); }
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "تعذّر تحميل المجالس");
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleCreate() {
    if (title.trim().length < 1) return;
    setSaving(true);
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) throw new Error("لازم تسجّل الدخول الأول");

      // Scheduled councils require a parseable date; empty = start now
      let scheduledAt: string | null = null;
      if (scheduledFor.trim()) {
        const d = new Date(scheduledFor.trim());
        if (Number.isNaN(d.getTime())) throw new Error("صيغة الموعد مش مفهومة (مثال: 2026-11-05 21:00)");
        scheduledAt = d.toISOString();
      }

      await createCouncil({ hostId: data.user.id, title, description });
      const { data: created } = await supabase
        .from("majlis_rooms")
        .select("id")
        .eq("host_id", data.user.id)
        .eq("title", title.trim())
        .order("created_at", { ascending: false })
        .limit(1)
        .single();

      if (created?.id) {
        await supabase
          .from("majlis_rooms")
          .update({
            topic: topic.trim() || null,
            kind,
            speak_policy: policy,
            scheduled_at: scheduledAt,
            status: scheduledAt ? "scheduled" : "live",
            is_live: !scheduledAt,
            reminder_minutes: reminder ? 15 : null,
            is_recorded: false,
            visibility: kind,
          })
          .eq("id", created.id);
        const tags = tagsText.split(/[,،]/).map((t) => t.trim().replace(/^#/, "")).filter(Boolean).slice(0, 3);
        if (tags.length) {
          // الوسوم في settings — لو العمود لسه مش موجود نتجاهل بهدوء
          try { await supabase.from("majlis_rooms").update({ settings: { tags } }).eq("id", created.id); } catch { /* اختياري */ }
        }
        {
          const cur = await supabase.from("majlis_rooms").select("settings").eq("id", created.id).single();
          const st0 = (cur.data?.settings ?? {}) as Record<string, unknown>;
          await supabase.from("majlis_rooms").update({ settings: { ...st0, qa: qaOn, joinPolicy: followersOnly ? "followers" : "all", ...(newCat ? { category: newCat } : {}) } }).eq("id", created.id);
        }
        if (scheduledAt) {
          // إشعار المتابعين بالجلسة المجدولة (بدالة على السيرفر)
          try { await supabase.rpc("notify_room_followers", { p_room: created.id, p_kind: "council" }); } catch { /* اختياري */ }
        }
        router.push({ pathname: "/council/[id]", params: { id: created.id, name: title.trim() } });
      }

      setTitle("");
      setTopic("");
      setDescription("");
      setScheduledFor("");
      setQaOn(false);
      setCreateVisible(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر إنشاء المجلس");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScreenShell>
      <SectionHeader
        title="المجالس"
        bg={theme.bg}
        text={theme.text}
        muted={theme.muted}
        accent={theme.accent}
        accentText={theme.accentText}
        border={theme.border}
        settingsLabel="إعدادات المجالس"
        searchLabel="بحث في المجالس"
        bellLabel="تنبيهات المجالس"
        onSettings={() => router.push("/majlis-settings" as never)}
        onSearch={() => queryRef.current?.focus()}
      />
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={colors.goldText} />
        }
      >
        {loading && <ActivityIndicator color={colors.goldText} style={{ marginTop: 30 }} />}
        {error && <Text style={styles.error}>{error}</Text>}

        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={colors.muted} />
          <TextInput
            ref={queryRef}
            value={query}
            onChangeText={setQuery}
            placeholder="دوّر على مجلس بالاسم أو الموضوع"
            placeholderTextColor={colors.muted}
            style={styles.searchInput}
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel="بحث في المجالس"
          />
          {!!query && (
            <Pressable onPress={() => setQuery("")} hitSlop={10} accessibilityLabel="امسح البحث">
              <Ionicons name="close-circle" size={18} color={colors.muted} />
            </Pressable>
          )}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.catRow}>
          {["", ...COUNCIL_CATEGORIES].map((c) => (
            <Pressable key={c || "all"} onPress={() => setCat(c)} style={[styles.chip, cat === c && styles.chipActive]}>
              <Text style={[styles.chipText, cat === c && styles.chipTextActive]}>{c || "الكل"}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {followTopics && topics.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.catRow}>
            <Text style={styles.topicLabel}>مواضيع ليك</Text>
            {topics.map((t) => {
              const on = query.trim() === t;
              return (
                <Pressable key={t} onPress={() => setQuery(on ? "" : t)} style={[styles.topicChip, on && styles.topicChipOn]}>
                  <Text style={[styles.topicChipTx, on && styles.topicChipTxOn]} numberOfLines={1}>{t}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {!loading && rooms.length === 0 && !error && (
          <Text style={styles.empty}>مفيش مجالس مفتوحة دلوقتي. افتح مجلسك وأجمع الونس.</Text>
        )}
        {!loading && rooms.length > 0 && (query.trim() || cat) && !rooms.some((r) => {
          const x = r as CouncilRoom & { topic?: string; settings?: { tags?: string[]; category?: string } | null };
          if (cat && x.settings?.category !== cat) return false;
          const q = query.trim().toLowerCase();
          return !q || [r.title, r.description, x.topic ?? "", ...(x.settings?.tags ?? [])].some((v) => String(v ?? "").toLowerCase().includes(q));
        }) && <Text style={styles.empty}>مفيش مجلس بالاسم أو التصنيف ده.</Text>}

        {(() => {
          const q = query.trim().toLowerCase();
          const matches = rooms.filter((r) => {
            const x = r as CouncilRoom & { topic?: string; settings?: { tags?: string[]; category?: string } | null };
            if (cat && x.settings?.category !== cat) return false;
            if (!q) return true;
            return [r.title, r.description, x.topic ?? "", ...(x.settings?.tags ?? [])].some((v) => String(v ?? "").toLowerCase().includes(q));
          });
          const sorted = [...matches].sort((a, b) => rank(a) - rank(b));
          const isLiveRoom = (r: CouncilRoom) => (r as CouncilRoom & { status?: string }).status === "live" || r.is_live;
          const hero = sorted.find(isLiveRoom);
          const rest = sorted.filter((r) => r !== hero);
          return (
            <>
              {!!hero && (
                <Pressable style={styles.hero} onPress={() => router.push({ pathname: "/council/[id]", params: { id: hero.id, name: hero.title } })}>
                  <GradientFill colors={["#7B47E0", "#4B2A8C", "#2A1763"]} angle={150} />
                  <View style={styles.heroGlow} />
                  <View style={styles.heroLive}><View style={styles.liveDot} /><Text style={styles.heroLiveTx}>مباشر · {counts[hero.id] ?? 0} مستمع</Text></View>
                  <Text style={styles.heroTitle} numberOfLines={2}>{hero.title}</Text>
                  <View style={styles.heroBtn}><Text style={styles.heroBtnTx}>انضم</Text></View>
                </Pressable>
              )}
              {rest.length > 0 && (
                <View style={styles.secRow}><Text style={styles.secTitle}>{rest.some((r) => (r as CouncilRoom & { status?: string }).status === "scheduled") ? "مجالس قادمة" : "مجالس متاحة"}</Text></View>
              )}
              {rest.map((room) => {
                const extra = room as CouncilRoom & { kind?: string; status?: string; topic?: string; settings?: { tags?: string[] } | null };
                const isScheduled = extra.status === "scheduled";
                const when = isScheduled && room.scheduled_at ? new Date(room.scheduled_at).toLocaleString("ar-EG-u-nu-latn", { weekday: "long", hour: "numeric", minute: "2-digit" }) : extra.kind === "private" ? "مجلس خاص" : "مجلس عام";
                return (
                  <Pressable key={room.id} style={styles.card} onPress={() => router.push({ pathname: "/council/[id]", params: { id: room.id, name: room.title } })}>
                    <View style={styles.micBox}><Ionicons name="mic" size={24} color={colors.gold} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle} numberOfLines={1}>{room.title}</Text>
                      <Text style={styles.cardMeta} numberOfLines={1}>{when}{room.is_recorded ? " · بيتسجل" : ""}</Text>
                      {!!extra.settings?.tags?.length && <Text style={styles.cardTopic} numberOfLines={1}>{extra.settings.tags.map((x) => `#${x}`).join("  ")}</Text>}
                    </View>
                    <Text style={styles.cardAction}>{isScheduled ? "تذكير" : "ادخل"}</Text>
                  </Pressable>
                );
              })}
            </>
          );
        })()}
      </ScrollView>
      <Pressable style={styles.fabPill} onPress={() => setCreateVisible(true)} accessibilityLabel="ابدأ مجلس">
        <GradientFill colors={["#F8D677", "#E3A339"]} angle={120} />
        <Ionicons name="add" size={24} color={colors.ink} />
        <Text style={styles.fabTx}>ابدأ مجلس</Text>
      </Pressable>

      <Modal visible={createVisible} transparent animationType="slide" onRequestClose={() => setCreateVisible(false)}>
        <View style={[styles.backdrop, { paddingBottom: lift }]}>
          <View style={styles.sheet}>
            <ScrollView contentContainerStyle={{ gap: 12 }}>
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>مجلس جديد</Text>
                <Pressable onPress={() => setCreateVisible(false)}>
                  <Ionicons name="close" size={24} color={colors.muted} />
                </Pressable>
              </View>

              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder="عنوان المجلس"
                placeholderTextColor={colors.muted}
                style={styles.input}
                maxLength={160}
              />
              <TextInput
                value={topic}
                onChangeText={setTopic}
                placeholder="الموضوع (اختياري)"
                placeholderTextColor={colors.muted}
                style={styles.input}
                maxLength={160}
              />
              <TextInput
                value={tagsText}
                onChangeText={setTagsText}
                placeholder="وسوم (لحد 3، افصل بينهم بفاصلة)"
                placeholderTextColor={colors.muted}
                style={styles.input}
                maxLength={80}
              />
              <TextInput
                value={description}
                onChangeText={setDescription}
                placeholder="كلمة عن المجلس (اختياري)"
                placeholderTextColor={colors.muted}
                style={[styles.input, styles.multiline]}
                multiline
              />

              <Text style={styles.sectionLabel}>التصنيف</Text>
              <View style={styles.chipRow}>
                {COUNCIL_CATEGORIES.map((c) => (
                  <Pressable key={c} onPress={() => setNewCat(newCat === c ? "" : c)} style={[styles.chip, newCat === c && styles.chipActive]}>
                    <Text style={[styles.chipText, newCat === c && styles.chipTextActive]}>{c}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.sectionLabel}>نوع المجلس</Text>
              <View style={styles.chipRow}>
                {[{ k: "public", l: "عام" }, { k: "private", l: "خاص (بطلب انضمام)" }].map((o) => (
                  <Pressable
                    key={o.k}
                    onPress={() => setKind(o.k as "public" | "private")}
                    style={[styles.chip, kind === o.k && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, kind === o.k && styles.chipTextActive]}>{o.l}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.sectionLabel}>مين يتكلم؟</Text>
              <View style={styles.chipRow}>
                {SPEAK_POLICIES.map((p) => (
                  <Pressable
                    key={p.key}
                    onPress={() => setPolicy(p.key)}
                    style={[styles.chip, policy === p.key && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, policy === p.key && styles.chipTextActive]}>{p.label}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.sectionLabel}>جدولة (اختياري)</Text>
              <TextInput
                value={scheduledFor}
                onChangeText={setScheduledFor}
                placeholder="2026-11-05 21:00"
                placeholderTextColor={colors.muted}
                style={styles.input}
              />

              <View style={styles.switchRow}>
                <Switch value={reminder} onValueChange={setReminder} trackColor={{ true: colors.gold, false: colors.surface3 }} />
                <Text style={styles.switchText}>فكّرني قبل المجلس بـ 15 دقيقة</Text>
              </View>
              <View style={styles.switchRow}>
                <Switch value={qaOn} onValueChange={setQaOn} trackColor={{ true: colors.gold, false: colors.surface3 }} />
                <Text style={styles.switchText}>وضع الأسئلة والأجوبة</Text>
              </View>
              <View style={styles.switchRow}>
                <Switch value={followersOnly} onValueChange={setFollowersOnly} trackColor={{ true: colors.gold, false: colors.surface3 }} />
                <Text style={styles.switchText}>للمتابعين بس (الخاص بدعوة)</Text>
              </View>

              <Pressable style={[styles.publishBtn, saving && { opacity: 0.6 }]} onPress={handleCreate} disabled={saving}>
                {saving ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.publishText}>افتح المجلس</Text>}
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScreenShell>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  container: { padding: 20, gap: 12 },
  createBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.gold, height: 52, borderRadius: 999 },
  createText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold", fontSize: 16 },
  empty: { color: colors.muted, textAlign: "center", marginTop: 30, fontSize: 14 },
  error: { color: colors.red, textAlign: "center", marginTop: 16, fontSize: 13 },
  hero: { backgroundColor: "#4B2A8C", borderWidth: 1, borderColor: "rgba(255,255,255,0.12)", borderRadius: 28, padding: 20, gap: 12, overflow: "hidden", minHeight: 150 },
  heroGlow: { position: "absolute", right: -40, bottom: -50, width: 200, height: 200, borderRadius: 100, backgroundColor: "rgba(150,90,255,0.45)" },
  heroLive: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  liveDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#FF4D6D" },
  heroLiveTx: { color: "#fff", fontSize: 13, fontFamily: "Cairo_700Bold" },
  heroTitle: { color: "#fff", fontSize: 21, fontFamily: "Cairo_700Bold", textAlign: "right", lineHeight: 30 },
  heroBtn: { alignSelf: "flex-start", backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 26, paddingVertical: 9 },
  heroBtnTx: { color: colors.ink, fontSize: 15, fontFamily: "Cairo_700Bold" },
  secRow: { flexDirection: "row-reverse", justifyContent: "space-between", marginTop: 6 },
  secTitle: { color: colors.text, fontSize: 19, fontFamily: "Cairo_700Bold" },
  micBox: { width: 62, height: 62, borderRadius: 20, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
  cardAction: { color: colors.goldText, fontSize: 13, fontFamily: "Cairo_700Bold" },
  fabPill: { overflow: "hidden", position: "absolute", left: 18, bottom: 22, flexDirection: "row-reverse", alignItems: "center", gap: 8, backgroundColor: colors.gold, height: 54, paddingHorizontal: 22, borderRadius: 999, shadowColor: colors.gold, shadowOpacity: 0.45, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 8 },
  fabTx: { color: colors.ink, fontSize: 16, fontFamily: "Cairo_700Bold" },
  card: { flexDirection: "row-reverse", alignItems: "center", gap: 14, backgroundColor: colors.surface, borderRadius: 24, padding: 14, borderWidth: 1, borderColor: colors.border },
  cardHeader: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center", gap: 10 },
  cardTitle: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold", fontWeight: "bold", flex: 1, textAlign: "right" },
  cardTopic: { color: colors.goldText, fontSize: 12, textAlign: "right" },
  cardDesc: { color: colors.muted, fontSize: 13, textAlign: "right" },
  cardMeta: { color: colors.muted, fontSize: 11, textAlign: "right" },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  statusText: { color: colors.text, fontSize: 11, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.8)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.surface2, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 24, paddingBottom: 30, maxHeight: "90%" },
  sheetHeader: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center" },
  sheetTitle: { color: colors.text, fontSize: 18, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  input: { backgroundColor: colors.surface3, borderRadius: 14, padding: 14, color: colors.text, textAlign: "right", borderWidth: 1, borderColor: colors.border },
  multiline: { minHeight: 70, textAlignVertical: "top" },
  sectionLabel: { color: colors.muted, fontSize: 12, textAlign: "right" },
  searchBox: { flexDirection: "row-reverse", alignItems: "center", gap: 8, backgroundColor: colors.surface3, borderRadius: 16, paddingHorizontal: 14, minHeight: 46, borderWidth: 1, borderColor: colors.border },
  searchInput: { flex: 1, color: colors.text, textAlign: "right", paddingVertical: 10, fontSize: 14 },
  catRow: { flexDirection: "row-reverse", gap: 8, paddingVertical: 2 },
  chipRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: colors.surface3, borderWidth: 1, borderColor: colors.border },
  topicLabel: { color: colors.muted, fontSize: 11, alignSelf: "center", marginLeft: 4 },
  topicChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface2, maxWidth: 150 },
  topicChipOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  topicChipTx: { color: colors.muted, fontSize: 12 },
  topicChipTxOn: { color: colors.ink, fontFamily: "Cairo_700Bold" },
  chipActive: { backgroundColor: colors.gold, borderColor: colors.goldText },
  chipText: { color: colors.muted, fontSize: 12 },
  chipTextActive: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  switchRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  switchText: { color: colors.text, fontSize: 13 },
  publishBtn: { backgroundColor: colors.gold, height: 52, borderRadius: 999, alignItems: "center", justifyContent: "center", marginTop: 6 },
  publishText: { color: colors.ink, fontSize: 16, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
})));