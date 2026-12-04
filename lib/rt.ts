/**
 * الريل تايم (إشارات فقط، بدون واجهة): rt-token بيدّي ترتيب المزودات، والتطبيق بيتصل بأول مزود يعرف يسمع عليه
 * وبينتقل للتالي لو الاتصال وقع أو صمت أكتر من 20 ثانية. الإشارة {t:"dm",id,from} بتخلّي الشاشة تعيد القراءة (RLS/البوابة).
 * أي ضياع إشارة مايضيّعش رسالة: بنعمل resync عند كل (إعادة) اتصال، وفي استطلاع احتياطي في الشاشات.
 * Supabase Realtime الحالي شغال جنبهم زي ما هو.
 */
import { AppState } from "react-native";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase";

export type RtEvent = { t: string; id?: string; from?: string; on?: boolean; ts?: number; conv?: string };
type Prov = { p: string; [k: string]: unknown };
const SUPPORTED = new Set(["cf", "sb2", "pusher", "pubnub", "apinator"]);
const SILENCE_MS = 20_000;

const listeners = new Set<(e: RtEvent) => void>();
export function onRt(cb: (e: RtEvent) => void): () => void { listeners.add(cb); return () => { listeners.delete(cb); }; }
function emit(e: RtEvent) { for (const l of [...listeners]) { try { l(e); } catch { /* مستمع واحد ماينفعش يوقّع الباقي */ } } }

let running = false;
let session = 0;
let current: string | null = null;
let closeCurrent: (() => void) | null = null;
const down: string[] = [];
let lastEventAt = 0;
let forced: string | null = null;
/** تشخيص: اختيار مزود لحظي معيّن (للاختبار). null = تلقائي. بيقبل بس المزودات المعروفة. */
export function rtForce(p: string | null) {
  forced = p && SUPPORTED.has(p) ? p : null;
  down.length = 0;
  if (running) { stopRt(); startRt(); }
}
export const rtStatus = () => ({ running, provider: current, lastEventAt });

async function jwt(): Promise<string> { const { data } = await supabase.auth.getSession(); return data.session?.access_token ?? ""; }
const hdr = (t: string) => ({ authorization: `Bearer ${t}`, apikey: SUPABASE_ANON_KEY, "content-type": "application/json" });

async function fetchProviders(t: string): Promise<{ uid: string; providers: Prov[] } | null> {
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(`${SUPABASE_URL}/functions/v1/rt-token`, { method: "POST", headers: hdr(t), body: JSON.stringify({ down: forced ? [...SUPPORTED].filter((x) => x !== forced) : down }), signal: ctl.signal });
    clearTimeout(to);
    if (!r.ok) return null;
    return (await r.json()) as { uid: string; providers: Prov[] };
  } catch { return null; }
}

/** كل موصّل بيرجّع دالة إغلاق، وبيستدعي onUp لما يتأكد إنه شغال، وonDead لو وقع. */
type Conn = (p: Prov, t: string, h: { onUp: () => void; onEvent: (e: RtEvent) => void; onDead: () => void }) => () => void;

const connCf: Conn = (p, t, h) => {
  let ws: WebSocket | null = null; let alive = true; let ping: ReturnType<typeof setInterval> | null = null; let lastRx = Date.now();
  try {
    ws = new WebSocket(`${String(p.url)}?token=${encodeURIComponent(t)}`);
    ws.onopen = () => {
      lastRx = Date.now(); h.onUp();
      ping = setInterval(() => {
        if (!alive) return;
        if (Date.now() - lastRx > SILENCE_MS + 30_000) { h.onDead(); return; }
        try { ws?.send(JSON.stringify({ t: "ping" })); } catch { h.onDead(); }
      }, 25_000);
    };
    ws.onmessage = (m) => {
      lastRx = Date.now();
      try { const e = JSON.parse(String(m.data)) as RtEvent; if (e && e.t && e.t !== "pong" && e.t !== "hello") h.onEvent(e); } catch { /* مش JSON */ }
    };
    ws.onerror = () => { if (alive) h.onDead(); };
    ws.onclose = () => { if (alive) h.onDead(); };
  } catch { setTimeout(h.onDead, 0); }
  return () => { alive = false; if (ping) clearInterval(ping); try { ws?.close(); } catch { /* مقفول */ } };
};

