import React, { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Keyboard, Platform, StyleSheet, Text, TextInput, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "@/lib/supabase";
import { tr } from "@/lib/i18n-runtime";
import { LiveGuests } from "@/components/live-guests";

type Row = { id: string; user_id: string; kind: string; body: string | null; created_at: string };

/**
 * طبقة التفاعل فوق البث: تعليقات لحظية، دخول/خروج المشاهدين، عدّاد المشاهدين والقلوب، ونبض الحضور.
 * منفصلة عن غرفة الفيديو (WebView) وعن المجالس والمكالمات.
 */
export function LiveOverlay({ id, host, onGone, likesBump, barH, flags, onFlags, onGuest, endGuestRef }: { id: string; host: boolean; onGone: () => void; likesBump: number; barH?: number; flags: { reactions: boolean; comments: boolean; guests: boolean }; onFlags: (f: { reactions: boolean; comments: boolean; guests: boolean }) => void; onGuest: (g: { mine: string; muted: boolean }) => void; endGuestRef: React.MutableRefObject<() => void> }) {
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<Row[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [viewers, setViewers] = useState(0);
  const [likes, setLikes] = useState(0);
  const [draft, setDraft] = useState("");
  const [kb, setKb] = useState(0);
  const seen = useRef(new Set<string>());
  const asked = useRef(new Set<string>());
  const listRef = useRef<FlatList<Row>>(null);
  const goneRef = useRef(false);

  const loadNames = useCallback(async (uids: string[]) => {
    const need = uids.filter((u) => !asked.current.has(u));
    if (!need.length) return;
    need.forEach((u) => asked.current.add(u));
    const { data } = await supabase.from("profiles").select("id, username, display_name").in("id", need);
    const add: Record<string, string> = {};
    ((data ?? []) as { id: string; username: string | null; display_name: string | null }[]).forEach((p) => { add[p.id] = p.display_name ?? p.username ?? "ونس"; });
    setNames((n) => ({ ...n, ...add }));
  }, []);

  const addRows = useCallback((incoming: Row[]) => {
    const fresh = incoming.filter((r) => !seen.current.has(r.id));
    if (!fresh.length) return;
    fresh.forEach((r) => seen.current.add(r.id));
    setRows((cur) => [...cur, ...fresh].sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(-80));
    void loadNames(fresh.map((r) => r.user_id));
  }, [loadNames]);

  const ping = useCallback(async () => {
    const { data } = await supabase.rpc("live_ping", { p_id: id });
    const d = data as { status?: string; viewers?: number; likes?: number; comments?: boolean; reactions?: boolean; guests?: boolean } | null;
    if (!d) return;
    if (typeof d.comments === "boolean") onFlags({ comments: d.comments, reactions: d.reactions !== false, guests: d.guests !== false });
    if (typeof d.viewers === "number") setViewers(d.viewers);
    if (typeof d.likes === "number") setLikes(d.likes);
    if ((d.status === "ended" || d.status === "gone") && !goneRef.current) { goneRef.current = true; onGone(); }
  }, [id, onGone, onFlags]);

  useEffect(() => {
    void ping();
    const t = setInterval(() => void ping(), 12_000);
    return () => { clearInterval(t); if (!host) void supabase.rpc("live_leave", { p_id: id }).then(() => undefined, () => undefined); };
  }, [ping, id, host]);

  useEffect(() => {
    let dead = false;
    const pull = async () => {
      const { data } = await supabase.from("live_comments").select("id, user_id, kind, body, created_at").eq("session_id", id).order("created_at", { ascending: false }).limit(40);
      if (!dead && data) addRows(data as Row[]);
    };
    void pull();
    const poll = setInterval(() => void pull(), 6_000);
    const ch = supabase.channel("live-c-" + id + Math.random().toString(36).slice(2, 6))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "live_comments", filter: `session_id=eq.${id}` }, (p) => addRows([p.new as Row]))
      .subscribe();
    return () => { dead = true; clearInterval(poll); void supabase.removeChannel(ch); };
  }, [id, addRows]);

  useEffect(() => {
    const ch = supabase.channel("live-s-" + id + Math.random().toString(36).slice(2, 6))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "live_sessions", filter: `id=eq.${id}` }, (p) => {
        const n = p.new as { comments_on?: boolean; reactions_on?: boolean; guests_on?: boolean; likes_count?: number };
        onFlags({ comments: n.comments_on !== false, reactions: n.reactions_on !== false, guests: n.guests_on !== false });
        if (typeof n.likes_count === "number") setLikes((c) => Math.max(c, n.likes_count as number));
      })
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [id, onFlags]);

  function toggle(key: "comments" | "reactions") {
    const next = { ...flags, [key]: !flags[key] };
    onFlags(next);
    void supabase.rpc("live_settings", { p_id: id, p_comments: next.comments, p_reactions: next.reactions }).then(() => undefined, () => undefined);
  }

  useEffect(() => {
    if (likesBump > 0) setLikes((n) => n + 1);
  }, [likesBump]);

  useEffect(() => {
    const s = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", (e) => setKb(e.endCoordinates.height));
    const h = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setKb(0));
    return () => { s.remove(); h.remove(); };
  }, []);

  async function send() {
    const b = draft.trim();
    if (!b) return;
    setDraft("");
    await supabase.rpc("live_comment", { p_id: id, p_body: b }).then(() => undefined, () => undefined);
    // اللي كتبه يظهر فورًا من غير ما يستنى الـ realtime
    const { data } = await supabase.from("live_comments").select("id, user_id, kind, body, created_at").eq("session_id", id).order("created_at", { ascending: false }).limit(5);
    if (data) addRows(data as Row[]);
  }

  const bottomBase = kb > 0 ? kb : Math.max(barH || 82, 82) + 8 + Math.max(insets.bottom - 8, 0);
  return (
    <>
      <View pointerEvents="none" style={[s.stats, { top: insets.top + 46 }]}>
        <View style={s.pill}><Ionicons name="eye-outline" size={14} color="#fff" /><Text style={s.pillTx}>{viewers}</Text></View>
        <View style={s.pill}><Ionicons name="heart" size={14} color="#ff4d6d" /><Text style={s.pillTx}>{likes}</Text></View>
      </View>
      {host && (
        <View style={[s.tools, { top: insets.top + 80 }]} pointerEvents="box-none">
          <Pressable onPress={() => toggle("comments")} style={[s.tool, !flags.comments && s.toolOff]} accessibilityLabel={tr("التعليقات")}>
            <Ionicons name={flags.comments ? "chatbubble-ellipses-outline" : "chatbubble-outline"} size={15} color={flags.comments ? "#fff" : "#ff8a8a"} />
            <Text style={[s.toolTx, !flags.comments && { color: "#ff8a8a" }]}>{flags.comments ? tr("التعليقات") : tr("التعليقات مقفولة")}</Text>
          </Pressable>
          <Pressable onPress={() => toggle("reactions")} style={[s.tool, !flags.reactions && s.toolOff]} accessibilityLabel={tr("التفاعلات")}>
            <Ionicons name={flags.reactions ? "heart-outline" : "heart-dislike-outline"} size={15} color={flags.reactions ? "#fff" : "#ff8a8a"} />
            <Text style={[s.toolTx, !flags.reactions && { color: "#ff8a8a" }]}>{flags.reactions ? tr("التفاعلات") : tr("التفاعلات مقفولة")}</Text>
          </Pressable>
        </View>
      )}
      <LiveGuests id={id} host={host} flags={flags} onFlags={onFlags} onGuest={onGuest} endGuestRef={endGuestRef} />
      <View style={[s.wrap, { bottom: bottomBase }]} pointerEvents="box-none">
        <FlatList
          ref={listRef}
          data={rows}
          keyExtractor={(r) => r.id}
          style={s.list}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          renderItem={({ item }) => {
            const n = names[item.user_id] ?? "";
            if (item.kind !== "comment") {
              return <Text style={s.sys}>{tr(item.kind === "join" ? "{0} دخل البث" : "{0} خرج من البث").replace("{0}", n)}</Text>;
            }
            return (
              <View style={s.msg}>
                <Text style={s.msgTx}><Text style={s.msgName}>{n}  </Text>{item.body}</Text>
              </View>
            );
          }}
        />
        {!host && !flags.comments ? (
          <View style={s.inputRow}><Text style={s.closed}>{tr("المضيف قفل التعليقات")}</Text></View>
        ) : (
        <View style={s.inputRow}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={tr("اكتب تعليق…")}
            placeholderTextColor="rgba(255,255,255,0.6)"
            style={s.input}
            maxLength={300}
            returnKeyType="send"
            onSubmitEditing={() => void send()}
            textAlign="right"
          />
          <Pressable onPress={() => void send()} hitSlop={8} style={s.send} accessibilityLabel="إرسال">
            <Ionicons name="send" size={18} color="#fff" />
          </Pressable>
        </View>
        )}
      </View>
    </>
  );
}

