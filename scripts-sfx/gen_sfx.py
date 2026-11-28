#!/usr/bin/env python3
"""WANAS SFX generator — writes assets/sfx/*.wav (original sounds, no samples).

Why this exists
---------------
Every sound in assets/sfx/ is synthesised from sine partials and filtered noise by
this script. Nothing is downloaded, sampled or copied from a sound library, so the
whole set is original work owned by the app (no attribution, no licence file needed).

Run it (Python 3.9+, standard library only, no pip installs):

    python3 scripts-sfx/gen_sfx.py              # write assets/sfx/
    python3 scripts-sfx/gen_sfx.py --out DIR    # write somewhere else
    python3 scripts-sfx/gen_sfx.py --list       # show the recipe table, write nothing

Output contract (checked at the end of every run):
    * mono, 22 050 Hz, 16-bit PCM WAV
    * each file under 15 KB, the whole folder under 200 KB
    * peak normalised to 0.89, faded in/out so nothing clicks
    * deterministic: same script -> byte-identical files (fixed noise seeds)

The set
-------
UI:        tab (every button), publish (post/story sent), share, done (refresh finished)
Reactions: one short, distinct sound per reaction id in constants/wanas.ts

Tuning the sounds: every recipe is a few lines in RECIPES at the bottom of this file.
Frequencies are in Hz, durations in seconds. Keep sounds short (<= 0.30 s) or the
15 KB-per-file budget breaks at 22 050 Hz mono 16-bit (about 44 bytes per ms).
"""

from __future__ import annotations

import argparse
import math
import os
import random
import struct
import sys
import wave

SR = 22050
MAX_FILE_BYTES = 15 * 1024
MAX_TOTAL_BYTES = 200 * 1024
PEAK = 0.89

# --------------------------------------------------------------------------- #
# building blocks
# --------------------------------------------------------------------------- #

# A partial is (frequency ratio, amplitude, decay multiplier). Higher partials get a
# smaller multiplier so they die away first — that is what makes struck/bell tones
# sound natural instead of like a flat synth pad.
MARIMBA = ((1.0, 1.00, 1.00), (3.93, 0.34, 0.45), (9.20, 0.11, 0.22))
BELL = ((1.0, 1.00, 1.00), (2.00, 0.46, 0.72), (3.01, 0.22, 0.50), (4.17, 0.13, 0.34), (5.43, 0.07, 0.24))
SOFT = ((1.0, 1.00, 1.00), (2.00, 0.16, 0.60), (3.00, 0.05, 0.40))
GLASS = ((1.0, 1.00, 1.00), (2.76, 0.30, 0.55), (5.40, 0.12, 0.30))


def tone(
    freq: float,
    dur: float,
    partials=SOFT,
    decay: float = 0.16,
    attack: float = 0.004,
    glide_to: float | None = None,
    vibrato_hz: float = 0.0,
    vibrato_depth: float = 0.0,
    odd_phase: bool = True,
) -> list[float]:
    """Additive tone with per-partial exponential decay and an optional pitch glide."""
    n = max(1, int(dur * SR))
    out = [0.0] * n
    phase = 0.0
    for i in range(n):
        t = i / SR
        if glide_to is None:
            f = freq
        else:  # exponential glide sounds musical; linear glides sound like a siren
            f = freq * (glide_to / freq) ** (i / (n - 1))
        if vibrato_hz:
            f *= 1.0 + vibrato_depth * math.sin(2.0 * math.pi * vibrato_hz * t)
        phase += 2.0 * math.pi * f / SR
        s = 0.0
        for k, (ratio, amp, dec) in enumerate(partials):
            # a small fixed phase offset per partial avoids a hard "click" transient
            off = (k * 0.7) if odd_phase else 0.0
            s += amp * math.exp(-t / max(1e-4, decay * dec)) * math.sin(phase * ratio + off)
        a = 1.0 if attack <= 0 else min(1.0, t / attack)
        out[i] = s * a
    return out


