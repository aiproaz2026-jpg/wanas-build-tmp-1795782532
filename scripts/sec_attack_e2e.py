#!/usr/bin/env python3
"""W1 attack harness. Tries real attacks as (a) anonymous and (b) the QA account only.
Run:  WANAS_QA_EMAIL=... WANAS_QA_PASSWORD=... python3 scripts/sec_attack_e2e.py [--burst]
Secrets come from env only (never written anywhere). Public anon key is read from app.config.ts.
Safety: no write is ever aimed at another user's rows. Writes target QA-owned rows or nothing; anything that
unexpectedly succeeds is deleted again (see cleanup) and reported as FAIL. Cross-user checks are READS only.
Exit code 1 if any check fails."""
import json, os, re, sys, uuid, urllib.request, urllib.error
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
B = "https://jsahypfghttityckdkpu.supabase.co"
ANON = re.search(r'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9[A-Za-z0-9._-]*', open(os.path.join(ROOT, "app.config.ts")).read()).group(0)
RES = []
def req(method, url, body=None, headers=None, raw=None):
    h = {"content-type": "application/json"}; h.update(headers or {})
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(url, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=30) as x:
            t = x.read().decode(); return x.status, (json.loads(t) if t and t[0] in "[{" else t)
    except urllib.error.HTTPError as e:
        t = e.read().decode()
        try: return e.code, json.loads(t)
        except Exception: return e.code, t
def check(name, ok, detail=""):
    RES.append(ok); print(("PASS " if ok else "FAIL ") + name + ((" :: " + str(detail)[:200]) if detail and not ok else ""))
AH = {"apikey": ANON, "authorization": "Bearer " + ANON}
def denied(status, body):  # not a successful data response
    return status >= 400 or body in ([], None, "")
# ---------------- anonymous ----------------
SENS_RPC = ["set_my_badge_tone", "claim_founding_badge", "request_withdrawal", "review_verification", "send_friend_request", "start_live",
            "vote_poll", "schedule_item", "set_account_locked", "sec_rate_hit", "mod_restore", "claim_moderation_owner", "withdraw_available"]
for f in SENS_RPC:
    s, b = req("POST", f"{B}/rest/v1/rpc/{f}", {}, AH)
    check(f"anon cannot call rpc {f}", s in (401, 403, 404), (s, b))
for t in ["profiles", "posts", "direct_messages", "notifications", "ai_chats", "ai_jobs", "push_tokens", "withdraw_requests", "verification_requests",
          "profile_private", "subscriptions", "group_messages", "stories", "follows", "blocks", "sec_rate_limits", "storage_usage"]:
    s, b = req("GET", f"{B}/rest/v1/{t}?select=*&limit=1", None, AH)
    check(f"anon read {t} returns nothing", denied(s, b), (s, b))
for t, body in [("posts", {"body": "x"}), ("notifications", {"kind": "x"}), ("app_config", {"key": "__sec", "value": "1"}), ("admins", {})]:
    s, b = req("POST", f"{B}/rest/v1/{t}", body, AH)
    check(f"anon insert {t} denied", s >= 400, (s, b))
s, b = req("GET", f"{B}/rest/v1/app_config?select=key&limit=1", None, AH)
check("anon can still read app_config (update gate)", s == 200 and isinstance(b, list), (s, b))
s, b = req("POST", f"{B}/storage/v1/object/list/chat-media", {"prefix": "", "limit": 5}, AH)
check("anon cannot list chat-media", s >= 400 or b == [], (s, b))
s, b = req("GET", f"{B}/rest/v1/", None, AH)
check("anon cannot read OpenAPI schema with service-level detail", s in (200, 401, 403))  # informational
for fn in ["ai-chat", "translate", "captions", "transcribe", "voice-token", "ai-video", "media-sign"]:
    s, b = req("POST", f"{B}/functions/v1/{fn}", {"text": "hi", "target": "en"}, {})
    check(f"edge {fn} rejects no token", s in (401, 403), (s, b))
    s, b = req("POST", f"{B}/functions/v1/{fn}", {"text": "hi", "target": "en"}, AH)
    check(f"edge {fn} rejects anon key as user", s in (401, 403), (s, b))
for hdr in ({}, {"x-push-secret": "wrong-secret"}):
    s, b = req("POST", f"{B}/functions/v1/ai-job-worker", {}, hdr)
    check(f"ai-job-worker sweep without valid secret ({'bad' if hdr else 'none'}) denied", s == 401, (s, b))
    s, b = req("POST", f"{B}/functions/v1/ai-job-worker", {"job_id": str(uuid.uuid4())}, hdr)
    check("ai-job-worker job_id without auth denied", s == 401, (s, b))
    s, b = req("POST", f"{B}/functions/v1/push-drain", {"limit": 1}, hdr)
    check("push-drain without valid secret denied", s == 401, (s, b))
