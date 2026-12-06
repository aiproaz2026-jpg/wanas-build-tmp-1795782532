import { useMediaVersion } from "@/lib/media";
import { usePullRefresh } from "@/lib/pull-refresh";
import React, { useCallback, useEffect, useState } from "react";
import { IText } from "@/components/app-icon";
import { ActivityIndicator, Alert, FlatList, Image, StyleSheet, Text, TextInput, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { PostMedia } from "@/components/post-media";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { pickImage, publicMediaUrl } from "@/lib/media";
import { uploadWithProgress } from "@/lib/upload";
import { errorMessage } from "@/lib/errors";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

type Cand = { kind: "post" | "story"; ref_id: string; media_url: string | null; media_type: string | null; caption: string | null };
type Item = Cand & { id: string };

/** أبرز ونسة: id=new لإنشاء جديدة (اسم + غلاف + اختيار منشورات/قصص)، أو id الحقيقي للعرض والتعديل والحذف. */
export default function HighlightScreen() {
  useMediaVersion();
  useThemeContext();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === "new";
  const [me, setMe] = useState<string | null>(null);
  const [owner, setOwner] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [cover, setCover] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [cands, setCands] = useState<Cand[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState(isNew);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const key = (c: Cand) => `${c.kind}:${c.ref_id}`;
  const load = useCallback(async () => {
    const uid = (await supabase.auth.getUser()).data.user?.id ?? null;
    setMe(uid);
    if (!isNew) {
      const { data: h } = await supabase.from("wanas_highlights").select("id, owner_id, title, cover_url").eq("id", id).maybeSingle();
      if (h) { setTitle(h.title); setCover(h.cover_url); setOwner(h.owner_id); }
      const { data: it } = await supabase.from("wanas_highlight_items").select("id, kind, ref_id, media_url, media_type, caption").eq("highlight_id", id).order("created_at");
      const list = (it ?? []) as Item[];
      setItems(list);
      setPicked(new Set(list.map(key)));
    } else setOwner(uid);
    setLoading(false);
  }, [id, isNew]);
  const pull = usePullRefresh(() => load());
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);

  const mine = !!me && me === owner;

  useEffect(() => {
    if (!editing || !me) return;
    void (async () => {
      const [p, s] = await Promise.all([
        supabase.from("posts").select("id, body, media_url, media_type").eq("author_id", me).is("deleted_at", null).order("created_at", { ascending: false }).limit(60),
        supabase.from("stories").select("id, caption, media_url, media_type").eq("user_id", me).is("deleted_at", null).order("created_at", { ascending: false }).limit(60),
      ]);
      const a = ((p.data ?? []) as { id: string; body: string | null; media_url: string | null; media_type: string | null }[]).map((r) => ({ kind: "post" as const, ref_id: r.id, media_url: r.media_url, media_type: r.media_type, caption: r.body }));
      const b = ((s.data ?? []) as { id: string; caption: string | null; media_url: string | null; media_type: string | null }[]).map((r) => ({ kind: "story" as const, ref_id: r.id, media_url: r.media_url, media_type: r.media_type, caption: r.caption }));
      setCands([...items, ...a, ...b].filter((c, i, arr) => arr.findIndex((x) => key(x) === key(c)) === i));
    })();
  }, [editing, me]); // eslint-disable-line react-hooks/exhaustive-deps

  async function chooseCover() {
    const img = await pickImage();
    if (!img || !me) return;
    try { setCover(await uploadWithProgress(me, img, () => undefined)); } catch (e) { Alert.alert("الغلاف مش اترفع", errorMessage(e)); }
  }

  async function save() {
    if (!me || busy) return;
    const t = title.trim();
    if (!t) return Alert.alert("اكتب اسم", "اسم الدايرة مطلوب.");
    setBusy(true);
    try {
      let hid = id as string;
      if (isNew) {
        const { data, error } = await supabase.from("wanas_highlights").insert({ owner_id: me, title: t.slice(0, 24), cover_url: cover }).select("id").single();
        if (error) throw error;
        hid = data.id;
      } else {
        const { error } = await supabase.from("wanas_highlights").update({ title: t.slice(0, 24), cover_url: cover }).eq("id", hid);
        if (error) throw error;
      }
      const have = new Set(items.map(key));
      const add = cands.filter((c) => picked.has(key(c)) && !have.has(key(c)));
      const remove = items.filter((c) => !picked.has(key(c)));
      if (add.length) {
        const { error } = await supabase.from("wanas_highlight_items").insert(add.map((c) => ({ highlight_id: hid, owner_id: me, kind: c.kind, ref_id: c.ref_id, media_url: c.media_url, media_type: c.media_type, caption: c.caption?.slice(0, 300) ?? null })));
        if (error) throw error;
      }
      if (remove.length) await supabase.from("wanas_highlight_items").delete().in("id", remove.map((r) => r.id));
      if (isNew) router.replace({ pathname: "/highlight/[id]", params: { id: hid } } as never);
      else { setEditing(false); await load(); }
    } catch (e) {
      Alert.alert("مش اتحفظ", errorMessage(e));
    } finally { setBusy(false); }
  }

  function remove() {
    Alert.alert("مسح الدايرة", "هتتمسح من ركنك (المنشورات والقصص الأصلية مش بتتأثر).", [
      { text: "إلغاء", style: "cancel" },
      { text: "امسح", style: "destructive", onPress: async () => {
        const { error } = await supabase.from("wanas_highlights").delete().eq("id", id);
        if (error) Alert.alert("مش اتمسح", errorMessage(error)); else router.back();
      } },
    ]);
  }

  if (loading) return <ScreenShell><ActivityIndicator color={colors.goldText} style={{ marginTop: 40 }} /></ScreenShell>;

  return (
    <ScreenShell>
      <View style={styles.top}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/(tabs)/profile"))} hitSlop={12}><Ionicons name="arrow-forward" size={24} color={colors.text} /></Pressable>
        <Text style={styles.title} numberOfLines={1}>{editing ? (isNew ? "أبرز ونسة جديدة" : "تعديل أبرز ونسة") : title}</Text>
        {mine && !editing && (<>
          <Pressable onPress={remove} hitSlop={10}><Ionicons name="trash-outline" size={22} color={colors.red} /></Pressable>
          <Pressable onPress={() => setEditing(true)} hitSlop={10}><Ionicons name="create-outline" size={22} color={colors.goldText} /></Pressable>
        </>)}
        {editing && (
          <Pressable onPress={save} disabled={busy} style={styles.save}>{busy ? <ActivityIndicator size="small" color={colors.ink} /> : <Text style={styles.saveText}>حفظ</Text>}</Pressable>
        )}
      </View>
      {editing ? (
        <FlatList {...pull}
          data={cands}
          numColumns={3}
          keyExtractor={key}
          contentContainerStyle={{ padding: 12, gap: 6 }}
          columnWrapperStyle={{ gap: 6 }}
          ListHeaderComponent={
            <View style={{ gap: 10, marginBottom: 10 }}>
              <TextInput value={title} onChangeText={setTitle} maxLength={24} placeholder="اسم الدايرة (مثلًا: سفر)" placeholderTextColor={colors.muted} style={styles.input} textAlign="right" />
              <Pressable onPress={() => void chooseCover()} style={styles.coverBtn}>
                {cover ? <Image source={{ uri: publicMediaUrl(cover) ?? undefined }} style={styles.coverImg} /> : <Ionicons name="image-outline" size={22} color={colors.goldText} />}
                <Text style={styles.coverText}>{cover ? "غيّر الغلاف" : "اختار غلاف"}</Text>
              </Pressable>
              <Text style={styles.sec}>اختار منشورات وقصص ({picked.size})</Text>
            </View>
          }
          renderItem={({ item }) => {
            const url = item.media_type === "image" ? publicMediaUrl(item.media_url) : null;
            const on = picked.has(key(item));
            return (
              <Pressable style={[styles.cell, on && styles.cellOn]} onPress={() => setPicked((s) => { const n = new Set(s); if (n.has(key(item))) n.delete(key(item)); else n.add(key(item)); return n; })}>
                {url ? <Image source={{ uri: url }} style={styles.cellImg} /> : <Text numberOfLines={4} style={styles.cellText}>{item.caption || (item.media_type === "video" ? "فيديو" : "منشور")}</Text>}
                <View style={styles.tag}><Text style={styles.tagText}>{item.kind === "story" ? "قصة" : "منشور"}</Text></View>
                {on && <View style={styles.check}><Ionicons name="checkmark" size={14} color={colors.ink} /></View>}
              </Pressable>
            );
          }}
          ListEmptyComponent={<Text style={styles.empty}>مفيش منشورات أو قصص تضيفها لسه.</Text>}
        />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(i) => i.id}
          contentContainerStyle={{ padding: 14, gap: 14 }}
          renderItem={({ item }) => (
            <View style={styles.card}>
              {!!item.media_url && <PostMedia path={item.media_url} type={item.media_type} />}
              {!!item.caption && <Text style={styles.cap}>{item.caption}</Text>}
            </View>
          )}
          ListEmptyComponent={<Text style={styles.empty}>الدايرة فاضية.</Text>}
        />
      )}
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    top: { flexDirection: "row-reverse", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 12 },
    title: { color: colors.text, fontSize: 19, fontFamily: "Cairo_700Bold", flex: 1, textAlign: "right" },
    save: { backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 8, minWidth: 64, alignItems: "center" },
    saveText: { color: colors.ink, fontFamily: "Cairo_700Bold" },
    input: { color: colors.text, backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12, fontSize: 15 },
    coverBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 10 },
    coverImg: { width: 44, height: 44, borderRadius: 22 },
    coverText: { color: colors.text, fontSize: 13 },
    sec: { color: colors.muted, fontSize: 12, textAlign: "right" },
    cell: { flex: 1, aspectRatio: 1, maxWidth: "33%", borderRadius: 12, overflow: "hidden", backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.border, justifyContent: "center", padding: 4 },
    cellOn: { borderColor: colors.goldText },
    cellImg: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
    cellText: { color: colors.text, fontSize: 10.5, textAlign: "right" },
    tag: { position: "absolute", bottom: 4, left: 4, backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 6, paddingHorizontal: 5 },
    tagText: { color: "#fff", fontSize: 9 },
    check: { position: "absolute", top: 4, right: 4, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    card: { backgroundColor: colors.surface, borderRadius: 18, padding: 10, gap: 8, borderWidth: 1, borderColor: colors.border },
    cap: { color: colors.text, fontSize: 14, textAlign: "right", lineHeight: 22 },
    empty: { color: colors.muted, textAlign: "center", marginTop: 40 },
  }),
);
