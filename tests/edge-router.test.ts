import { describe, expect, it } from "vitest";
import { withFnRouter, __hostsForTest, __markHostBad } from "../lib/edge";

const SB = "https://sb.example.co";
const mk = (plan: (url: string) => Response | Error) => {
  const calls: string[] = [];
  const base = (async (input: any) => {
    const url = typeof input === "string" ? input : String(input);
    calls.push(url);
    if (url.endsWith("/status")) throw new Error("no status in test");
    const r = plan(url);
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof fetch;
  return { calls, f: withFnRouter(base, SB, "anon") };
};
const ok = () => new Response("{}", { status: 200 });

describe("function host router", () => {
  it("falls over to the next host when the first is down", async () => {
    const hosts = __hostsForTest();
    const first = hosts[0];
    const { f, calls } = mk((u) => (u.includes("workers.dev") ? new Error("network down") : ok()));
    const r = await f(`${SB}/functions/v1/ai-chat`, { method: "POST", body: "{}" });
    expect(r.status).toBe(200);
    expect(first).toBe("cloudflare");
    expect(calls[0]).toContain("workers.dev");
    expect(calls.length).toBeGreaterThan(1);
    expect(calls[calls.length - 1]).not.toContain(SB);
    // next call skips the bad host
    const { f: f2, calls: c2 } = mk(() => ok());
    await f2(`${SB}/functions/v1/ai-chat`, { method: "POST", body: "{}" });
    expect(c2[0]).not.toContain("workers.dev");
  });
  it("ends on supabase when every host fails", async () => {
    for (const h of __hostsForTest()) __markHostBad(h, -1);
    const { f, calls } = mk((u) => (u.startsWith(SB) ? ok() : new Response("x", { status: 502 })));
    const r = await f(`${SB}/functions/v1/translate`, { method: "POST", body: "{}" });
    expect(r.status).toBe(200);
    expect(calls[calls.length - 1].startsWith(SB)).toBe(true);
  });
  it("direct functions never leave supabase", async () => {
    for (const h of __hostsForTest()) __markHostBad(h, -1);
    const { f, calls } = mk(() => ok());
    await f(`${SB}/functions/v1/msg-gw`, { method: "POST", body: "{}" });
    expect(calls).toEqual([`${SB}/functions/v1/msg-gw`]);
  });
  it("non idempotent functions use one host and do not replay on a server error", async () => {
    for (const h of __hostsForTest()) __markHostBad(h, -1);
    const { f, calls } = mk((u) => (u.startsWith(SB) ? ok() : new Response("x", { status: 500 })));
    await f(`${SB}/functions/v1/push-drain`, { method: "POST", body: "{}" });
    expect(calls.filter((c) => !c.startsWith(SB)).length).toBe(1);
  });
});
