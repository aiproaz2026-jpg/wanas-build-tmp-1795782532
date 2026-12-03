// Peer client for the realtime proof: signs in as the second QA account and either
// watches the DM channel (typing broadcasts + new messages) or sends a typing signal.
// Usage: node scripts/rt_peer.mjs watch 45 | node scripts/rt_peer.mjs type-on | type-off
import { createClient } from "@supabase/supabase-js";

const SB = process.env.SB_URL || "https://jsahypfghttityckdkpu.supabase.co";
const ANON = process.env.WANAS_ANON_KEY || "";
const PW = process.env.WANAS_QA2_PASSWORD || "";
const EMAIL = process.env.RT_QA2_EMAIL || "wanas.qa2@mailinator.com";
const QA = process.env.RT_QA || "";
const QA2 = process.env.RT_QA2 || "";

const mode = process.argv[2] || "watch";
const room = [QA, QA2].sort().join(":");

const c = createClient(SB, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
const { error } = await c.auth.signInWithPassword({ email: EMAIL, password: PW });
if (error) {
  console.log("LOGIN_FAILED " + error.message);
  process.exit(1);
}

const ch = c.channel(`dm-live-${room}`, { config: { presence: { key: QA2 } } });

if (mode === "watch") {
  const secs = Number(process.argv[3] || 45);
  ch.on("broadcast", { event: "typing" }, ({ payload }) => console.log("TYPING " + JSON.stringify(payload)));
  ch.on("postgres_changes", { event: "INSERT", schema: "public", table: "direct_messages" }, (p) => console.log("INSERT " + (p.new?.id || "")));
  ch.subscribe((s) => console.log("STATUS " + s));
  setTimeout(() => { console.log("END"); process.exit(0); }, secs * 1000);
} else {
  ch.subscribe((s) => {
    if (s !== "SUBSCRIBED") return;
    setTimeout(async () => {
      await ch.send({ type: "broadcast", event: "typing", payload: { userId: QA2, typing: mode === "type-on" } });
      console.log("SENT " + mode);
      setTimeout(() => process.exit(0), 600);
    }, 400);
  });
  setTimeout(() => { console.log("TIMEOUT"); process.exit(1); }, 15000);
}
