import { useMediaVersion } from "@/lib/media";
import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, FlatList, ActivityIndicator, Alert, RefreshControl } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { StoryEngage } from "@/components/story-engage";
import { ScreenShell } from "@/components/wanas-ui";
import { WanasVideo } from "@/components/wanas-video";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { publicMediaUrl } from "@/lib/media";
import { errorMessage } from "@/lib/errors";
import { useKeyboardLift } from "@/lib/keyboard-lift";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

type Row = {
  id: string; user_id: string; media_url: string; caption: string | null; allow_comments?: boolean; created_at: string;
  profiles?: { username: string | null; display_name: string | null } | null;
};

/** حكايات العامة — مساحة فيديو منفصلة عن قصص الرئيسية. */
export default function PublicStories() {
  useMediaVersion();
  useThemeContext();
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data: u } = await supabase.auth.getUser();
    setMe(u.user?.id ?? null);
    const { data } = await supabase
      .from("public_stories")
      .select("id, user_id, media_url, allow_comments, caption, created_at, profiles!public_stories_user_id_fkey(username, display_name)")
      .is("deleted_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(40);
    setRows((data ?? []) as unknown as Row[]);
    setLoading(false);
  }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);
  useKeyboardLift(); // شريط الرد نفسه هو اللي بيترفع فوق الكيبورد

  async function remove(r: Row) {
    const { error } = await supabase.from("public_stories").update({ deleted_at: new Date().toISOString() }).eq("id", r.id);
    if (error) Alert.alert("المسح فشل", errorMessage(error)); else void load();
  }
  async function report(r: Row) {
    const { error } = await supabase.from("content_reports").insert({ reporter_id: me, reported_user_id: r.user_id, public_story_id: r.id, kind: "public_story", reason: "بلاغ عن حكاية عامة", status: "open" });
    Alert.alert(error ? "البلاغ فشل" : "وصلنا بلاغك", error ? errorMessage(error) : "الإدارة هتراجع الحكاية.");
  }
  async function hide(r: Row) {
    if (!me) return;
    await supabase.from("muted_users").upsert({ muter_id: me, muted_user_id: r.user_id });
    setRows((x) => x.filter((y) => y.user_id !== r.user_id));
  }

  return (
    <ScreenShell>
      <View style={styles.head}>
        <Text style={styles.title}>حكايات العامة</Text>
        <Pressable onPress={() => router.push("/public-story/new")} style={styles.add} accessibilityLabel="احكي للعامة">
          <Ionicons name="add" size={18} color={colors.ink} />
          <Text style={styles.addText}>احكي للعامة</Text>
        </Pressable>
      </View>
      {loading ? <ActivityIndicator color={colors.goldText} style={{ marginTop: 30 }} /> : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.id}
          refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor={colors.goldText} />}
          contentContainerStyle={{ padding: 14, gap: 16, paddingBottom: 14 }}
          ListEmptyComponent={<Text style={styles.empty}>لسه محدش حكى للعامة. كون أول واحد.</Text>}
          renderItem={({ item }) => {
            const uri = publicMediaUrl(item.media_url);
            return (
              <View style={{ gap: 8 }}>
                <View style={styles.row}>
                  <View style={styles.badge}><Text style={styles.badgeText}>عامة</Text></View>
                  <Text style={styles.name}>{item.profiles?.display_name || item.profiles?.username || "ونس"}</Text>
                </View>
                {uri ? <WanasVideo url={uri} postId={undefined} label={item.profiles?.username ?? undefined} /> : null}
                <StoryEngage me={me} story={{ kind: "public", id: item.id, ownerId: item.user_id, mediaUrl: item.media_url, mediaType: "video", caption: item.caption, allowComments: item.allow_comments }} />
                {!!item.caption && <Text style={styles.cap}>{item.caption}</Text>}
                <View style={styles.row}>
                  {item.user_id === me ? (
                    <Pressable onPress={() => void remove(item)}><Text style={styles.link}>امسح حكايتي</Text></Pressable>
                  ) : (
                    <>
                      <Pressable onPress={() => void report(item)}><Text style={styles.link}>بلّغ</Text></Pressable>
                      <Pressable onPress={() => void hide(item)}><Text style={styles.link}>ارتاح من صاحبها</Text></Pressable>
                    </>
                  )}
                </View>
              </View>
            );
          }}
        />
      )}
    </ScreenShell>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  head: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center", padding: 14 },
  title: { color: colors.text, fontSize: 20, fontWeight: "800" },
  add: { flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: colors.gold, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  addText: { color: colors.ink, fontWeight: "800", fontSize: 12 },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 14 },
  badge: { backgroundColor: colors.gold, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { color: colors.ink, fontSize: 10.5, fontWeight: "800" },
  name: { color: colors.text, fontWeight: "700" },
  cap: { color: colors.text, textAlign: "right" },
  link: { color: colors.goldText, fontSize: 12 },
  empty: { color: colors.muted, textAlign: "center", marginTop: 40 },
}));
