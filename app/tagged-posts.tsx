import { useMediaVersion } from "@/lib/media";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Pressable } from "@/components/sound-pressable";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";
import { showSnack } from "@/lib/dialog";
import { publicMediaUrl } from "@/lib/media";
import { postMediaItems } from "@/lib/post-media-items";

type Row = { id: string; body: string | null; media_url: string | null; media_type: string | null; media: unknown; author: string };

/** المنشورات اللي حد وسمني فيها. فتح المنشور بيودّي لصفحته، و«شيل وسمي» بيشيل اسمي بس. */
export default function TaggedPostsScreen() {
  useMediaVersion();
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);

  const load = useCallback(async () => {
    const { data: u } = await supabase.auth.getUser();
    const uid = u.user?.id;
    if (!uid) { setRows([]); return; }
    const { data } = await supabase
      .from("posts")
      .select("id, body, media_url, media_type, media, author_id, profiles!posts_author_id_fkey(username)")
      .is("deleted_at", null)
      .contains("media", [{ tags: [{ id: uid }] }] as never)
      .order("created_at", { ascending: false })
      .limit(60);
    setRows(((data ?? []) as unknown as (Omit<Row, "author"> & { profiles?: { username?: string } | null })[]).map((r) => ({ ...r, author: r.profiles?.username ?? "" })));
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function removeMine(id: string) {
    const { error } = await supabase.rpc("remove_my_tag", { p_post: id });
    if (error) { showSnack("ما قدرناش نشيل وسمك، جرّب تاني"); return; }
    setRows((r) => (r ?? []).filter((x) => x.id !== id));
    showSnack("اتشال وسمك من المنشور");
  }

  return (
    <ScreenShell>
      <View style={styles.bar}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/(tabs)" as never))} hitSlop={12}><Ionicons name="arrow-forward" size={24} color={colors.text} /></Pressable>
        <Text style={styles.title}>متوسم فيها</Text>
      </View>
      {rows === null ? <ActivityIndicator color={colors.goldText} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={styles.body}>
          {rows.length === 0 && <Text style={styles.empty}>محدش وسمك في منشور لسه.</Text>}
          <View style={styles.grid}>
            {rows.map((r) => {
              const first = postMediaItems(r as never)[0];
              const uri = first ? publicMediaUrl(first.url) : null;
              return (
                <View key={r.id} style={styles.cell}>
                  <Pressable style={{ flex: 1 }} onPress={() => router.push({ pathname: "/post/[id]", params: { id: r.id } } as never)} accessibilityRole="button" accessibilityLabel="افتح المنشور">
                    {first?.type === "image" && uri ? <Image source={{ uri }} style={styles.thumb} resizeMode="cover" /> : <View style={[styles.thumb, styles.alt]}><Ionicons name={first ? "play" : "document-text-outline"} size={26} color="#fff" /></View>}
                  </Pressable>
                  {!!r.author && <View style={styles.who}><Text style={styles.whoText} numberOfLines={1}>{`@${r.author}`}</Text></View>}
                  <Pressable style={styles.rm} onPress={() => void removeMine(r.id)} accessibilityLabel="شيل وسمي"><Text style={styles.rmText}>شيل وسمي</Text></Pressable>
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    bar: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_700Bold" },
    body: { padding: 12, paddingBottom: 60 },
    empty: { color: colors.muted, textAlign: "center", marginTop: 40, fontSize: 14 },
    grid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
    cell: { width: "31.8%", aspectRatio: 1, borderRadius: 12, overflow: "hidden", backgroundColor: colors.surface2 },
    thumb: { width: "100%", height: "100%" },
    alt: { alignItems: "center", justifyContent: "center", backgroundColor: "#1d1b26" },
    who: { position: "absolute", top: 5, right: 5, maxWidth: "80%", paddingHorizontal: 7, height: 20, borderRadius: 8, backgroundColor: "rgba(0,0,0,0.62)", justifyContent: "center" },
    whoText: { color: "#fff", fontSize: 10 },
    rm: { position: "absolute", bottom: 5, left: 5, right: 5, height: 22, borderRadius: 8, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    rmText: { color: colors.ink, fontSize: 10.5, fontFamily: "Cairo_700Bold" },
  }),
);
