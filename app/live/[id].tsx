import React, { useEffect, useState } from "react";
import { ActivityIndicator, View, Text } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { LiveRoom } from "@/components/live-room";
import { supabase } from "@/lib/supabase";
import { colors } from "@/constants/wanas";

/** شاشة البث المباشر: المضيف بيذيع، والمشاهد بيتفرج. مستقلة عن المجالس والمكالمات. */
export default function LiveScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [info, setInfo] = useState<{ title: string; host: boolean } | null>(null);
  const [gone, setGone] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      const { data } = await supabase.from("majlis_rooms").select("title, host_id, status, ended_at, deleted_at").eq("id", String(id)).maybeSingle();
      if (dead) return;
      if (!data || data.deleted_at) { setGone("البث ده خلص أو مش موجود."); return; }
      if (data.status === "ended" || data.ended_at) { setGone("البث ده خلص أو مش موجود."); return; }
      if (data.host_id === auth.user?.id && data.status !== "live") await supabase.from("majlis_rooms").update({ status: "live", is_live: true }).eq("id", String(id)).then(() => undefined, () => undefined);
      setInfo({ title: String(data.title ?? "بدأ بث مباشر"), host: data.host_id === auth.user?.id });
    })();
    return () => { dead = true; };
  }, [id]);

  async function close() {
    if (info?.host) {
      await supabase.from("majlis_rooms").update({ status: "ended", is_live: false, ended_at: new Date().toISOString() }).eq("id", String(id)).then(() => undefined, () => undefined);
    }
    if (router.canGoBack()) router.back(); else router.replace("/(tabs)");
  }

  return (
    <ScreenShell>
      {!info && !gone && <ActivityIndicator color={colors.goldText} style={{ marginTop: 80 }} />}
      {!!gone && (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 14 }}>
          <Text style={{ color: colors.text, fontSize: 15 }}>{gone}</Text>
          <Text onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))} style={{ color: colors.goldText, fontSize: 14 }}>رجوع</Text>
        </View>
      )}
      {!!info && <LiveRoom id={String(id)} host={info.host} title={info.title} onClose={() => void close()} />}
    </ScreenShell>
  );
}
