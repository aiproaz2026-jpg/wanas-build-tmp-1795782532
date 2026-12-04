import { playSfx } from "@/lib/sfx";
import { softDone } from "@/lib/soft-done";
import { playUiSound } from "@/lib/ui-sounds";
import React, { useEffect, useState } from "react";
import { useKeyboardLift } from "@/lib/keyboard-lift";
import { ActivityIndicator, Alert, Modal, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { Avatar } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { friendIds } from "@/lib/social";
import { listMySquads } from "@/lib/excellence";
import { shareWanas } from "@/lib/share";
import { wanasAppLink, wanasShareText, wanasWebLink } from "@/lib/links";
import { errorMessage } from "@/lib/errors";
import { themedStyles } from "@/lib/theme-runtime";
import { sendDmMany } from "@/lib/dm-gw";

export type ShareTarget = {
  kind: "post" | "story" | "public_story";
  id: string;
  authorName?: string | null;
  body?: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
};
type Step = "menu" | "repost" | "send";
const AUD = [["public", "للجميع"], ["friends", "للأصدقاء"], ["private", "ليّا أنا بس"]] as const;
type Person = { id: string; name: string; handle: string | null };
type Squad = { id: string; name: string; conversation_id: string };

/**
 * «شارك» على طريقة فيسبوك/إنستجرام:
 * مربعات سريعة (صفحتي · قصتي · انسخ الرابط · خيارات النظام)،
 * وبعدها «ابعت لحد»: بحث + اختيار متعدد للأصدقاء والشلل، وإرسال مرة واحدة.
 */
export function ShareSheet({ visible, target, onClose, onDone }: { visible: boolean; target: ShareTarget | null; onClose: () => void; onDone?: () => void }) {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<Step>("menu");
  const [caption, setCaption] = useState("");
  const [aud, setAud] = useState<(typeof AUD)[number][0]>("public");
  const [people, setPeople] = useState<Person[]>([]);
  const [squads, setSquads] = useState<Squad[]>([]);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Record<string, "u" | "s">>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (visible) void loadPeople();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    setStep("menu");
    setCaption("");
    setQ("");
    setPicked({});
    setBusy(null);
  }, [visible]);

  const { lift: kbLift, onLayout: kbLayout } = useKeyboardLift();
  if (!target) return null;
  const path = target.kind === "post" ? `/post/${target.id}` : target.kind === "public_story" ? "/public-stories" : "/stories";
  const link = wanasWebLink(path);
  const text = wanasShareText(path, target.body ?? undefined);

  async function me() {
    return (await supabase.auth.getUser()).data.user?.id ?? null;
  }
  function done(msg: string) {
    playSfx("share");
    softDone();
    onDone?.();
    onClose();
  }
  async function run(key: string, fn: () => Promise<void>) {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
      playUiSound("share");
    } catch (e) {
      Alert.alert("مشاركة ونس فشلت", errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const repost = () =>
    run("repost", async () => {
      const uid = await me();
      if (!uid) throw new Error("محتاج تسجيل دخول");
      const isPost = target.kind === "post";
      const row: Record<string, unknown> = isPost
        ? { author_id: uid, body: caption.trim() || null, audience: aud, music: { shared_post_id: target.id } }
        : { author_id: uid, body: caption.trim() || target.body || "مشاركة من قصة", audience: aud, media_url: target.mediaUrl, media_type: target.mediaType === "audio" ? null : target.mediaType };
      const { error } = await supabase.from("posts").insert(row);
      if (error) throw error;
      done("اتنشرت على صفحتك.");
    });

  const toStory = () =>
    run("story", async () => {
      const uid = await me();
      if (!uid) throw new Error("محتاج تسجيل دخول");
      let url = target.mediaUrl ?? null;
      let type = target.mediaType ?? null;
      let cap = target.body ?? "";
      if (target.kind === "post" && !url) {
        const { data } = await supabase.from("posts").select("media_url, media_type, body").eq("id", target.id).maybeSingle();
        url = data?.media_url ?? null;
        type = data?.media_type ?? null;
        cap = data?.body ?? "";
      }
      if (!url || !type) throw new Error("القصة محتاجة صورة أو فيديو، والمنشور ده نص بس.");
      const { error } = await supabase.from("stories").insert({ user_id: uid, media_url: url, media_type: type, caption: (cap ?? "").slice(0, 140), audience: "friends", expires_at: new Date(Date.now() + 24 * 3600e3).toISOString() });
      if (error) throw error;
      done("اتحطت في قصتك لمدة 24 ساعة.");
    });

  const copy = () =>
    run("copy", async () => {
      await Clipboard.setStringAsync(link);
      done("الرابط اتنسخ.");
    });

  const systemShare = () =>
    run("sys", async () => {
      await shareWanas({ message: text });
      onClose();
    });

  async function openSend() {
    setStep("send");
    await loadPeople();
  }
  async function loadPeople() {
    if (people.length || squads.length) return;
    setLoading(true);
    try {
      const uid = await me();
      if (uid) {
        const ids = await friendIds(uid);
        if (ids.length) {
          const { data } = await supabase.from("profiles").select("id, username, display_name").in("id", ids.slice(0, 200));
          setPeople(((data ?? []) as { id: string; username: string | null; display_name: string | null }[]).map((p) => ({ id: p.id, name: p.display_name || p.username || "ونس", handle: p.username })));
        }
        const list = await listMySquads(uid).catch(() => []);
        setSquads(((list as unknown as Squad[]) ?? []).filter((s) => s?.conversation_id));
      }
    } finally {
      setLoading(false);
    }
  }

  // مش hooks: الحساب بسيط، وكده مفيش hook بعد الـ early return (كان بيسبب "Rendered more hooks").
  const qq = q.trim().toLowerCase();
  const shownPeople = !qq ? people : people.filter((p) => p.name.toLowerCase().includes(qq) || (p.handle ?? "").toLowerCase().includes(qq));
  const shownSquads = !qq ? squads : squads.filter((s) => s.name.toLowerCase().includes(qq));
  const pickedCount = Object.keys(picked).length;

  function toggle(key: string, kind: "u" | "s") {
    setPicked((p) => {
      const next = { ...p };
      if (next[key]) delete next[key];
      else next[key] = kind;
      return next;
    });
  }

  const send = () =>
    run("send", async () => {
      const uid = await me();
      if (!uid) throw new Error("محتاج تسجيل دخول");
      const userIds = Object.keys(picked).filter((k) => picked[k] === "u");
      const squadIds = Object.keys(picked).filter((k) => picked[k] === "s");
      let sent = 0;
      const failed: string[] = [];
      if (userIds.length) {
        const rows = userIds.map((id) => ({ sender_id: uid, recipient_id: id, body: text }));
        const { error } = await sendDmMany(rows);
        if (error) failed.push(error.message);
        else sent += userIds.length;
      }
      for (const id of squadIds) {
        const s = squads.find((x) => x.id === id);
        if (!s) continue;
        const { error } = await supabase.from("group_messages").insert({ conversation_id: s.conversation_id, sender_id: uid, body: text });
        if (error) failed.push(error.message);
        else sent += 1;
      }
      if (target.kind === "post" && sent) await supabase.from("shares").insert({ user_id: uid, post_id: target.id, share_type: "dm" }).then(() => undefined, () => undefined);
      if (failed.length && !sent) throw new Error(failed[0]);
      done(sent ? `اتبعتت لـ ${sent}.` : "مفيش حد اتختار.");
    });

  const Tile = ({ icon, label, onPress, badge, tone }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; badge?: string; tone?: "gold" | "plain" }) => (
    <Pressable onPress={onPress} style={styles.tile} accessibilityLabel={label}>
      <View style={[styles.tileIcon, tone === "gold" && { backgroundColor: colors.gold }]}>
        <Ionicons name={icon} size={26} color={tone === "gold" ? colors.ink : colors.text} />
      </View>
      <Text style={styles.tileLabel} numberOfLines={2}>{label}</Text>
      {!!badge && <Text style={styles.tileBadge}>{badge}</Text>}
    </Pressable>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.back} onPress={onClose} accessibilityLabel="إغلاق المشاركة">
        <Pressable onLayout={kbLayout} style={[styles.sheet, { paddingBottom: Math.max(16, insets.bottom + 10) + kbLift }]} onPress={() => undefined}>
          <View style={styles.grab} />
          <View style={styles.head}>
            <Text style={styles.title}>{step === "menu" ? "شارك" : step === "repost" ? "شارك على صفحتي" : "ابعت لحد"}</Text>
            <Pressable onPress={() => (step === "menu" ? onClose() : setStep("menu"))} hitSlop={12} style={styles.closeBtn} accessibilityLabel={step === "menu" ? "إغلاق" : "رجوع"}>
              <Ionicons name={step === "menu" ? "close" : "arrow-forward"} size={19} color={colors.text} />
            </Pressable>
          </View>

          {/* معاينة المحتوى */}
          <View style={styles.preview}>
            <View style={styles.previewBadge}>
              <Ionicons name={target.mediaType === "video" ? "videocam" : target.mediaType === "image" ? "image" : "document-text"} size={14} color={colors.goldText} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.previewAuthor} numberOfLines={1}>{target.authorName || "منشور ونس"}</Text>
              <Text style={styles.previewBody} numberOfLines={2}>{target.body?.trim() || (target.kind === "post" ? "منشور على ونس" : "قصة على ونس")}</Text>
            </View>
          </View>

          {step === "menu" && (
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 8 }}>
              <Pressable style={styles.searchPill} onPress={() => void openSend()} accessibilityLabel="ابحث عن صديق">
                <Ionicons name="search" size={20} color={colors.muted} />
                <Text style={styles.searchPillTx}>ابحث عن صديق</Text>
              </Pressable>
              {people.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.contactRow}>
                  {people.slice(0, 12).map((p) => (
                    <Pressable key={p.id} onPress={() => { setPicked({ [p.id]: "u" }); setStep("send"); }} style={styles.contact} accessibilityLabel={`ابعت لـ ${p.name}`}>
                      <View style={styles.contactRing}><Avatar initial={(p.name[0] ?? "و").toUpperCase()} color={colors.surface3} size={54} userId={p.id} /></View>
                      <Text numberOfLines={1} style={styles.contactName}>{p.name}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              )}
              <View style={styles.tiles}>
                <Tile icon="person-circle-outline" label="على صفحتي" onPress={() => setStep("repost")} tone="gold" />
                <Tile icon="add-circle-outline" label="في قصتي" onPress={() => void toStory()} badge={busy === "story" ? "…" : undefined} tone="gold" />
                <Tile icon="chatbubbles-outline" label="ابعت لصاحب" onPress={() => void openSend()} />
                <Tile icon="link-outline" label="انسخ الرابط" onPress={() => void copy()} badge={busy === "copy" ? "…" : undefined} />
                <Tile icon="share-social-outline" label="خيارات تانية" onPress={() => void systemShare()} />
              </View>

              <View style={styles.linkRow}>
                <Ionicons name="link" size={14} color={colors.muted} />
                <Text style={styles.linkText} numberOfLines={1}>{link}</Text>
              </View>

              <Text style={styles.secTitle}>مشاركة سريعة</Text>
              <Pressable style={styles.row} onPress={() => void systemShare()} accessibilityLabel="مشاركة خارج ونس">
                <Ionicons name="share-outline" size={20} color={colors.goldText} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowText}>مشاركة خارج ونس</Text>
                  <Text style={styles.rowHint}>واتساب · تليجرام · رسايل · أي تطبيق تاني — بالرابط الحقيقي</Text>
                </View>
                <Ionicons name="chevron-back" size={15} color={colors.muted} />
              </Pressable>
              <Pressable style={styles.row} onPress={() => void copy()} accessibilityLabel="نسخ رابط المنشور">
                <Ionicons name="copy-outline" size={20} color={colors.goldText} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowText}>انسخ الرابط</Text>
                  <Text style={styles.rowHint}>{wanasAppLink(path)}</Text>
                </View>
                <Ionicons name="chevron-back" size={15} color={colors.muted} />
              </Pressable>
            </ScrollView>
          )}

          {step === "repost" && (
            <View style={{ gap: 12 }}>
              <TextInput value={caption} onChangeText={setCaption} placeholder="قول حاجة عن المنشور ده..." placeholderTextColor={colors.muted} multiline style={styles.input} />
              <View style={styles.audRow}>
                {AUD.map(([k, l]) => (
                  <Pressable key={k} onPress={() => setAud(k)} style={[styles.chip, aud === k && styles.chipOn]}>
                    <Text style={[styles.chipText, aud === k && { color: colors.ink }]}>{l}</Text>
                  </Pressable>
                ))}
              </View>
              {target.kind === "post" && (
                <View style={styles.orig}>
                  <Text style={styles.origName}>{target.authorName ?? "ونس"}</Text>
                  <Text numberOfLines={2} style={styles.origBody}>{target.body ?? "منشور"}</Text>
                </View>
              )}
              <Pressable onPress={() => void repost()} style={styles.go} accessibilityLabel="انشر">
                {busy === "repost" ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.goText}>انشر</Text>}
              </Pressable>
            </View>
          )}

          {step === "send" && (
            <View style={{ flex: 1, maxHeight: 430 }}>
              <View style={styles.searchBox}>
                <Ionicons name="search" size={16} color={colors.muted} />
                <TextInput value={q} onChangeText={setQ} placeholder="دوّر على صاحب أو شلة" placeholderTextColor={colors.muted} style={styles.searchInput} />
                {!!q && (
                  <Pressable onPress={() => setQ("")} hitSlop={10} accessibilityLabel="مسح البحث">
                    <Ionicons name="close-circle" size={16} color={colors.muted} />
                  </Pressable>
                )}
              </View>
              {loading ? (
                <View style={{ padding: 24, alignItems: "center" }}><ActivityIndicator color={colors.gold} /></View>
              ) : (
                <ScrollView showsVerticalScrollIndicator={false}>
                  {shownPeople.length > 0 && <Text style={styles.secTitle}>أصدقاء</Text>}
                  {shownPeople.map((p) => {
                    const on = !!picked[p.id];
                    return (
                      <Pressable key={p.id} onPress={() => toggle(p.id, "u")} style={styles.row} accessibilityLabel={`اختيار ${p.name}`}>
                        <Avatar initial={(p.name[0] ?? "و").toUpperCase()} color={colors.surface3} size={38} userId={p.id} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.rowText} numberOfLines={1}>{p.name}</Text>
                          {!!p.handle && <Text style={styles.rowHint} numberOfLines={1}>@{p.handle}</Text>}
                        </View>
                        <View style={[styles.check, on && styles.checkOn]}>{on && <Ionicons name="checkmark" size={15} color={colors.ink} />}</View>
                      </Pressable>
                    );
                  })}
                  {shownSquads.length > 0 && <Text style={styles.secTitle}>شلل</Text>}
                  {shownSquads.map((s) => {
                    const on = !!picked[s.id];
                    return (
                      <Pressable key={s.id} onPress={() => toggle(s.id, "s")} style={styles.row} accessibilityLabel={`اختيار شلة ${s.name}`}>
                        <View style={[styles.squadIcon]}><Ionicons name="people" size={18} color={colors.goldText} /></View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.rowText} numberOfLines={1}>{s.name}</Text>
                          <Text style={styles.rowHint}>شلة</Text>
                        </View>
                        <View style={[styles.check, on && styles.checkOn]}>{on && <Ionicons name="checkmark" size={15} color={colors.ink} />}</View>
                      </Pressable>
                    );
                  })}
                  {!shownPeople.length && !shownSquads.length && <Text style={styles.empty}>{q ? "مفيش نتايج بالاسم ده" : "مفيش أصدقاء أو شلل لسه"}</Text>}
                </ScrollView>
              )}
              <Pressable onPress={() => void send()} disabled={!pickedCount || busy === "send"} style={[styles.go, (!pickedCount || busy === "send") && { opacity: 0.5 }]} accessibilityLabel="إرسال">
                {busy === "send" ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.goText}>{pickedCount ? `إرسال (${pickedCount})` : "اختار حد الأول"}</Text>}
              </Pressable>
            </View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    back: { flex: 1, backgroundColor: "rgba(0,0,0,0.58)", justifyContent: "flex-end" },
    sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 14, paddingTop: 8, gap: 8, maxHeight: "92%", borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    grab: { alignSelf: "center", width: 42, height: 4, borderRadius: 2, backgroundColor: colors.surface3, marginBottom: 4 },
    head: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center" },
    title: { color: colors.text, fontSize: 17, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    closeBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
    preview: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: colors.background, borderRadius: 16, padding: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    previewBadge: { width: 30, height: 30, borderRadius: 10, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
    previewAuthor: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 13, textAlign: "right" },
    previewBody: { color: colors.muted, fontSize: 11.5, textAlign: "right", marginTop: 1 },
    tiles: { flexDirection: "row-reverse", gap: 10, paddingVertical: 12, justifyContent: "space-between" },
    tile: { flex: 1, alignItems: "center", gap: 6, minWidth: 60 },
    tileIcon: { width: 62, height: 62, borderRadius: 20, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    searchPill: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: colors.surface2, borderRadius: 22, paddingHorizontal: 16, height: 50, marginTop: 4 },
    searchPillTx: { color: colors.muted, fontSize: 15, fontFamily: "Cairo_400Regular" },
    contactRow: { flexDirection: "row-reverse", gap: 14, paddingVertical: 12, paddingHorizontal: 2 },
    contact: { alignItems: "center", width: 66, gap: 4 },
    contactRing: { padding: 3, borderRadius: 40, borderWidth: 2, borderColor: colors.surface3 },
    contactName: { color: colors.muted, fontSize: 12, fontFamily: "Cairo_400Regular" },
    tileLabel: { color: colors.text, fontSize: 11, textAlign: "center", fontFamily: "Cairo_600SemiBold" },
    tileBadge: { color: colors.muted, fontSize: 10 },
    linkRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6, backgroundColor: colors.background, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    linkText: { color: colors.muted, fontSize: 11, flex: 1, textAlign: "right" },
    secTitle: { color: colors.goldText, fontSize: 11.5, fontFamily: "Cairo_700Bold", textAlign: "right", marginTop: 12, marginBottom: 4 },
    row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingVertical: 9, paddingHorizontal: 4, minHeight: 52 },
    rowText: { color: colors.text, fontSize: 14.5, fontFamily: "Cairo_600SemiBold", textAlign: "right" },
    rowHint: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 1 },
    input: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 12, minHeight: 70, color: colors.text, textAlign: "right", backgroundColor: colors.background, fontFamily: "Cairo_400Regular" },
    audRow: { flexDirection: "row-reverse", gap: 8 },
    chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
    chipOn: { backgroundColor: colors.gold, borderColor: colors.gold },
    chipText: { color: colors.text, fontSize: 12, fontFamily: "Cairo_600SemiBold" },
    orig: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 10, gap: 3, backgroundColor: colors.background },
    origName: { color: colors.text, fontFamily: "Cairo_700Bold", textAlign: "right" },
    origBody: { color: colors.muted, textAlign: "right" },
    go: { backgroundColor: colors.gold, borderRadius: 16, paddingVertical: 13, alignItems: "center", marginTop: 10 },
    goText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    empty: { color: colors.muted, textAlign: "center", padding: 20, fontFamily: "Cairo_400Regular" },
    searchBox: { flexDirection: "row-reverse", alignItems: "center", gap: 8, backgroundColor: colors.background, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    searchInput: { flex: 1, color: colors.text, textAlign: "right", fontSize: 13.5, paddingVertical: 2, fontFamily: "Cairo_400Regular" },
    check: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
    checkOn: { backgroundColor: colors.gold, borderColor: colors.gold },
    squadIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
  })
);