const connSb2: Conn = (p, _t, h) => {
  let client: SupabaseClient | null = null; let alive = true;
  try {
    client = createClient(String(p.url), String(p.anon), { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const ch = client.channel(String(p.channel))
      .on("broadcast", { event: "ev" }, ({ payload }) => { if (payload && (payload as RtEvent).t) h.onEvent(payload as RtEvent); })
      .subscribe((status) => {
        if (!alive) return;
        if (status === "SUBSCRIBED") h.onUp();
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") h.onDead();
      });
    void ch;
  } catch { setTimeout(h.onDead, 0); }
  return () => { alive = false; try { void client?.removeAllChannels(); } catch { /* مقفول */ } };
};

const connPusher: Conn = (p, t, h) => {
  let ws: WebSocket | null = null; let alive = true; let lastRx = Date.now(); let watch: ReturnType<typeof setInterval> | null = null;
  try {
    ws = new WebSocket(`wss://ws-${String(p.cluster)}.pusher.com/app/${String(p.key)}?protocol=7&client=js&version=8.0.0`);
    ws.onmessage = async (m) => {
      lastRx = Date.now();
      let msg: { event?: string; data?: unknown; channel?: string } = {};
      try { msg = JSON.parse(String(m.data)); } catch { return; }
      if (msg.event === "pusher:connection_established") {
        try {
          const sid = (JSON.parse(String(msg.data)) as { socket_id: string }).socket_id;
          const r = await fetch(`${SUPABASE_URL}/functions/v1/rt-token?provider=pusher`, { method: "POST", headers: hdr(t), body: JSON.stringify({ provider: "pusher", socket_id: sid, channel: p.channel, channel_name: p.channel }) });
          const j = (await r.json()) as { auth?: string };
          if (!j.auth) throw new Error("no auth");
          ws?.send(JSON.stringify({ event: "pusher:subscribe", data: { auth: j.auth, channel: p.channel } }));
        } catch { if (alive) h.onDead(); }
      } else if (msg.event === "pusher_internal:subscription_succeeded") h.onUp();
      else if (msg.event === "pusher:ping") { try { ws?.send(JSON.stringify({ event: "pusher:pong", data: {} })); } catch { /* يقع في onclose */ } }
      else if (msg.event === "ev") { try { h.onEvent(typeof msg.data === "string" ? JSON.parse(msg.data) : (msg.data as RtEvent)); } catch { /* مش JSON */ } }
    };
    ws.onerror = () => { if (alive) h.onDead(); };
    ws.onclose = () => { if (alive) h.onDead(); };
    watch = setInterval(() => { if (alive && Date.now() - lastRx > 150_000) h.onDead(); }, 30_000);
  } catch { setTimeout(h.onDead, 0); }
  return () => { alive = false; if (watch) clearInterval(watch); try { ws?.close(); } catch { /* مقفول */ } };
};

const jwtSub = (t: string): string => { try { const b = t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); const j = JSON.parse(typeof atob === "function" ? atob(b + "===".slice((b.length + 3) % 4)) : ""); return String(j.sub || "wanas"); } catch { return "wanas"; } };
const connPubnub: Conn = (p, _t, h) => {
  const puuid = jwtSub(String(_t));
  let alive = true; let ctl: AbortController | null = null;
  const base = `https://ps.pndsn.com/v2/subscribe/${String(p.subscribeKey)}/${encodeURIComponent(String(p.channel))}/0`;
  (async () => {
    let tt = "0"; let up = false;
    while (alive) {
      try {
        ctl = new AbortController(); const to = setTimeout(() => ctl?.abort(), 310_000);
        const r = await fetch(`${base}?tt=${tt}&uuid=${encodeURIComponent(puuid)}&auth=${encodeURIComponent(String(p.token))}`, { signal: ctl.signal });
        clearTimeout(to);
        if (!r.ok) throw new Error("pn " + r.status);
        const j = (await r.json()) as { t?: { t?: string }; m?: { d?: RtEvent }[] };
        if (!up) { up = true; h.onUp(); }
        for (const m of j.m ?? []) if (m.d && m.d.t) h.onEvent(m.d);
        tt = j.t?.t ?? tt;
      } catch { if (alive) { h.onDead(); return; } }
    }
  })();
  return () => { alive = false; try { ctl?.abort(); } catch { /* خلص */ } };
};


const connApinator: Conn = (p, t, h) => {
  let ws: WebSocket | null = null; let alive = true; let lastRx = Date.now(); let ping: ReturnType<typeof setInterval> | null = null;
  try {
    ws = new WebSocket(`wss://ws-${String(p.cluster || "eu")}.apinator.io/app/${String(p.key)}?protocol=7`);
    ws.onmessage = async (m) => {
      lastRx = Date.now();
      let msg: { event?: string; data?: unknown } = {};
      try { msg = JSON.parse(String(m.data)); } catch { return; }
      if (msg.event === "realtime:connection_established") {
        try {
          const sid = (JSON.parse(String(msg.data)) as { socket_id: string }).socket_id;
          const r = await fetch(`${SUPABASE_URL}/functions/v1/rt-token?provider=apinator`, { method: "POST", headers: hdr(t), body: JSON.stringify({ socket_id: sid, channel_name: p.channel }) });
          const j = (await r.json()) as { auth?: string };
          if (!j.auth) throw new Error("no auth");
          ws?.send(JSON.stringify({ event: "realtime:subscribe", data: JSON.stringify({ channel: p.channel, auth: j.auth }) }));
        } catch { if (alive) h.onDead(); }
      } else if (msg.event === "realtime:subscription_succeeded") h.onUp();
      else if (msg.event === "realtime:ping") { try { ws?.send(JSON.stringify({ event: "realtime:pong", data: "{}" })); } catch { /* onclose */ } }
      else if (msg.event === "ev") { try { h.onEvent(typeof msg.data === "string" ? JSON.parse(msg.data) : (msg.data as RtEvent)); } catch { /* مش JSON */ } }
    };
    ws.onerror = () => { if (alive) h.onDead(); };
    ws.onclose = () => { if (alive) h.onDead(); };
    ping = setInterval(() => {
      if (!alive) return;
      if (Date.now() - lastRx > 200_000) { h.onDead(); return; }
      try { ws?.send(JSON.stringify({ event: "realtime:ping", data: "{}" })); } catch { h.onDead(); }
    }, 60_000);
  } catch { setTimeout(h.onDead, 0); }
  return () => { alive = false; if (ping) clearInterval(ping); try { ws?.close(); } catch { /* مقفول */ } };
};

const CONN: Record<string, Conn> = { cf: connCf, sb2: connSb2, pusher: connPusher, pubnub: connPubnub, apinator: connApinator };

async function run(my: number) {
  let backoff = 2000;
  while (running && my === session) {
    const t = await jwt();
    if (!t) { await sleep(5000); continue; }
    const info = await fetchProviders(t);
    const list = (info?.providers ?? []).filter((x) => SUPPORTED.has(x.p) && !down.includes(x.p));
    if (!list.length) { down.length = 0; await sleep(Math.min(backoff, 60_000)); backoff = Math.min(backoff * 2, 60_000); continue; }
    const prov = list[0];
    const dead = await new Promise<boolean>((resolve) => {
      let settled = false; let upOnce = false;
      let stop: ReturnType<typeof setInterval> | null = null;
      const finish = (d: boolean) => { if (settled) return; settled = true; clearTimeout(sil); if (stop) clearInterval(stop); closeCurrent?.(); closeCurrent = null; current = null; resolve(d); };
      const sil = setTimeout(() => { if (!upOnce) finish(true); }, SILENCE_MS);
      const cl = CONN[prov.p](prov, t, {
        onUp: () => { if (settled) return; upOnce = true; current = prov.p; console.log(`[rt] up ${prov.p}`); backoff = 2000; down.length = 0; emit({ t: "resync" }); },
        onEvent: (e) => { lastEventAt = Date.now(); console.log(`[rt] event ${prov.p} ${e.t}`); emit(e); },
        onDead: () => finish(true),
      });
      closeCurrent = cl;
      stop = setInterval(() => { if (!running || my !== session) finish(false); }, 1000);
    });
    if (!running || my !== session) return;
    if (dead) { if (!current) down.push(prov.p); if (down.length >= list.length) down.length = 0; await sleep(backoff); backoff = Math.min(backoff * 2, 30_000); }
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function startRt() {
  if (running) return;
  running = true; session += 1; void run(session);
}
export function stopRt() { running = false; session += 1; closeCurrent?.(); closeCurrent = null; current = null; }

let appSub: { remove: () => void } | null = null;
export function initRt() {
  if (appSub) return;
  startRt();
  appSub = AppState.addEventListener("change", (s) => { if (s === "active") { stopRt(); startRt(); } else stopRt(); });
}

/** إشارة «بيكتب» عن طريق rt-publish (بتتخنق لمرة كل ثانية). */
const lastTyping = new Map<string, number>();
export function rtTyping(peer: string, on: boolean) {
  const now = Date.now(); const k = peer;
  if (on && now - (lastTyping.get(k) ?? 0) < 1000) return;
  lastTyping.set(k, now);
  void (async () => {
    const t = await jwt(); if (!t) return;
    await fetch(`${SUPABASE_URL}/functions/v1/rt-publish`, { method: "POST", headers: hdr(t), body: JSON.stringify({ t: "typing", to: [peer], on }) }).catch(() => undefined);
  })();
}
