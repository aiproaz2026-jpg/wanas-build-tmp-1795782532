import { describe, expect, it } from "vitest";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { buildFcmMessage, buildJwtAssertion, classifyFcmError, parseServiceAccount } from "../supabase/functions/push-drain/fcm-core";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }) as string;

describe("fcm core", () => {
  it("builds a verifiable RS256 JWT", async () => {
    const sa = parseServiceAccount(JSON.stringify({ client_email: "x@y.iam.gserviceaccount.com", private_key: pem }));
    const jwt = await buildJwtAssertion(sa, 1000);
    const [h, c, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    const claims = JSON.parse(Buffer.from(c, "base64url").toString());
    expect(claims).toMatchObject({ iss: "x@y.iam.gserviceaccount.com", scope: "https://www.googleapis.com/auth/firebase.messaging", iat: 1000, exp: 4600 });
    const v = createVerify("RSA-SHA256").update(`${h}.${c}`);
    expect(v.verify(publicKey, Buffer.from(s, "base64url"))).toBe(true);
  });
  it("accepts escaped newlines in the secret", () => {
    const sa = parseServiceAccount(JSON.stringify({ client_email: "a", private_key: pem.replace(/\n/g, "\\n") }));
    expect(sa.private_key).toBe(pem);
  });
  it("stringifies data and routes ai_done to /ai-chat", () => {
    const m = buildFcmMessage({ token: "t", title: "ونس", body: "b", data: { kind: "ai_done", chat_id: "c", n: 3, skip: null } }, true);
    expect(m.validate_only).toBe(true);
    expect(m.message.data).toEqual({ kind: "ai_done", chat_id: "c", n: "3", route: "/ai-chat" });
    expect(m.message.android.notification.channel_id).toBe("wanas");
    expect(buildFcmMessage({ token: "t", title: "a", body: "b", silent: true }).message.android.notification.channel_id).toBe("wanas-quiet");
  });
  it("classifies errors", () => {
    expect(classifyFcmError(404, { error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } })).toMatchObject({ invalidToken: true, retryable: false });
    expect(classifyFcmError(503, {})).toMatchObject({ invalidToken: false, retryable: true });
    expect(classifyFcmError(400, { error: { status: "INVALID_ARGUMENT", message: "The registration token is not a valid FCM registration token" } }).invalidToken).toBe(true);
  });
});
