import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { RefreshControl } from "@/components/sound-refresh-control";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { PostCard, type FeedPost } from "@/components/post-card";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { myId } from "@/lib/social";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

/** المحفوظات — منشورات حقيقية اتخزنت في `saves` وبتُعرض بنفس كارت المنشور. */
export default function SavedScreen() {
  useThemeContext();
  const router = useRouter();
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cols, setCols] = useState<string[]>([]);
  const [map, setMap] = useState<Record<string, string>>({});
  const [active, setActive] = useState<string>("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [picking, setPicking] = useState<string | null>(null);
  useEffect(() => { void AsyncStorage.getItem("wanas:save-cols").then((r) => { if (r) try { const j = JSON.parse(r) as { cols: string[]; map: Record<string, string> }; setCols(j.cols); setMap(j.map); } catch { /* تجاهل */ } }); }, []);
  const persist = (c: string[], m: Record<string, string>) => { setCols(c); setMap(m); void AsyncStorage.setItem("wanas:save-cols", JSON.stringify({ cols: c, map: m })).catch(() => undefined); };
  const shown = active ? posts.filter((p) => map[p.id] === active) : posts;

  const load = useCallback(async () => {
    try {
      const uid = await myId();
      if (!uid) return;
      const { data: saves } = await supabase
        .from("saves")
        .select("post_id, created_at")
        .eq("user_id", uid)
        .order("created_at", { ascending: false })
        .limit(100);
      const ids = (saves ?? []).map((s: { post_id: string }) => s.post_id);
      if (ids.length === 0) {
        setPosts([]);
        return;
      }
      const { data } = await supabase
        .from("posts")
        .select("id, author_id, body, media_type, media_url, media, created_at, likes_count, comments_count, views_count, allow_comments, audience, profiles!posts_author_id_fkey(username, display_name, is_verified, verification_tone)")
        .in("id", ids)
        .is("deleted_at", null);
      const order = new Map(ids.map((id: string, i: number) => [id, i]));
      setPosts(((data ?? []) as unknown as FeedPost[]).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ScreenShell>
      <View style={styles.topBar}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/guide"))} hitSlop={10}>
          <Ionicons name="arrow-forward" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>المحفوظات</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.colRow}>
        <Pressable onPress={() => setActive("")} style={[styles.chip, !active && styles.chipOn]}><Text style={[styles.chipTx, !active && styles.chipTxOn]}>الكل</Text></Pressable>
        {cols.map((c) => (<Pressable key={c} onPress={() => setActive(c)} style={[styles.chip, active === c && styles.chipOn]}><Text style={[styles.chipTx, active === c && styles.chipTxOn]}>{c}</Text></Pressable>))}
        {adding ? (
          <TextInput value={newName} onChangeText={setNewName} autoFocus placeholder="اسم المجموعة" placeholderTextColor={colors.muted} style={styles.input} maxLength={24}
            onSubmitEditing={() => { const n = newName.trim(); if (n && !cols.includes(n)) persist([...cols, n], map); setNewName(""); setAdding(false); }} />
        ) : (
          <Pressable onPress={() => setAdding(true)} style={styles.chip}><Text style={styles.chipTx}>+ مجموعة</Text></Pressable>
        )}
      </ScrollView>
      {loading ? (
        <ActivityIndicator color={colors.goldText} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(p) => p.id}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={colors.goldText} />}
          ListEmptyComponent={<Text style={styles.empty}>مفيش محفوظات — احفظ أي منشور من قائمة ⋯ هيظهر هنا.</Text>}
          renderItem={({ item }) => (
            <View style={{ gap: 6 }}>
              <PostCard post={item} />
              <Pressable onPress={() => setPicking(picking === item.id ? null : item.id)} style={styles.moveBtn}><Text style={styles.chipTx}>{map[item.id] ? `المجموعة: ${map[item.id]}` : "حطه في مجموعة"}</Text></Pressable>
              {picking === item.id && (
                <View style={styles.pickRow}>
                  {cols.length === 0 && <Text style={styles.empty2}>اعمل مجموعة الأول من فوق.</Text>}
                  {cols.map((c) => (<Pressable key={c} onPress={() => { persist(cols, { ...map, [item.id]: c }); setPicking(null); }} style={[styles.chip, map[item.id] === c && styles.chipOn]}><Text style={[styles.chipTx, map[item.id] === c && styles.chipTxOn]}>{c}</Text></Pressable>))}
                  {!!map[item.id] && <Pressable onPress={() => { const m = { ...map }; delete m[item.id]; persist(cols, m); setPicking(null); }} style={styles.chip}><Text style={styles.chipTx}>شيله من المجموعة</Text></Pressable>}
                </View>
              )}
            </View>
          )}
        />
      )}
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_900Black", fontWeight: "900" },
    colRow: { flexDirection: "row-reverse", gap: 8, paddingHorizontal: 16, paddingBottom: 6, alignItems: "center" },
    chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface2 },
    chipOn: { backgroundColor: colors.gold, borderColor: colors.goldText },
    chipTx: { color: colors.text, fontSize: 12.5, fontFamily: "Cairo_700Bold" },
    chipTxOn: { color: colors.ink },
    input: { minWidth: 120, color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5, textAlign: "right" },
    moveBtn: { alignSelf: "flex-end", paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
    pickRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
    empty2: { color: colors.muted, fontSize: 12 },
    empty: { color: colors.muted, fontSize: 12.5, textAlign: "center", marginTop: 40 },
  }),
);
