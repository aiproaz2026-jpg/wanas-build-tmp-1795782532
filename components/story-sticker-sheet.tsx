import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Image, Modal, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { KeyboardAvoid } from "@/components/keyboard-avoid";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { publicMediaUrl } from "@/lib/media";
import { fetchGifs, type Gif } from "@/components/gif-picker";
import { useStickers } from "@/components/sticker-picker";
import { FEELING_GROUPS, isFav, loadFavs, loadRecent, pushRecent, toggleFav, type FavItem } from "@/lib/sticker-data";
import { themedStyles } from "@/lib/theme-runtime";

/**
 * شيت الملصقات للقصة (أوسع من فيسبوك):
 * ⭐ المفضلة + الأحدث · مشاعر (إيموجي مجمّعة بالشعور) · أفاتار (صور أصدقائك وصورتك) · GIF (بحث + الأكثر رواجًا) · ستيكرات ونس.
 * ضغطة طويلة = إضافة/إزالة من المفضلة.
 */
type Tab = "fav" | "feel" | "avatar" | "gif" | "wanas";
const TABS: { key: Tab; label: string; icon: React.ComponentProps<typeof Ionicons>["name"] }[] = [
  { key: "fav", label: "المفضلة", icon: "star" },
  { key: "feel", label: "مشاعر", icon: "happy-outline" },
  { key: "avatar", label: "أفاتار", icon: "person-circle-outline" },
  { key: "gif", label: "GIF", icon: "film-outline" },
  { key: "wanas", label: "ونس", icon: "sparkles-outline" },
];