def noise(
    dur: float,
    lowpass_hz: float | None = None,
    highpass_hz: float | None = None,
    seed: int = 1,
    curve=lambda p: 1.0,
    lowpass_to: float | None = None,
) -> list[float]:
    """White noise through simple one-pole filters, with an amplitude curve over p in 0..1."""
    rnd = random.Random(seed)
    n = max(1, int(dur * SR))
    out = [0.0] * n
    lp = 0.0
    hp_lp = 0.0
    for i in range(n):
        p = i / (n - 1)
        x = rnd.uniform(-1.0, 1.0)
        if lowpass_hz is not None:
            cutoff = lowpass_hz if lowpass_to is None else lowpass_hz + (lowpass_to - lowpass_hz) * p
            a = math.exp(-2.0 * math.pi * cutoff / SR)
            lp = (1.0 - a) * x + a * lp
            x = lp
        if highpass_hz is not None:
            # one-pole highpass = input minus its own low-passed version
            a = math.exp(-2.0 * math.pi * highpass_hz / SR)
            hp_lp = (1.0 - a) * x + a * hp_lp
            x = x - hp_lp
        out[i] = x * curve(p)
    return out


def mix(*signals: list[float]) -> list[float]:
    n = max(len(s) for s in signals)
    out = [0.0] * n
    for s in signals:
        for i, v in enumerate(s):
            out[i] += v
    return out


def at(sig: list[float], delay: float) -> list[float]:
    """Delay a signal by `delay` seconds (used to stack notes)."""
    pad = [0.0] * int(delay * SR)
    return pad + sig


def gain(sig: list[float], g: float) -> list[float]:
    return [v * g for v in sig]


def fade(sig: list[float], in_ms: float = 3.0, out_ms: float = 18.0) -> list[float]:
    n = len(sig)
    fi = max(1, int(in_ms * SR / 1000.0))
    fo = max(1, int(out_ms * SR / 1000.0))
    out = list(sig)
    for i in range(min(fi, n)):
        out[i] *= i / fi
    for i in range(min(fo, n)):
        out[n - 1 - i] *= i / fo
    return out


def highpass_signal(sig: list[float], hz: float = 180.0, passes: int = 2) -> list[float]:
    """Remove sub-bass the phone speaker cannot reproduce, so the audible part gets the headroom."""
    a = math.exp(-2.0 * math.pi * hz / SR)
    out = list(sig)
    for _ in range(max(1, passes)):
        lp = 0.0
        nxt = []
        for v in out:
            lp = (1.0 - a) * v + a * lp
            nxt.append(v - lp)
        out = nxt
    return out


def thump(freq: float = 150.0, dur: float = 0.055, glide_to: float = 115.0, level: float = 0.35) -> list[float]:
    """A short low-mid knock that gives a hit some body on a small phone speaker."""
    return gain(tone(freq, dur, SOFT, decay=0.016, attack=0.0015, glide_to=glide_to), level)


def normalize(sig: list[float], peak: float = PEAK) -> list[float]:
    hi = max((abs(v) for v in sig), default=0.0)
    if hi < 1e-9:
        return sig
    k = peak / hi
    return [v * k for v in sig]


def write_wav(path: str, sig: list[float]) -> int:
    frames = bytearray()
    for v in sig:
        s = int(max(-1.0, min(1.0, v)) * 32767.0)
        frames += struct.pack("<h", s)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(bytes(frames))
    return os.path.getsize(path)


# --------------------------------------------------------------------------- #
# the 13 sounds
# --------------------------------------------------------------------------- #
# Two rules kept everywhere below: keep the musical content above ~350 Hz (phone
# speakers drop off hard below that) and keep every sound under 0.30 s so a tap
# never waits for the previous one to finish.


def sfx_tab() -> list[float]:
    """Soft wooden tick — the sound of every tap. 90 ms, warm, never annoying."""
    body = tone(880.0, 0.09, MARIMBA, decay=0.020, attack=0.0015, glide_to=760.0)
    click = noise(0.010, lowpass_hz=3400, seed=11, curve=lambda p: math.exp(-p * 7))
    return mix(gain(body, 0.80), gain(click, 0.30), thump(190.0, 0.035, 160.0, 0.18))


def sfx_publish() -> list[float]:
    """Post/story sent: two-note marimba lift (C5 -> G5) with a light shimmer tail."""
    a = tone(523.25, 0.16, MARIMBA, decay=0.050, attack=0.002, glide_to=505.0)
    b = tone(783.99, 0.24, MARIMBA, decay=0.070, attack=0.002)
    shimmer = noise(0.18, highpass_hz=5600, seed=21, curve=lambda p: math.exp(-p * 5))
    return mix(
        gain(a, 0.55),
        at(gain(b, 0.62), 0.080),
        at(gain(shimmer, 0.15), 0.055),
        thump(165.0, 0.05, 130.0, 0.28),
    )


