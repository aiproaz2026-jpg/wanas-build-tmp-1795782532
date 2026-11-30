import React, { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "@/lib/supabase";
import { tr } from "@/lib/i18n-runtime";
import { showSnack } from "@/lib/dialog";

type GRow = { user_id: string; status: string; muted_by_host: boolean };
type Flags = { reactions: boolean; comments: boolean; guests: boolean };

/**
 * ضيف في البث (ضيف واحد في كل مرة). المشاهد بيطلب أو بيتدعي، والمضيف بيقبل/بيكتم/بينهي.
 * القواعد في قاعدة البيانات (live_guests + RPCs)، والكتم بيتنفّذ على سيرفر LiveKit كمان (voice-token action=sync).
 * منفصل عن المجالس والمكالمات.
 */
export function LiveGuests({ id, host, flags, onFlags, onGuest, endGuestRef }: {
  id: string; host: boolean; flags: Flags; onFlags: (f: Flags) => void;
  onGuest: (g: { mine: string; muted: boolean }) => void; endGuestRef: React.MutableRefObject<() => void>;
}) {
  const insets = useSafeAreaInsets();
  const [me, setMe] = useState<string | null>(null);
  const [rows, setRows] = useState<GRow[]>([]);
  const [viewers, setViewers] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [panel, setPanel] = useState(false);
  const asked = useRef(new Set<string>());
  const last = useRef("");

  const loadNames = useCallback(async (uids: string[]) => {
    const need = uids.filter((u) => !asked.current.has(u));
    if (!need.length) return;
    need.forEach((u) => asked.current.add(u));
    const { data } = await supabase.from("profiles").select("id, username, display_name").in("id", need);
    const add: Record<string, string> = {};
    ((data ?? []) as { id: string; username: string | null; display_name: string | null }[]).forEach((p) => { add[p.id] = p.display_name ?? p.username ?? "ونس"; });
    setNames((n) => ({ ...n, ...add }));
  }, []);

  const refresh = useCallback(async () => {
    const { data } = await supabase.from("live_guests").select("user_id, status, muted_by_host").eq("session_id", id).in("status", ["requested", "invited", "live"]);
    const g = (data ?? []) as GRow[];
    setRows(g);
    if (host) {
      const { data: v } = await supabase.from("live_viewers").select("user_id, last_seen").eq("session_id", id).is("left_at", null);
      const cut = Date.now() - 45_000;
      const ids = ((v ?? []) as { user_id: string; last_seen: string }[]).filter((x) => new Date(x.last_seen).getTime() > cut).map((x) => x.user_id);
      setViewers(ids);
      void loadNames([...ids, ...g.map((x) => x.user_id)]);
    }
  }, [id, host, loadNames]);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => setMe(data.user?.id ?? null));
    void refresh();
    const t = setInterval(() => void refresh(), 5_000);
    const ch = supabase.channel("live-g-" + id + Math.random().toString(36).slice(2, 6))
      .on("postgres_changes", { event: "*", schema: "public", table: "live_guests", filter: `session_id=eq.${id}` }, () => void refresh())
      .subscribe();
    return () => { clearInterval(t); void supabase.removeChannel(ch); };
  }, [id, refresh]);

  const mineRow = me ? rows.find((r) => r.user_id === me) : undefined;
  const mine = host ? "none" : (mineRow?.status ?? "none");
  const muted = !host && !!mineRow?.muted_by_host && mine === "live";
  useEffect(() => {
    const k = mine + "|" + muted;
    if (k === last.current) return;
    last.current = k;
    onGuest({ mine, muted });
  }, [mine, muted, onGuest]);

  const sync = useCallback((target: string) => supabase.functions.invoke("voice-token", { body: { kind: "live", id, action: "sync", target } }).then(() => undefined, () => undefined), [id]);

  const call = useCallback(async (fn: string, args: Record<string, unknown>) => {
    const { error } = await supabase.rpc(fn, { p_id: id, ...args });
    if (error) {
      const m = error.message ?? "";
      showSnack(m.includes("guest_busy") ? tr("فيه ضيف على الهواء دلوقتي") : m.includes("guests_off") ? tr("الضيوف مقفولة دلوقتي") : tr("حصلت مشكلة، جرّب تاني"));
      return false;
    }
    return true;
  }, [id]);

  const endMine = useCallback(async () => {
    if (!me) return;
    await call("live_guest_end", {});
    await sync(me);
    void refresh();
  }, [me, call, sync, refresh]);
  useEffect(() => { endGuestRef.current = () => void endMine(); }, [endGuestRef, endMine]);

  const liveG = rows.find((r) => r.status === "live");
  const reqs = rows.filter((r) => r.status === "requested");
  const invited = rows.filter((r) => r.status === "invited");

  async function invite(u: string) { if (await call("live_guest_invite", { p_user: u })) void refresh(); }
  async function endGuest(u: string) { await call("live_guest_end", { p_user: u }); await sync(u); void refresh(); }
  async function muteGuest(u: string, m: boolean) { if (await call("live_guest_mute", { p_user: u, p_muted: m })) { await sync(u); void refresh(); } }
  function toggleGuests() {
    const next = { ...flags, guests: !flags.guests };
    onFlags(next);
    void supabase.rpc("live_settings", { p_id: id, p_guests: next.guests }).then(() => undefined, () => undefined);
  }

  const top = insets.top + (host ? 114 : 80);
  const nm = (u: string) => names[u] ?? "ونس";
  return (
    <>
      <View style={[s.row, { top }]} pointerEvents="box-none">
        {host ? (
          <>
            <Pressable onPress={() => { setPanel((p) => !p); void refresh(); }} style={s.pill} accessibilityLabel={tr("الضيوف")}>
              <Ionicons name="person-add-outline" size={15} color="#fff" />
              <Text style={s.pillTx}>{tr("الضيوف")}{reqs.length ? `  ${reqs.length}` : ""}</Text>
            </Pressable>
            {liveG && (
              <>
                <Pressable onPress={() => void muteGuest(liveG.user_id, !liveG.muted_by_host)} style={[s.pill, liveG.muted_by_host && s.pillOff]} accessibilityLabel={tr("اكتم الضيف")}>
                  <Ionicons name={liveG.muted_by_host ? "mic-off-outline" : "mic-outline"} size={15} color={liveG.muted_by_host ? "#ff8a8a" : "#fff"} />
                  <Text style={[s.pillTx, liveG.muted_by_host && { color: "#ff8a8a" }]}>{liveG.muted_by_host ? tr("فك الكتم") : tr("اكتم الضيف")}</Text>
                </Pressable>
                <Pressable onPress={() => void endGuest(liveG.user_id)} style={[s.pill, s.pillEnd]} accessibilityLabel={tr("إنهاء الضيف")}>
                  <Ionicons name="close-circle-outline" size={15} color="#fff" />
                  <Text style={s.pillTx}>{tr("إنهاء الضيف")}</Text>
                </Pressable>
              </>
            )}
          </>
        ) : (
          <>
            {mine === "none" && flags.guests && (
              <Pressable onPress={() => void call("live_guest_request", {}).then((ok) => { if (ok) void refresh(); })} style={s.pill} accessibilityLabel={tr("اطلب تنضم")}>
                <Ionicons name="hand-left-outline" size={15} color="#fff" /><Text style={s.pillTx}>{tr("اطلب تنضم")}</Text>
              </Pressable>
            )}
            {mine === "requested" && (
              <Pressable onPress={() => void endMine()} style={s.pill} accessibilityLabel={tr("الطلب اتبعت — إلغاء")}>
                <Ionicons name="time-outline" size={15} color="#fff" /><Text style={s.pillTx}>{tr("الطلب اتبعت — إلغاء")}</Text>
              </Pressable>
            )}
            {mine === "live" && (
              <Pressable onPress={() => void endMine()} style={[s.pill, s.pillEnd]} accessibilityLabel={tr("إنهاء مشاركتي")}>
                <Ionicons name="close-circle-outline" size={15} color="#fff" /><Text style={s.pillTx}>{tr("إنهاء مشاركتي")}</Text>
              </Pressable>
            )}
          </>
        )}
      </View>

      {!host && mine === "invited" && (
        <View style={[s.card, { top: insets.top + 130 }]}>
          <Text style={s.cardTx}>{tr("المضيف عايزك تنضم للبث")}</Text>
          <View style={s.cardBtns}>
            <Pressable onPress={() => void call("live_guest_respond", { p_accept: true }).then(() => refresh())} style={[s.btn, { backgroundColor: "#2e9d5b" }]}><Text style={s.btnTx}>{tr("اقبل")}</Text></Pressable>
            <Pressable onPress={() => void call("live_guest_respond", { p_accept: false }).then(() => refresh())} style={s.btn}><Text style={s.btnTx}>{tr("ارفض")}</Text></Pressable>
          </View>
        </View>
      )}

      {host && panel && (
        <View style={[s.panel, { top: insets.top + 150 }]}>
          <View style={s.panelHead}>
            <Text style={s.panelTitle}>{tr("الضيوف")}</Text>
            <Pressable onPress={toggleGuests} style={[s.pill, !flags.guests && s.pillOff]}>
              <Text style={[s.pillTx, !flags.guests && { color: "#ff8a8a" }]}>{flags.guests ? tr("الضيوف شغال") : tr("الضيوف مقفول")}</Text>
            </Pressable>
            <Pressable onPress={() => setPanel(false)} hitSlop={8} accessibilityLabel={tr("إغلاق")}><Ionicons name="close" size={20} color="#fff" /></Pressable>
          </View>
          <ScrollView style={{ maxHeight: 240 }}>
            {reqs.map((r) => (
              <View key={"r" + r.user_id} style={s.item}>
                <Text style={s.itemTx}>{nm(r.user_id)}  <Text style={s.tag}>{tr("طلب ينضم")}</Text></Text>
                <Pressable onPress={() => void invite(r.user_id)} style={[s.btn, { backgroundColor: "#2e9d5b" }]}><Text style={s.btnTx}>{tr("اقبل")}</Text></Pressable>
              </View>
            ))}
            {liveG && (
              <View style={s.item}><Text style={s.itemTx}>{nm(liveG.user_id)}  <Text style={s.tag}>{tr("ضيف على الهواء")}</Text></Text></View>
            )}
            {invited.map((r) => (
              <View key={"i" + r.user_id} style={s.item}><Text style={s.itemTx}>{nm(r.user_id)}  <Text style={s.tag}>{tr("استنى رده")}</Text></Text></View>
            ))}
            {viewers.filter((u) => u !== me && !rows.some((r) => r.user_id === u)).map((u) => (
              <View key={"v" + u} style={s.item}>
                <Text style={s.itemTx}>{nm(u)}</Text>
                <Pressable onPress={() => void invite(u)} style={s.btn}><Text style={s.btnTx}>{tr("ادعُه")}</Text></Pressable>
              </View>
            ))}
            {!viewers.length && !rows.length && <Text style={s.empty}>{tr("مفيش مشاهدين دلوقتي")}</Text>}
          </ScrollView>
        </View>
      )}
    </>
  );
}

