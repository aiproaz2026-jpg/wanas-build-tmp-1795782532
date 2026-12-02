#!/usr/bin/env python3
"""Probe every candidate model in the ai-gateway pools with REAL samples and count only the ones that pass.

Usage (keys come from the environment, never printed):
  WANAS_SB_URL=https://<ref>.supabase.co WANAS_SERVICE_KEY=<service role> python3 scripts/ai_pool_probe.py [--pool speech|image|video|all] [--json out.json]
Needs: ffmpeg, Pillow, gTTS (pip install gTTS; free) for the speech samples. Or pass --audio-en / --audio-ar files.
Pass rules: speech EN must contain 'test' or 'voice' or 'wanas'; image must name the word/colour/shape; video must name a colour;
silence sample must come back none:true from the gateway (no-speech guard) -- reported separately.
"""
import argparse, base64, json, os, subprocess, sys, tempfile, urllib.request, urllib.error, re
SB = os.environ.get("WANAS_SB_URL", "").rstrip("/"); KEY = os.environ.get("WANAS_SERVICE_KEY", "")
if not SB or not KEY: sys.exit("set WANAS_SB_URL and WANAS_SERVICE_KEY")
ap = argparse.ArgumentParser(); ap.add_argument("--pool", default="all"); ap.add_argument("--json"); ap.add_argument("--audio-en"); ap.add_argument("--audio-ar"); ap.add_argument("--batch", type=int, default=3)
a = ap.parse_args(); tmp = tempfile.mkdtemp()
b64 = lambda p: base64.b64encode(open(p, "rb").read()).decode()

def post(body, t=150):
    r = urllib.request.Request(SB + "/functions/v1/ai-gateway", json.dumps(body).encode(), {"authorization": "Bearer " + KEY, "content-type": "application/json"})
    try: return json.load(urllib.request.urlopen(r, timeout=t))
    except urllib.error.HTTPError as e: return {"ok": False, "http": e.code, "body": e.read()[:200].decode("utf8", "ignore")}
    except Exception as e: return {"ok": False, "err": str(e)[:150]}

def samples():
    from PIL import Image, ImageDraw
    s = {}
    en = a.audio_en
    if not en:
        from gtts import gTTS; en = tmp + "/en.mp3"; gTTS("hello this is a test of the wanas app voice message", lang="en").save(en)
    ar = a.audio_ar
    if not ar:
        from gtts import gTTS; ar = tmp + "/ar.mp3"; gTTS("اهلا يا جماعة النهارده هنروح السينما بالليل", lang="ar").save(ar)
    sil = tmp + "/sil.mp3"; subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono", "-t", "6", "-b:a", "64k", sil], check=True)
    s["en"], s["ar"], s["sil"] = b64(en), b64(ar), b64(sil)
    im = Image.new("RGB", (640, 400), "white"); d = ImageDraw.Draw(im); d.ellipse((60, 80, 300, 320), fill="red"); d.text((340, 180), "WANAS 7", fill="black")
    im = im.resize((1280, 800)); im2 = Image.new("RGB", (1280, 800), "white"); d2 = ImageDraw.Draw(im2); d2.ellipse((120, 160, 600, 640), fill="red"); d2.rectangle((700, 200, 1100, 600), fill="blue")
    p = tmp + "/i.png"; im2.save(p); s["img"] = b64(p)
    frames = []
    for i, c in enumerate(["red", "blue", "green"]):
        f = Image.new("RGB", (320, 240), c); fp = f"{tmp}/f{i}.jpg"; f.save(fp, quality=85); frames.append(fp)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "1", "-start_number", "0", "-i", tmp + "/f%d.jpg", "-c:v", "libx264", "-pix_fmt", "yuv420p", tmp + "/v.mp4"], check=True)
    s["vid"] = b64(tmp + "/v.mp4"); s["frames"] = [b64(f) for f in frames]
    return s

def judge(pool, text, kind):
    t = (text or "").lower()
    if pool == "speech": return bool(re.search(r"test|voice|wanas|wannas|وناس", t)) if kind == "en" else bool(re.search("سينم|جماع|النهارد", t))
    if pool == "image": return bool(re.search(r"red|blue|circle|square|rectangle|حمر|أزرق|ازرق|دايرة|دائرة|مربع|مستطيل", t))
    return bool(re.search(r"red|blue|green|حمر|أزرق|ازرق|اخضر|أخضر", t))

def run_pool(pool, S):
    lst = post({"pool": pool, "list": True}); ents = [e["id"] for e in lst.get("entries", [])]
    cfg = {e["id"]: e["configured"] for e in lst.get("entries", [])}
    out = {}
    ids = [i for i in ents if cfg[i]]
    for i in ents:
        if not cfg[i]: out[i] = {"status": "nokey"}
    for k in range(0, len(ids), a.batch):
        chunk = ids[k:k + a.batch]
        if pool == "speech": body = {"pool": pool, "probe": True, "ids": chunk, "samples": {"audio_b64": S["en"], "audio_mime": "audio/mpeg"}}
        elif pool == "image": body = {"pool": pool, "probe": True, "ids": chunk, "samples": {"image_b64": S["img"], "image_mime": "image/png", "prompt": "Name the shapes and colours you see in this image."}}
        else: body = {"pool": pool, "probe": True, "ids": chunk, "samples": {"video_b64": S["vid"], "video_mime": "video/mp4", "frames_b64": S["frames"], "prompt": "Which colours appear, in order? One short sentence."}}
        r = post(body)
        for x in r.get("results", [{"id": c, "status": "fail", "note": str(r)[:100]} for c in chunk]):
            if x["status"] == "ok" and not judge(pool, x.get("text", ""), "en"): x["status"] = "wrong"
            out[x["id"]] = x; print(pool, x["id"], x["status"], x.get("ms", ""), (x.get("text") or x.get("note") or "")[:60].replace("\n", " "), flush=True)
    if pool == "speech":  # حارس "مفيش كلام" على الصمت، وعربي على الأفضل
        r = post({"pool": "speech", "audio_b64": S["sil"], "mime": "audio/mpeg"}); out["_silence_guard"] = {"none": r.get("none"), "text": r.get("text"), "model": r.get("model"), "pass": bool(r.get("ok") and r.get("none"))}
        r = post({"pool": "speech", "audio_b64": S["ar"], "mime": "audio/mpeg"}); out["_arabic_e2e"] = {"text": r.get("text"), "model": r.get("model"), "pass": judge("speech", r.get("text", ""), "ar")}
    return out

S = samples(); res = {}
for p in (["speech", "image", "video"] if a.pool == "all" else [a.pool]):
    res[p] = run_pool(p, S)
print("\n=== WORKING COUNT (only models that passed) ===")
for p, r in res.items():
    ok = [k for k, v in r.items() if not k.startswith("_") and v.get("status") == "ok"]
    prov = sorted({k.split(":")[0] for k in ok})
    print(f"{p}: {len(ok)} passed / {len([k for k in r if not k.startswith('_')])} candidates; providers: {prov}; nokey: {sum(1 for k,v in r.items() if v.get('status')=='nokey')}")
    for k in ("_silence_guard", "_arabic_e2e"):
        if k in r: print("   ", k, r[k])
if a.json: json.dump(res, open(a.json, "w"), ensure_ascii=False, indent=1)
