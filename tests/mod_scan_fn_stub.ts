// stub لـ supabase-js لاختبار الدالة محليًا (من غير شبكة)
export const calls: { name: string; args: Record<string, unknown> }[] = [];
export let claimed: unknown[] = [];
export const setClaimed = (c: unknown[]) => { claimed = c; calls.length = 0; };
export function createClient() {
  return {
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      if (name === "validate_push_drain_secret") return Promise.resolve({ data: args.p_secret === "good", error: null });
      if (name === "mod_claim_cases") return Promise.resolve({ data: claimed, error: null });
      if (name === "mod_apply_verdict") return Promise.resolve({ data: args.p_conf === "high" ? "banned" : args.p_conf === "medium" ? "hidden" : "clean", error: null });
      return Promise.resolve({ data: null, error: null });
    },
    storage: { from: () => ({ download: (p: string) => Promise.resolve(p.includes("missing") ? { error: { message: "nf" }, data: null } : { error: null, data: new Blob([new Uint8Array(p.includes("big") ? 7 * 1024 * 1024 : 1000)]) }) }) },
  };
}