const s = StyleSheet.create({
  row: { position: "absolute", end: 12, flexDirection: "row", gap: 8, flexWrap: "wrap", justifyContent: "flex-end", start: 12 },
  pill: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "rgba(0,0,0,0.5)", borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  pillOff: { backgroundColor: "rgba(58,18,18,0.8)" },
  pillEnd: { backgroundColor: "rgba(192,57,43,0.85)" },
  pillTx: { color: "#fff", fontSize: 11.5, fontWeight: "bold" },
  card: { position: "absolute", start: 24, end: 24, backgroundColor: "rgba(20,20,24,0.94)", borderRadius: 16, padding: 14, gap: 12 },
  cardTx: { color: "#fff", fontSize: 14, textAlign: "center", fontWeight: "bold" },
  cardBtns: { flexDirection: "row", gap: 10, justifyContent: "center" },
  btn: { backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 14, paddingHorizontal: 16, paddingVertical: 7 },
  btnTx: { color: "#fff", fontSize: 12.5, fontWeight: "bold" },
  panel: { position: "absolute", start: 12, end: 12, backgroundColor: "rgba(20,20,24,0.94)", borderRadius: 16, padding: 12, gap: 8 },
  panelHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  panelTitle: { color: "#fff", fontSize: 14, fontWeight: "bold", flex: 1, textAlign: "right" },
  item: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 6, gap: 8 },
  itemTx: { color: "#fff", fontSize: 13, flex: 1, textAlign: "right" },
  tag: { color: "#ffd166", fontSize: 11.5 },
  empty: { color: "rgba(255,255,255,0.7)", fontSize: 12.5, textAlign: "center", paddingVertical: 10 },
});