s, b = req("GET", f"{B}/functions/v1/share?p=/post/{uuid.uuid4()}&json=1", None, {})
check("share unknown post gives no data", not (isinstance(b, dict) and b.get("ok")), (s, b))
s, b = req("GET", f"{B}/functions/v1/media-sign?r=b2/../../etc/passwd", None, {})
check("media-sign rejects bad ref", s == 400, (s, b))
# ---------------- QA account ----------------
em, pw = os.environ.get("WANAS_QA_EMAIL"), os.environ.get("WANAS_QA_PASSWORD")
if not ((em and pw) or os.environ.get("WANAS_QA_TOKEN")):
    print("SKIP QA checks: set WANAS_QA_EMAIL / WANAS_QA_PASSWORD (aiproaz2026 QA account only)")
else:
    if os.environ.get("WANAS_QA_TOKEN"):
        s, r = 200, {"access_token": os.environ["WANAS_QA_TOKEN"], "user": {"id": os.environ["WANAS_QA_ID"]}}
    else:
        s, r = req("POST", f"{B}/auth/v1/token?grant_type=password", {"email": em, "password": pw}, {"apikey": ANON})
    if s != 200:
        print("FAIL QA login", s); sys.exit(1)
    TOK, ME = r["access_token"], r["user"]["id"]
    H = {"apikey": ANON, "authorization": "Bearer " + TOK, "prefer": "return=representation"}
    def g(path): return req("GET", f"{B}/rest/v1/{path}", None, H)
    def rpc(f, b): return req("POST", f"{B}/rest/v1/rpc/{f}", b, H)
    cleanup = []
    try:
        # self-verification
        s, prof = g(f"profiles?id=eq.{ME}&select=is_verified,verification_tone")
        before = prof[0] if isinstance(prof, list) and prof else {}
        for patch in ({"is_verified": True}, {"verification_tone": "red"}):
            s, b = req("PATCH", f"{B}/rest/v1/profiles?id=eq.{ME}", patch, H)
            check(f"QA cannot self-set {list(patch)[0]}", s >= 400, (s, b))
            if s < 400: req("PATCH", f"{B}/rest/v1/profiles?id=eq.{ME}", before, H)
        # forged / privileged writes on own rows (cleanup if they unexpectedly succeed)
        forged = [("notifications", {"recipient_id": ME, "kind": "ai_done", "title": "x", "payload": {}}),
                  ("subscriptions", {"user_id": ME, "status": "active"}), ("founding_members", {"user_id": ME, "seq": 1}),
                  ("withdraw_requests", {"user_id": ME, "status": "paid", "amount": 1000}), ("admins", {"user_id": ME}),
                  ("user_strikes", {"user_id": ME}), ("moderation_actions", {"target_id": ME}),
                  ("app_config", {"key": "__sec_probe", "value": "1"}), ("creator_earnings", {"user_id": ME, "amount": 999})]
        for t, body in forged:
            s, b = req("POST", f"{B}/rest/v1/{t}", body, H)
            check(f"QA forged insert into {t} denied", s >= 400, (s, b))
            if s < 400:
                rid = (b[0] if isinstance(b, list) and b else {}).get("id") if isinstance(b, (list,)) else None
                if rid: req("DELETE", f"{B}/rest/v1/{t}?id=eq.{rid}", None, H)
                elif t == "app_config": req("DELETE", f"{B}/rest/v1/app_config?key=eq.__sec_probe", None, H)
                else: print("  !! manual cleanup needed on", t)
        # cross-user READS must be empty
        for t, col in [("direct_messages", f"and=(sender_id.neq.{ME},recipient_id.neq.{ME})"), ("ai_chats", f"user_id=neq.{ME}"), ("ai_jobs", f"user_id=neq.{ME}"),
                       ("push_tokens", f"user_id=neq.{ME}"), ("withdraw_requests", f"user_id=neq.{ME}"), ("verification_requests", f"user_id=neq.{ME}"),
                       ("notifications", f"recipient_id=neq.{ME}"), ("profile_private", f"user_id=neq.{ME}"), ("subscriptions", f"user_id=neq.{ME}"),
                       ("sec_rate_limits", "key=neq.x"), ("storage_usage", "provider=neq.x"), ("client_error_reports", "id=neq.00000000-0000-0000-0000-000000000000")]:
            s, b = g(f"{t}?{col}&select=*&limit=3")
            check(f"QA cannot read others' {t}", denied(s, b), (s, str(b)[:120]))
        s, b = g("profiles?select=*&limit=3")
        bad = sorted({k for row in (b if isinstance(b, list) else []) for k in row if re.search(r"email|phone|token|password|secret|ip_", k, re.I)})
        check("profiles API exposes no contact/secret columns", not bad, bad)
        s, b = g("users?select=*&limit=1"); check("auth users not exposed via REST", s >= 400 or b == [], (s, b))
        # RPC abuse as a non-owner
        rand = str(uuid.uuid4())
        for f, body in [("set_my_badge_tone", {"p_tone": "red"}), ("review_verification", {"p_id": rand, "p_approve": True, "p_note": ""}),
                        ("request_withdrawal", {"p_method": "x"}), ("mod_restore", {"p_table": "posts", "p_id": rand}), ("claim_moderation_owner", {})]:
            s, b = rpc(f, body); check(f"QA non-owner rpc {f} denied", s >= 400, (s, b))
        # storage: write into somebody else's folder
        other = str(uuid.uuid4())
        for bk in ("chat-media", "dm-media", "squad-media"):
            s, b = req("POST", f"{B}/storage/v1/object/{bk}/{other}/probe.txt", None, {**H, "content-type": "text/plain", "x-upsert": "false"}, raw=b"x")
            check(f"QA cannot upload into another folder of {bk}", s >= 400, (s, b))
            if s < 400: req("DELETE", f"{B}/storage/v1/object/{bk}/{other}/probe.txt", None, H)
        # edge functions as QA
        EH = {"apikey": ANON, "authorization": "Bearer " + TOK}
        s, b = req("POST", f"{B}/functions/v1/voice-token", {"kind": "call", "id": f"{uuid.uuid4()}-{uuid.uuid4()}"}, EH); check("voice-token call room I am not part of -> 403", s == 403, (s, b))
        s, b = req("POST", f"{B}/functions/v1/voice-token", {"kind": "squad", "id": rand}, EH); check("voice-token squad I am not in -> 403", s == 403, (s, b))
        s, b = req("POST", f"{B}/functions/v1/voice-token", {"kind": "council", "id": rand, "action": "kick", "target": rand}, EH); check("voice-token kick without room -> 404/403", s in (403, 404), (s, b))
        s, b = req("POST", f"{B}/functions/v1/voice-token", {"kind": "<script>", "id": rand}, EH); check("voice-token bad kind -> 400", s == 400, (s, b))
        s, b = req("POST", f"{B}/functions/v1/media-sign", {"action": "delete", "refs": [f"b2/{other}/x.bin"]}, EH)
        check("media-sign cannot delete another user's ref", isinstance(b, dict) and b.get("deleted") == 0, (s, b))
        s, b = req("POST", f"{B}/functions/v1/media-sign", {"action": "put", "size": 10**13, "mime": "x", "name": "a"}, EH); check("media-sign rejects absurd size", s in (400, 503, 507), (s, b))
        s, b = req("POST", f"{B}/functions/v1/ai-job-worker", {"job_id": rand}, EH); check("ai-job-worker job I do not own -> 403", s == 403, (s, b))
        s, b = req("POST", f"{B}/functions/v1/ai-job-worker", {}, EH); check("ai-job-worker user sweep -> 401", s == 401, (s, b))
        s, b = req("POST", f"{B}/functions/v1/translate", {"text": "x", "target": "../../etc"}, EH); check("translate rejects unknown target", s == 400, (s, b))
        s, b = req("POST", f"{B}/functions/v1/captions", {"post": "not-a-uuid"}, EH); check("captions rejects bad id", s == 400, (s, b))
        s, b = req("POST", f"{B}/functions/v1/transcribe", {"path": "../x"}, EH); check("transcribe rejects traversal", s == 400, (s, b))
        # share must not leak a private post (creates one QA-owned private post, always deleted)
        s, b = req("POST", f"{B}/rest/v1/posts", {"author_id": ME, "body": "SEC-PROBE-PRIVATE", "audience": "private"}, H)
        pid = b[0]["id"] if s < 300 and isinstance(b, list) and b else None
        if pid:
            cleanup.append(("posts", pid))
            s, b = req("GET", f"{B}/functions/v1/share?p=/post/{pid}", None, {})
            check("share page does not show private post body", "SEC-PROBE-PRIVATE" not in (b if isinstance(b, str) else json.dumps(b)), s)
            s, b = req("GET", f"{B}/functions/v1/share?p=/post/{pid}&json=1", None, {})
            check("share json refuses private post", not (isinstance(b, dict) and b.get("ok")), (s, b))
        else:
            print("SKIP share leak test: could not create QA probe post", s, str(b)[:120])
        if "--burst" in sys.argv:
            codes = [req("POST", f"{B}/functions/v1/voice-token", {"kind": "squad", "id": rand}, EH)[0] for _ in range(250)]
            check("voice-token rate limit kicks in (429 seen within 250 calls)", 429 in codes, sorted(set(codes)))
    finally:
        for t, i in cleanup:
            s, _ = req("DELETE", f"{B}/rest/v1/{t}?id=eq.{i}", None, H); print("cleanup", t, i, s)
print(f"\n{sum(RES)}/{len(RES)} passed"); sys.exit(0 if all(RES) else 1)
