// FCM HTTP v1 helpers. Pure (no Deno-only imports) so vitest can test them.
export type ServiceAccount = { client_email: string; private_key: string; project_id?: string; token_uri?: string };

const enc = new TextEncoder();

export function b64url(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? enc.encode(input) : input;
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function pemToDer(pem: string): Uint8Array {
  const body = pem.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function parseServiceAccount(raw: string | undefined | null): ServiceAccount {
  if (!raw) throw new Error("fcm_secret_missing");
  const sa = JSON.parse(raw) as ServiceAccount;
  if (!sa.client_email || !sa.private_key) throw new Error("fcm_secret_invalid");
  return { ...sa, private_key: sa.private_key.replace(/\\n/g, "\n") };
}

/** Signed RS256 JWT assertion for the Google OAuth token endpoint. */
export async function buildJwtAssertion(sa: ServiceAccount, nowSec = Math.floor(Date.now() / 1000)): Promise<string> {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: sa.token_uri ?? "https://oauth2.googleapis.com/token",
    iat: nowSec,
    exp: nowSec + 3600,
  }));
  const key = await crypto.subtle.importKey(
    "pkcs8", pemToDer(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(`${header}.${claims}`)));
  return `${header}.${claims}.${b64url(sig)}`;
}

let cached: { token: string; exp: number } | null = null;

export async function getAccessToken(sa: ServiceAccount, fetchFn: typeof fetch = fetch): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.exp - 60 > now) return cached.token;
  const assertion = await buildJwtAssertion(sa, now);
  const res = await fetchFn(sa.token_uri ?? "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const j = await res.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !j.access_token) throw new Error(`fcm_oauth_${res.status}_${j.error ?? "failed"}`);
  cached = { token: j.access_token, exp: now + (j.expires_in ?? 3600) };
  return cached.token;
}

export type FcmInput = {
  token: string; // raw FCM token (without the "fcm:" prefix)
  title: string;
  body: string;
  data?: Record<string, unknown> | null;
  silent?: boolean;
};

/** FCM v1 message body. data values must all be strings. Tapping ai_done opens /ai-chat. */
export function buildFcmMessage(i: FcmInput, validateOnly = false) {
  const data: Record<string, string> = {};
  for (const [k, v] of Object.entries(i.data ?? {})) {
    if (v === null || v === undefined) continue;
    data[k] = typeof v === "string" ? v : JSON.stringify(v);
  }
  if (data.kind === "ai_done" && !data.route) data.route = "/ai-chat";
  return {
    validate_only: validateOnly,
    message: {
      token: i.token,
      notification: { title: i.title, body: i.body },
      data,
      android: {
        priority: i.silent ? "NORMAL" : "HIGH",
        // المكالمة بتفقد معناها بعد نص دقيقة تقريبًا
        ...(data.kind === "call" ? { ttl: "45s" } : {}),
        notification: {
          channel_id: i.silent ? "wanas-quiet" : data.kind === "call" ? "wanas-calls" : "wanas",
          ...(i.silent ? {} : { sound: "default" }),
        },
      },
    },
  };
}

export type FcmResult = { ok: true } | { ok: false; code: string; invalidToken: boolean; retryable: boolean };

export function classifyFcmError(status: number, body: any): FcmResult {
  const details = (body?.error?.details ?? []) as Array<{ errorCode?: string }>;
  const code = details.find((d) => d.errorCode)?.errorCode ?? body?.error?.status ?? `http_${status}`;
  const invalidToken = code === "UNREGISTERED" || status === 404 ||
    (status === 400 && code === "INVALID_ARGUMENT" && /token/i.test(String(body?.error?.message ?? "")));
  const retryable = !invalidToken && (status >= 500 || status === 429 || code === "UNAVAILABLE" || code === "INTERNAL" || code === "QUOTA_EXCEEDED");
  return { ok: false, code: String(code), invalidToken, retryable };
}

export async function sendFcm(
  projectId: string, accessToken: string, input: FcmInput, opts: { validateOnly?: boolean; fetchFn?: typeof fetch } = {},
): Promise<FcmResult> {
  const f = opts.fetchFn ?? fetch;
  const res = await f(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(buildFcmMessage(input, opts.validateOnly ?? false)),
  });
  if (res.ok) return { ok: true };
  return classifyFcmError(res.status, await res.json().catch(() => ({})));
}