def sfx_share() -> list[float]:
    """Share: a short airy whoosh that opens up, landing on one bright glass note."""
    whoosh = noise(
        0.18,
        lowpass_hz=700,
        lowpass_to=4600,
        seed=31,
        curve=lambda p: math.sin(math.pi * p) ** 1.2,
    )
    chime = tone(1174.66, 0.16, GLASS, decay=0.055, attack=0.002)
    return mix(gain(whoosh, 0.5), at(gain(chime, 0.85), 0.095))


def sfx_done() -> list[float]:
    """Refresh finished: one warm chord that settles (G4 + D5), 260 ms."""
    low = tone(392.0, 0.26, BELL, decay=0.080, attack=0.004, glide_to=370.0)
    high = tone(587.33, 0.22, BELL, decay=0.065, attack=0.003)
    top = tone(783.99, 0.14, GLASS, decay=0.045, attack=0.004)
    return mix(gain(low, 0.55), at(gain(high, 0.48), 0.012), at(gain(top, 0.16), 0.030))


def sfx_love() -> list[float]:
    """أحببته — a heartbeat: two soft knocks, then a warm note blooming on top."""
    beat = tone(150.0, 0.10, SOFT, decay=0.028, attack=0.004, glide_to=112.0)
    beat2 = tone(140.0, 0.09, SOFT, decay=0.024, attack=0.004, glide_to=105.0)
    bloom = tone(659.25, 0.19, BELL, decay=0.060, attack=0.006)
    return mix(
        gain(beat, 0.75),
        at(gain(beat2, 0.45), 0.095),
        at(gain(bloom, 0.42), 0.060),
        at(gain(thump(210.0, 0.035, 170.0, 0.22), 1.0), 0.0),
    )


def sfx_impressive() -> list[float]:
    """مبهر — three sparkles climbing (E6, G#6, B6), like light catching on glass."""
    notes = [1318.51, 1661.22, 1975.53]
    parts = []
    for i, f in enumerate(notes):
        parts.append(at(gain(tone(f, 0.15, GLASS, decay=0.040, attack=0.0015), 0.52 - i * 0.06), i * 0.050))
    air = noise(0.20, highpass_hz=7000, seed=41, curve=lambda p: math.exp(-p * 4.5))
    return mix(*parts, gain(air, 0.20))


def sfx_roses() -> list[float]:
    """ورود — a soft plucked note with a breath of air, like petals brushing past."""
    pluck = tone(440.0, 0.19, MARIMBA, decay=0.055, attack=0.004, glide_to=466.16)
    second = tone(659.25, 0.14, MARIMBA, decay=0.035, attack=0.003)
    air = noise(0.22, lowpass_hz=2600, highpass_hz=1100, seed=51, curve=lambda p: math.sin(math.pi * p) ** 2)
    return mix(gain(pluck, 0.78), at(gain(second, 0.30), 0.055), gain(air, 0.09))


def sfx_cried() -> list[float]:
    """أبكاني — a gentle falling minor third (E5 -> C5), soft and slow, no sting."""
    a = tone(659.25, 0.15, SOFT, decay=0.080, attack=0.010)
    b = tone(523.25, 0.20, SOFT, decay=0.095, attack=0.009, glide_to=505.0)
    breath = noise(0.20, lowpass_hz=1800, highpass_hz=600, seed=71, curve=lambda p: math.sin(math.pi * p) ** 2)
    return mix(gain(a, 0.50), at(gain(b, 0.58), 0.070), gain(breath, 0.06))


def sfx_laugh() -> list[float]:
    """سخسخني — a playful "boing": quick bend up then down with a light wobble."""
    boing = tone(320.0, 0.15, MARIMBA, decay=0.050, attack=0.002, glide_to=560.0, vibrato_hz=18, vibrato_depth=0.05)
    tail = tone(470.0, 0.09, MARIMBA, decay=0.026, attack=0.002, glide_to=360.0, vibrato_hz=15, vibrato_depth=0.04)
    return mix(gain(boing, 0.65), at(gain(tail, 0.32), 0.125), at(gain(thump(180.0, 0.03, 150.0, 0.16), 1.0), 0.0))


def sfx_support() -> list[float]:
    """أدعمه — a firm perfect fifth (D4 -> A4), short and steady, a hand on the shoulder."""
    a = tone(293.66, 0.16, SOFT, decay=0.070, attack=0.005)
    b = tone(440.0, 0.17, SOFT, decay=0.075, attack=0.005)
    return mix(gain(a, 0.60), at(gain(b, 0.52), 0.040), thump(170.0, 0.04, 140.0, 0.20))


