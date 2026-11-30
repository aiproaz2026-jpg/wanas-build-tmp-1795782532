import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, View, Text } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { LiveRoom } from "@/components/live-room";
import { LiveOverlay } from "@/components/live-overlay";
import { supabase } from "@/lib/supabase";
import { colors } from "@/constants/wanas";

/** شاشة البث المباشر: المضيف بيذيع، والمشاهد بيتفرج ويتفاعل. مستقلة عن المجالس والمكالمات (جداول live_sessions). */
export default function LiveScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [info, setInfo] = useState<{ title: string; host: boolean; legacy: boolean } | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [bump, setBump] = useState(0);
  const pendingLikes = useRef<Record<string, number>>({});
  const [flags, setFlags] = useState({ reactions: true, comments: true, guests: true });
  const [gs, setGs] = useState({ mine: "none", muted: false });
  const endGuestRef = useRef<() => void>(() => undefined);
  const likeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let dead = false;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      const { data: ls } = await supabase.from("live_sessions").select("title, host_id, status, ended_at").eq("id", String(id)).maybeSingle();
      if (dead) return;
      if (ls) {
        if (ls.status !== "live" || ls.ended_at) { setGone("البث ده خلص أو مش موجود."); return; }
        setInfo({ title: String(ls.title ?? "بدأ بث مباشر"), host: ls.host_id === auth.user?.id, legacy: false });
        return;
      }
      // بث قديم/مجدول اتعمل قبل الجداول المستقلة
      const { data } = await supabase.from("majlis_rooms").select("title, host_id, status, ended_at, deleted_at").eq("id", String(id)).maybeSingle();
      if (dead) return;
      if (!data || data.deleted_at || data.status === "ended" || data.ended_at) { setGone("البث ده خلص أو مش موجود."); return; }
      if (data.host_id === auth.user?.id && data.status !== "live") await supabase.from("majlis_rooms").update({ status: "live", is_live: true }).eq("id", String(id)).then(() => undefined, () => undefined);
      setInfo({ title: String(data.title ?? "بدأ بث مباشر"), host: data.host_id === auth.user?.id, legacy: true });
    })();
    return () => { dead = true; };
  }, [id]);

  const [barH, setBarH] = useState(0);
  const leave = useCallback(() => { if (router.canGoBack()) router.back(); else router.replace("/(tabs)"); }, [router]);

  async function close() {
    if (info?.host) {
      if (info.legacy) await supabase.from("majlis_rooms").update({ status: "ended", is_live: false, ended_at: new Date().toISOString() }).eq("id", String(id)).then(() => undefined, () => undefined);
      else await supabase.rpc("end_live", { p_id: String(id) }).then(() => undefined, () => undefined);
    }
    leave();
  }

  function react(k: string) {
    if (!["heart", "fire", "star", "bolt"].includes(k)) k = "heart";
    setBump((n) => n + 1);
    pendingLikes.current[k] = (pendingLikes.current[k] ?? 0) + 1;
    if (likeTimer.current) return;
    likeTimer.current = setTimeout(() => {
      const batch = pendingLikes.current; pendingLikes.current = {}; likeTimer.current = null;
      Object.entries(batch).forEach(([kind, n]) => { void supabase.rpc("live_react", { p_id: String(id), p_kind: kind, p_n: n }).then(() => undefined, () => undefined); });
    }, 1200);
  }

  return (
    <ScreenShell>
      {!info && !gone && <ActivityIndicator color={colors.goldText} style={{ marginTop: 80 }} />}
      {!!gone && (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 14 }}>
          <Text style={{ color: colors.text, fontSize: 15 }}>{gone}</Text>
          <Text onPress={leave} style={{ color: colors.goldText, fontSize: 14 }}>رجوع</Text>
        </View>
      )}
      {!!info && <LiveRoom id={String(id)} host={info.host} title={info.title} onClose={() => void close()} onReact={react} onBar={setBarH} flags={{ ...flags, guestMuted: gs.muted }} guest={gs.mine === "live"} onGuestEnd={() => endGuestRef.current()} />}
      {!!info && !info.legacy && (
        <LiveOverlay barH={barH} id={String(id)} host={info.host} likesBump={bump} flags={flags} onFlags={setFlags} onGuest={setGs} endGuestRef={endGuestRef} onGone={() => { setInfo(null); setGone("البث ده خلص أو مش موجود."); }} />
      )}
    </ScreenShell>
  );
}
