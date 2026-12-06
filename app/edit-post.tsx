import { useMediaVersion } from "@/lib/media";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, Modal, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Pressable } from "@/components/sound-pressable";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";
import { showSnack } from "@/lib/dialog";
import { errorMessage } from "@/lib/errors";
import { publicMediaUrl, pickMediaMulti, type PickedMedia } from "@/lib/media";
import { uploadWithProgress } from "@/lib/upload";
import { MAX_POST_MEDIA, postMediaItems, type PostMediaItem } from "@/lib/post-media-items";
import { removeStoredMedia } from "@/lib/storage-cleanup";
import { TagPeopleSheet, type TaggedPerson } from "@/components/post-tags";

type Cell = { key: string; old?: PostMediaItem; fresh?: PickedMedia; tags: TaggedPerson[] };

let seq = 0;
const nk = () => `c${++seq}`;

/**
 * تعديل منشور منشور: حذف عنصر، استبداله، إضافة عناصر (لحد 20)، ترتيب، وتعديل الوسوم.
 * الوسوم بتفضل مع عنصرها. لازم يفضل عنصر واحد على الأقل أو المنشور يتحوّل لنصّي/يتحذف بتأكيد.
 */
export default function EditPostScreen() {
  useMediaVersion();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [meId, setMeId] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [cells, setCells] = useState<Cell[]>([]);
  const [original, setOriginal] = useState<PostMediaItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tagFor, setTagFor] = useState<string | null>(null);
  const [lastAsk, setLastAsk] = useState<string | null>(null);
  const [replaceKey, setReplaceKey] = useState<string | null>(null);
  const [keepAsk, setKeepAsk] = useState<{ key: string; pick: PickedMedia } | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      const uid = u.user?.id ?? null;
      const { data } = await supabase.from("posts").select("id, author_id, body, media_url, media_type, media").eq("id", id).is("deleted_at", null).maybeSingle();
      if (!live) return;
      if (!data || data.author_id !== uid) {
        setError("المنشور مش متاح للتعديل");
        setLoading(false);
        return;
      }
      setMeId(uid);
      setBody(data.body ?? "");
      const items = postMediaItems(data as never);
      setOriginal(items);
      setCells(items.map((it) => ({ key: nk(), old: it, tags: (it.tags ?? []) as TaggedPerson[] })));
      setLoading(false);
    })();
    return () => { live = false; };
  }, [id]);

  const tagCell = useMemo(() => cells.find((c) => c.key === tagFor) ?? null, [cells, tagFor]);

  async function addMore() {
    if (cells.length >= MAX_POST_MEDIA) return;
    const picked = await pickMediaMulti(MAX_POST_MEDIA - cells.length);
    const ok = picked.filter((m) => (m.mime.startsWith("image") || m.mime.startsWith("video")) && (m.size ?? 0) <= 50 * 1024 * 1024 && !(m.mime.startsWith("video") && (m.duration ?? 0) > 90));
    if (ok.length < picked.length) setError("فيه عناصر اتشالت (أكبر من ٥٠ ميجا أو فيديو أطول من ٩٠ ثانية).");
    else setError(null);
    setCells((p) => [...p, ...ok.map((m) => ({ key: nk(), fresh: m, tags: [] }))].slice(0, MAX_POST_MEDIA));
  }

  async function replace(key: string) {
    setReplaceKey(key);
    const picked = await pickMediaMulti(1);
    setReplaceKey(null);
    const m = picked[0];
    if (!m) return;
    if (!(m.mime.startsWith("image") || m.mime.startsWith("video"))) return;
    const cell = cells.find((c) => c.key === key);
    if (cell?.tags.length) setKeepAsk({ key, pick: m });
    else applyReplace(key, m, false);
  }

  function applyReplace(key: string, m: PickedMedia, keepTags: boolean) {
    setCells((p) => p.map((c) => (c.key === key ? { key: c.key, fresh: m, tags: keepTags ? c.tags : [] } : c)));
    setKeepAsk(null);
  }

  function removeCell(key: string) {
    if (cells.length <= 1) { setLastAsk(key); return; }
    setCells((p) => p.filter((c) => c.key !== key));
  }

  function move(key: string, dir: -1 | 1) {
    setCells((p) => {
      const i = p.findIndex((c) => c.key === key);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= p.length) return p;
      const n = [...p];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  }

  function addTags(key: string, people: TaggedPerson[]) {
    setCells((p) => p.map((c) => (c.key === key ? { ...c, tags: [...c.tags, ...people.filter((x) => !c.tags.some((t) => t.id === x.id))] } : c)));
  }
  function removeTag(key: string, pid: string) {
    setCells((p) => p.map((c) => (c.key === key ? { ...c, tags: c.tags.filter((t) => t.id !== pid) } : c)));
  }

  async function save(mode: "keep" | "text" = "keep") {
    if (!meId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const list = mode === "text" ? [] : cells;
      if (!list.length && !body.trim()) throw new Error("اكتب نص للمنشور الأول لو هتشيل كل الميديا");
      const out: PostMediaItem[] = [];
      let failed = 0;
      for (const c of list) {
        const tags = c.tags.map((t) => ({ id: t.id, username: t.username, name: t.name ?? null }));
        if (c.old && !c.fresh) { out.push({ ...c.old, tags: tags.length ? tags : undefined }); continue; }
        const m = c.fresh as PickedMedia;
        try {
          const url = await uploadWithProgress(meId, m);
          out.push({
            url,
            type: m.mime.startsWith("video") ? "video" : "image",
            ...(m.duration ? { dur: m.duration } : {}),
            ...(m.w && m.h ? { w: m.w, h: m.h } : {}),
            ...(tags.length ? { tags } : {}),
          });
        } catch {
          failed++;
          // رفع البديل فشل: نرجّع العنصر الأصلي بدل ما يتشال من المنشور ويتمسح من التخزين
          if (c.old) out.push({ ...c.old, tags: tags.length ? tags : undefined });
        }
      }
      if (list.length && !out.length) throw new Error("مقدرناش نرفع العناصر الجديدة — جرّب تاني");
      const patch = {
        body: body.trim(),
        edited_at: new Date().toISOString(),
        media: (out.length ? out : null) as unknown as never,
        media_url: out[0]?.url ?? null,
        media_type: out[0]?.type ?? null,
      };
      const { error: e } = await supabase.from("posts").update(patch).eq("id", id);
      if (e) throw e;
      // إشعار وسم لكل شخص اتضاف جديد بس — بنقرأ الوسوم المحفوظة فعليًا (تريجر tag_privacy بيشيل اللي مش مسموح بيه)
      const { data: stored } = await supabase.from("posts").select("media, media_url, media_type").eq("id", id).maybeSingle();
      const storedItems = postMediaItems(stored as never);
      const before = new Set(original.flatMap((o) => (o.tags ?? []).map((t) => t.id)));
      const fresh = Array.from(new Set(storedItems.flatMap((o) => (o.tags ?? []).map((t) => t.id)))).filter((x) => x !== meId && !before.has(x));
      if (fresh.length) {
        await supabase.from("notifications").insert(fresh.map((rid) => ({ recipient_id: rid, actor_id: meId, kind: "tag", payload: { post: id, text: body.slice(0, 120) } })));
      }
      // امسح الملفات اللي اتشالت/اتبدلت (بعد ما الحفظ نجح، ومش اللي لسه مستخدم)
      const keep = new Set(storedItems.map((o) => o.url));
      void removeStoredMedia(meId, original.map((o) => o.url).filter((u) => !keep.has(u)));
      showSnack(failed ? `اتحفظ. ${failed} عنصر ماترفعش` : "اتحفظ التعديل");
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function deleteWhole() {
    setBusy(true);
    const { error: e } = await supabase.from("posts").update({ deleted_at: new Date().toISOString() }).eq("id", id);
    setBusy(false);
    if (e) { setError(errorMessage(e)); return; }
    showSnack("المنشور اتحذف");
    router.replace("/(tabs)" as never);
  }

  if (loading) return <ScreenShell><View style={styles.center}><ActivityIndicator color={colors.gold} /></View></ScreenShell>;

  return (
    <ScreenShell keyboardManaged>
      <View style={styles.bar}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="رجوع"><Ionicons name="close" size={24} color={colors.text} /></Pressable>
        <Text style={styles.title}>تعديل المنشور</Text>
        <Pressable style={[styles.saveBtn, busy && { opacity: 0.6 }]} onPress={() => void save()} disabled={busy}>
          {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.saveText}>حفظ</Text>}
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <TextInput style={styles.input} value={body} onChangeText={setBody} multiline placeholder="اكتب حاجة عن المنشور" placeholderTextColor={colors.muted} textAlign="right" />
        {cells.length > 0 && (
          <View style={styles.box}>
            <View style={styles.head}>
              <Text style={styles.boxTitle}>العناصر</Text>
              <Text style={styles.count}>{`${cells.length}/${MAX_POST_MEDIA}`}</Text>
            </View>
            <View style={styles.grid}>
              {cells.map((c, i) => {
                const uri = c.fresh ? c.fresh.uri : publicMediaUrl(c.old?.url) ?? "";
                const isVideo = c.fresh ? c.fresh.mime.startsWith("video") : c.old?.type === "video";
                return (
                  <View key={c.key} style={styles.cell}>
                    {isVideo ? (
                      <View style={[styles.thumb, styles.videoThumb]}><Ionicons name="play" size={26} color="#fff" /></View>
                    ) : (
                      <Image source={{ uri }} style={styles.thumb} resizeMode="cover" />
                    )}
                    <View style={styles.order}><Text style={styles.orderText}>{i + 1}</Text></View>
                    {!c.old && <View style={styles.newBadge}><Text style={styles.newText}>جديد</Text></View>}
                    <Pressable style={styles.rm} onPress={() => removeCell(c.key)} accessibilityLabel="شيل العنصر"><Ionicons name="close" size={14} color="#fff" /></Pressable>
                    <View style={styles.row}>
                      <Pressable style={styles.mini} onPress={() => void replace(c.key)} accessibilityLabel="بدّل العنصر">
                        {replaceKey === c.key ? <ActivityIndicator size="small" color={colors.ink} /> : <Ionicons name="swap-horizontal" size={14} color={colors.ink} />}
                      </Pressable>
                      <Pressable style={styles.mini} onPress={() => setTagFor(c.key)} accessibilityLabel="الوسوم">
                        <Ionicons name="pricetag-outline" size={14} color={colors.ink} />
                        {c.tags.length > 0 && <Text style={styles.miniText}>{c.tags.length}</Text>}
                      </Pressable>
                      {i > 0 && (
                        <Pressable style={styles.mini} onPress={() => move(c.key, -1)} accessibilityLabel="قدّم">
                          <Ionicons name="arrow-forward" size={14} color={colors.ink} />
                        </Pressable>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
            {tagCell && tagCell.tags.length > 0 && (
              <View style={styles.tagsBox}>
                <Text style={styles.tagsTitle}>{`متوسمين على العنصر ${cells.findIndex((c) => c.key === tagCell.key) + 1}`}</Text>
                <View style={styles.tagsRow}>
                  {tagCell.tags.map((t) => (
                    <View key={t.id} style={styles.tagPill}>
                      <Text style={styles.tagName}>{`@${t.username}`}</Text>
                      <Pressable onPress={() => removeTag(tagCell.key, t.id)} hitSlop={8} accessibilityLabel="شيل الوسم"><Ionicons name="close" size={13} color={colors.muted} /></Pressable>
                    </View>
                  ))}
                </View>
              </View>
            )}
            <Pressable style={[styles.add, cells.length >= MAX_POST_MEDIA && { opacity: 0.55 }]} onPress={() => void addMore()} disabled={cells.length >= MAX_POST_MEDIA}>
              <Ionicons name="add" size={18} color={colors.goldText} />
              <Text style={styles.addText}>{cells.length >= MAX_POST_MEDIA ? `وصلت للحد (${MAX_POST_MEDIA} عنصر)` : `زوّد صور أو فيديو (${cells.length} من ${MAX_POST_MEDIA})`}</Text>
            </Pressable>
          </View>
        )}
        {cells.length === 0 && (
          <Pressable style={styles.add} onPress={() => void addMore()}>
            <Ionicons name="add" size={18} color={colors.goldText} />
            <Text style={styles.addText}>زوّد صور أو فيديو</Text>
          </Pressable>
        )}
        {!!error && <Text style={styles.err}>{error}</Text>}
        <Text style={styles.hint}>الوسوم بتفضل مع العنصر بتاعها. لو شلت عنصر وسومه بتتشال معاه.</Text>
      </ScrollView>

      <TagPeopleSheet visible={!!tagFor && !!tagCell} onClose={() => setTagFor(null)} already={(tagCell?.tags ?? []).map((t) => t.id)} onDone={(p) => { if (tagFor) addTags(tagFor, p); setTagFor(null); }} />

      <Modal visible={!!keepAsk} transparent animationType="fade" onRequestClose={() => setKeepAsk(null)}>
        <View style={styles.backdrop}><View style={styles.sheet}>
          <Text style={styles.sheetTitle}>العنصر ده عليه وسوم</Text>
          <Text style={styles.sheetSub}>تفضّل الوسوم على العنصر الجديد؟</Text>
          <Pressable style={styles.sheetPrimary} onPress={() => keepAsk && applyReplace(keepAsk.key, keepAsk.pick, true)}><Text style={styles.sheetPrimaryText}>سيب الوسوم</Text></Pressable>
          <Pressable style={styles.sheetBtn} onPress={() => keepAsk && applyReplace(keepAsk.key, keepAsk.pick, false)}><Text style={styles.sheetBtnText}>شيل الوسوم</Text></Pressable>
          <Pressable style={styles.sheetBtn} onPress={() => setKeepAsk(null)}><Text style={styles.sheetBtnText}>إلغاء</Text></Pressable>
        </View></View>
      </Modal>

      <Modal visible={!!lastAsk} transparent animationType="fade" onRequestClose={() => setLastAsk(null)}>
        <View style={styles.backdrop}><View style={styles.sheet}>
          <Text style={styles.sheetTitle}>ده آخر عنصر في المنشور</Text>
          <Text style={styles.sheetSub}>تحب نعمل إيه؟</Text>
          <Pressable style={styles.sheetPrimary} onPress={() => { setLastAsk(null); void save("text"); }}><Text style={styles.sheetPrimaryText}>حوّله لمنشور نصّي</Text></Pressable>
          <Pressable style={styles.sheetBtn} onPress={() => { setLastAsk(null); void deleteWhole(); }}><Text style={[styles.sheetBtnText, { color: "#e5484d" }]}>احذف المنشور كله</Text></Pressable>
          <Pressable style={styles.sheetBtn} onPress={() => setLastAsk(null)}><Text style={styles.sheetBtnText}>إلغاء</Text></Pressable>
        </View></View>
      </Modal>
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    center: { flex: 1, alignItems: "center", justifyContent: "center" },
    bar: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 10 },
    title: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold" },
    saveBtn: { minWidth: 64, height: 36, borderRadius: 18, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
    saveText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontSize: 14 },
    body: { padding: 16, gap: 14 },
    input: { minHeight: 90, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, padding: 12, fontSize: 15, textAlignVertical: "top" },
    box: { gap: 10, padding: 12, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
    head: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center" },
    boxTitle: { color: colors.text, fontSize: 13.5, fontFamily: "Cairo_700Bold" },
    count: { color: colors.muted, fontSize: 11.5 },
    grid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
    cell: { width: "31.2%", aspectRatio: 1, borderRadius: 12, overflow: "hidden", backgroundColor: colors.surface2 },
    thumb: { width: "100%", height: "100%" },
    videoThumb: { alignItems: "center", justifyContent: "center", backgroundColor: "#1d1b26" },
    order: { position: "absolute", top: 5, right: 5, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: "rgba(255,255,255,0.92)", alignItems: "center", justifyContent: "center" },
    orderText: { color: colors.ink, fontSize: 11, fontFamily: "Cairo_700Bold" },
    newBadge: { position: "absolute", top: 5, left: 30, paddingHorizontal: 6, height: 18, borderRadius: 9, backgroundColor: colors.gold, justifyContent: "center" },
    newText: { color: colors.ink, fontSize: 9.5, fontFamily: "Cairo_700Bold" },
    rm: { position: "absolute", top: 4, left: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(0,0,0,0.62)", alignItems: "center", justifyContent: "center" },
    row: { position: "absolute", bottom: 4, left: 4, right: 4, flexDirection: "row-reverse", gap: 4 },
    mini: { minWidth: 24, height: 22, borderRadius: 8, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 2, paddingHorizontal: 5 },
    miniText: { color: colors.ink, fontSize: 10, fontFamily: "Cairo_700Bold" },
    tagsBox: { gap: 6 },
    tagsTitle: { color: colors.muted, fontSize: 11.5, textAlign: "right" },
    tagsRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6 },
    tagPill: { flexDirection: "row-reverse", alignItems: "center", gap: 6, paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: colors.surface2 },
    tagName: { color: colors.text, fontSize: 12 },
    add: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 46, borderRadius: 14, borderWidth: 1.5, borderColor: colors.goldText, backgroundColor: colors.background },
    addText: { color: colors.goldText, fontSize: 13, fontFamily: "Cairo_700Bold" },
    err: { color: "#e5484d", fontSize: 12.5, textAlign: "right" },
    hint: { color: colors.muted, fontSize: 11.5, textAlign: "right" },
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
    sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, gap: 10 },
    sheetTitle: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold", textAlign: "center" },
    sheetSub: { color: colors.muted, fontSize: 13, textAlign: "center" },
    sheetPrimary: { height: 46, borderRadius: 14, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    sheetPrimaryText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontSize: 14 },
    sheetBtn: { height: 44, borderRadius: 14, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
    sheetBtnText: { color: colors.text, fontFamily: "Cairo_600SemiBold", fontSize: 14 },
  }),
);