def sfx_touched() -> list[float]:
    """أثر فيّ — one warm bell with a soft octave above, quiet and unhurried."""
    body = tone(523.25, 0.26, BELL, decay=0.100, attack=0.005, glide_to=505.0)
    top = tone(1046.5, 0.18, SOFT, decay=0.070, attack=0.008)
    return mix(gain(body, 0.60), at(gain(top, 0.20), 0.015))


def sfx_entertained() -> list[float]:
    """ونسّتني — a light two-note rise (D5 -> A5), smiling, over quickly."""
    a = tone(587.33, 0.12, MARIMBA, decay=0.038, attack=0.002)
    b = tone(880.0, 0.17, MARIMBA, decay=0.052, attack=0.002)
    return mix(gain(a, 0.55), at(gain(b, 0.60), 0.065), thump(180.0, 0.03, 150.0, 0.16))


def sfx_disagree() -> list[float]:
    """لا أوافقك الرأي — two muted taps, stepping down. A calm "no", not a buzzer."""
    a = tone(440.0, 0.09, SOFT, decay=0.026, attack=0.004, glide_to=415.0)
    b = tone(392.0, 0.10, SOFT, decay=0.028, attack=0.004, glide_to=370.0)
    thud = noise(0.022, lowpass_hz=1900, seed=61, curve=lambda p: math.exp(-p * 9))
    return mix(gain(a, 0.62), at(gain(b, 0.55), 0.070), at(gain(thud, 0.25), 0.0))


# file name -> recipe. ASCII names on purpose: Metro and git handle them everywhere.
RECIPES: list[tuple[str, str, object]] = [
    ("tab", "UI: every button tap", sfx_tab),
    ("publish", "UI: post / story published", sfx_publish),
    ("share", "UI: share sheet sent", sfx_share),
    ("done", "UI: refresh finished", sfx_done),
    ("react-ahbbto", "reaction: أحببته", sfx_love),
    ("react-mobhir", "reaction: مبهر", sfx_impressive),
    ("react-wrood", "reaction: ورود", sfx_roses),
    ("react-abkani", "reaction: أبكاني", sfx_cried),
    ("react-sakhsakhni", "reaction: سخسخني", sfx_laugh),
    ("react-adaamo", "reaction: أدعمه", sfx_support),
    ("react-athar", "reaction: أثر فيّ", sfx_touched),
    ("react-wansatni", "reaction: ونسّتني", sfx_entertained),
    ("react-laauafiq", "reaction: لا أوافقك الرأي", sfx_disagree),
]


def default_out_dir() -> str:
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(root, "assets", "sfx")


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Generate the WANAS sound-effect set.")
    ap.add_argument("--out", default=default_out_dir(), help="output folder (default: assets/sfx)")
    ap.add_argument("--list", action="store_true", help="print the recipe table and exit")
    args = ap.parse_args(argv)

    if args.list:
        for name, label, _fn in RECIPES:
            print(f"{name:22s} {label}")
        return 0

    os.makedirs(args.out, exist_ok=True)
    total = 0
    failures: list[str] = []
    print(f"WANAS sfx -> {args.out}  ({SR} Hz mono 16-bit)")
    print(f"{'file':24s} {'dur':>7s} {'bytes':>7s} {'peak':>6s}  label")
    for name, label, fn in RECIPES:
        sig = normalize(highpass_signal(fade(fn(), 2.5, 18.0), 170.0))
        path = os.path.join(args.out, f"{name}.wav")
        size = write_wav(path, sig)
        total += size
        peak = max(abs(v) for v in sig) if sig else 0.0
        print(f"{name + '.wav':24s} {len(sig) / SR:6.3f}s {size:7d} {peak:6.3f}  {label}")
        if size > MAX_FILE_BYTES:
            failures.append(f"{name}.wav is {size} bytes (limit {MAX_FILE_BYTES})")
        if len(sig) / SR > 0.35:
            failures.append(f"{name}.wav is {len(sig) / SR:.3f}s (keep under 0.35s)")

    print(f"{'TOTAL':24s} {'':7s} {total:7d} bytes ({total / 1024:.1f} KB)")
    if total > MAX_TOTAL_BYTES:
        failures.append(f"total {total} bytes (limit {MAX_TOTAL_BYTES})")

    if failures:
        print("\nFAILED:")
        for f in failures:
            print("  - " + f)
        return 1
    print("\nOK: all files within budget.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