const s = StyleSheet.create({
  stats: { position: "absolute", end: 12, flexDirection: "row", gap: 8 },
  tools: { position: "absolute", end: 12, flexDirection: "row", gap: 8 },
  tool: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "rgba(0,0,0,0.5)", borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  toolOff: { backgroundColor: "rgba(58,18,18,0.8)" },
  toolTx: { color: "#fff", fontSize: 11.5, fontWeight: "bold" },
  closed: { flex: 1, color: "rgba(255,255,255,0.75)", fontSize: 13, textAlign: "center" },
  pill: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "rgba(0,0,0,0.5)", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3 },
  pillTx: { color: "#fff", fontSize: 12, fontWeight: "bold" },
  wrap: { position: "absolute", start: 12, end: 12, gap: 8 },
  list: { maxHeight: 190 },
  msg: { alignSelf: "flex-start", backgroundColor: "rgba(0,0,0,0.45)", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5, marginTop: 4, maxWidth: "80%" },
  msgTx: { color: "#fff", fontSize: 13, textAlign: "right" },
  msgName: { color: "#ffd166", fontWeight: "bold" },
  sys: { alignSelf: "flex-start", color: "rgba(255,255,255,0.75)", fontSize: 11.5, marginTop: 4, textAlign: "right" },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 26, paddingHorizontal: 12, height: 46 },
  input: { flex: 1, color: "#fff", fontSize: 14, paddingVertical: 0 },
  send: { width: 34, height: 34, borderRadius: 17, backgroundColor: "#d62d20", alignItems: "center", justifyContent: "center" },
});