export function StorySheetPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (item: FavItem) => void }) {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>("feel");
  const [favs, setFavs] = useState<FavItem[]>([]);
  const [recent, setRecent] = useState<FavItem[]>([]);
  const [group, setGroup] = useState(FEELING_GROUPS[0].key);
  const [avatars, setAvatars] = useState<{ id: string; name: string; url: string }[]>([]);
  const [gifs, setGifs] = useState<Gif[]>([]);
  const [q, setQ] = useState("");
  const [gifLoading, setGifLoading] = useState(false);
  const [gifErr, setGifErr] = useState<string | null>(null);
  const { items: wanasStickers, loading: wl, load: loadWanas } = useStickers();

  useEffect(() => {
    if (!visible) return;
    void loadFavs().then(setFavs);
    void loadRecent().then(setRecent);
  }, [visible]);

  useEffect(() => {
    if (!visible || tab !== "avatar" || avatars.length) return;
    void (async () => {
      const uid = (await supabase.auth.getUser()).data.user?.id;
      if (!uid) return;
      const { data: fr } = await supabase.from("friends").select("user_a, user_b").or(`user_a.eq.${uid},user_b.eq.${uid}`).limit(80);
      const ids = Array.from(new Set([uid, ...(fr ?? []).map((r) => (r.user_a === uid ? r.user_b : r.user_a) as string)]));
      const { data } = await supabase.from("profiles").select("id, display_name, username, avatar_url").in("id", ids);
      setAvatars(
        (data ?? [])
          .map((p) => ({ id: p.id as string, name: (p.display_name || p.username || "") as string, url: p.avatar_url ? (p.avatar_url.startsWith("http") ? p.avatar_url : publicMediaUrl(p.avatar_url) ?? "") : "" }))
          .filter((p) => !!p.url),
      );
    })();
  }, [visible, tab, avatars.length]);

  const loadGif = useCallback(async (query: string) => {
    setGifLoading(true);
    setGifErr(null);
    const r = await fetchGifs(query, 0);
    setGifs(r.gifs);
    setGifErr(r.error);
    setGifLoading(false);
  }, []);
  useEffect(() => {
    if (!visible || tab !== "gif") return;
    const t = setTimeout(() => void loadGif(q), 350);
    return () => clearTimeout(t);
  }, [visible, tab, q, loadGif]);
  useEffect(() => { if (visible && tab === "wanas") void loadWanas(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [visible, tab]);

  const pick = (item: FavItem) => {
    void pushRecent(item);
    onPick(item);
    onClose();
  };
  const star = async (item: FavItem) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    setFavs(await toggleFav(item));
  };
  const emojiItem = (e: string): FavItem => ({ kind: "emoji", emoji: e });
  const cur = useMemo(() => FEELING_GROUPS.find((g) => g.key === group) ?? FEELING_GROUPS[0], [group]);

  const Cell = ({ item, children, big }: { item: FavItem; children: React.ReactNode; big?: boolean }) => (
    <Pressable onPress={() => pick(item)} onLongPress={() => void star(item)} delayLongPress={350} style={[styles.cell, big && styles.cellBig]} accessibilityHint="ضغطة طويلة للمفضلة">
      {children}
      {isFav(favs, item) && <Ionicons name="star" size={11} color={colors.goldText} style={styles.favDot} />}
    </Pressable>
  );
  const renderFavItem = (it: FavItem, i: number) =>
    it.kind === "emoji" ? (
      <Cell key={`e${i}`} item={it}><Text style={styles.emoji}>{it.emoji}</Text></Cell>
    ) : (
      <Cell key={`i${i}`} item={it} big><Image source={{ uri: it.url }} style={styles.img} resizeMode="cover" /></Cell>
    );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoid behavior="padding" style={styles.backdrop}>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(14, insets.bottom + 8) }]}>
          <View style={styles.handle} />
          <View style={styles.tabs}>
            {TABS.map((t) => (
              <Pressable key={t.key} onPress={() => setTab(t.key)} style={[styles.tab, tab === t.key && styles.tabOn]}>
                <Ionicons name={t.icon} size={16} color={tab === t.key ? colors.ink : colors.text} />
                <Text style={[styles.tabText, tab === t.key && { color: colors.ink, fontWeight: "bold" }]}>{t.label}</Text>
              </Pressable>
            ))}
          </View>

          {tab === "fav" && (
            <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
              <Text style={styles.sec}>المفضلة</Text>
              {favs.length ? <View style={styles.grid}>{favs.map(renderFavItem)}</View> : <Text style={styles.empty}>مفيش مفضلة لسه. اضغط ضغطة طويلة على أي ملصق عشان يتحط هنا.</Text>}
              <Text style={styles.sec}>استخدمتهم قريب</Text>
              {recent.length ? <View style={styles.grid}>{recent.map(renderFavItem)}</View> : <Text style={styles.empty}>لسه ما استخدمتش ملصقات.</Text>}
            </ScrollView>
          )}

          {tab === "feel" && (
            <View style={{ flex: 1 }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.groupRow}>
                {FEELING_GROUPS.map((g) => (
                  <Pressable key={g.key} onPress={() => setGroup(g.key)} style={[styles.groupChip, group === g.key && styles.groupOn]}>
                    <Text style={{ fontSize: 16 }}>{g.icon}</Text>
                    <Text style={[styles.groupText, group === g.key && { color: colors.ink, fontWeight: "bold" }]}>{g.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>
              <ScrollView contentContainerStyle={[styles.grid, { paddingBottom: 24 }]}>{cur.items.map((e) => renderFavItem(emojiItem(e), 0)).map((el, i) => React.cloneElement(el, { key: `${cur.key}${i}` }))}</ScrollView>
            </View>
          )}

          {tab === "avatar" && (
            <ScrollView contentContainerStyle={[styles.grid, { paddingBottom: 24 }]}>
              {avatars.length === 0 && <Text style={styles.empty}>بنجيب صور أصحابك…</Text>}
              {avatars.map((a) => (
                <Cell key={a.id} item={{ kind: "image", url: a.url, label: a.name }} big>
                  <Image source={{ uri: a.url }} style={[styles.img, { borderRadius: 40 }]} resizeMode="cover" />
                  <Text numberOfLines={1} style={styles.avName}>{a.name}</Text>
                </Cell>
              ))}
            </ScrollView>
          )}

          {tab === "gif" && (
            <View style={{ flex: 1 }}>
              <TextInput value={q} onChangeText={setQ} placeholder="دوّر على GIF… (من غير بحث: الأكثر رواجًا)" placeholderTextColor={colors.muted} style={styles.search} textAlign="right" />
              {gifLoading && <ActivityIndicator color={colors.goldText} style={{ marginTop: 14 }} />}
              {!!gifErr && !gifLoading && <Text style={styles.empty}>{gifErr}</Text>}
              {!q.trim() && !gifLoading && !gifErr && <Text style={styles.sec}>الأكثر رواجًا</Text>}
              <FlatList
                data={gifs}
                keyExtractor={(g) => g.id}
                numColumns={3}
                contentContainerStyle={{ gap: 6, paddingVertical: 8 }}
                columnWrapperStyle={{ gap: 6 }}
                renderItem={({ item }) => (
                  <Pressable style={styles.gifCell} onPress={() => pick({ kind: "image", url: item.url, label: item.title })} onLongPress={() => void star({ kind: "image", url: item.url, label: item.title })} delayLongPress={350}>
                    <Image source={{ uri: item.preview }} style={styles.img} resizeMode="cover" />
                  </Pressable>
                )}
              />
              <Text style={styles.credit}>GIFs powered by GIPHY</Text>
            </View>
          )}

          {tab === "wanas" && (
            <ScrollView contentContainerStyle={[styles.grid, { paddingBottom: 24 }]}>
              {wl && <ActivityIndicator color={colors.goldText} />}
              {!wl && wanasStickers.length === 0 && <Text style={styles.empty}>مفيش ستيكرات ونس لسه.</Text>}
              {wanasStickers.filter((s) => !!s.url).map((s) => (
                <Cell key={s.id} item={{ kind: "image", url: s.url as string, label: s.label ?? undefined }} big>
                  <Image source={{ uri: s.url as string }} style={styles.img} resizeMode="contain" />
                </Cell>
              ))}
            </ScrollView>
          )}
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)" },
    sheet: { backgroundColor: colors.background, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 14, height: "68%" },
    handle: { alignSelf: "center", width: 42, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 10 },
    tabs: { flexDirection: "row-reverse", gap: 6, marginBottom: 10 },
    tab: { flex: 1, alignItems: "center", gap: 2, paddingVertical: 7, borderRadius: 14, backgroundColor: colors.surface },
    tabOn: { backgroundColor: colors.gold },
    tabText: { color: colors.text, fontSize: 11 },
    sec: { color: colors.goldText, fontSize: 12.5, textAlign: "right", marginVertical: 8, fontFamily: "Cairo_700Bold" },
    empty: { color: colors.muted, fontSize: 12, textAlign: "center", marginVertical: 14, lineHeight: 18 },
    grid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8, justifyContent: "flex-start" },
    cell: { width: 52, height: 52, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface },
    cellBig: { width: 80, height: 92, padding: 4 },
    emoji: { fontSize: 30 },
    img: { width: "100%", height: "100%", borderRadius: 10 },
    avName: { color: colors.muted, fontSize: 10, marginTop: 2, maxWidth: 76 },
    favDot: { position: "absolute", top: 3, left: 4 },
    groupRow: { flexDirection: "row-reverse", gap: 8, paddingBottom: 10 },
    groupChip: { flexDirection: "row-reverse", alignItems: "center", gap: 5, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
    groupOn: { backgroundColor: colors.gold, borderColor: colors.gold },
    groupText: { color: colors.text, fontSize: 12 },
    search: { backgroundColor: colors.surface, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 9, color: colors.text, borderWidth: 1, borderColor: colors.border },
    gifCell: { flex: 1 / 3, aspectRatio: 1, borderRadius: 10, overflow: "hidden", backgroundColor: colors.surface3 },
    credit: { color: colors.muted, fontSize: 10, textAlign: "center", marginTop: 4 },
  }),
);
