"""Original UI sounds for WANAS stream B (pure synthesis, no samples).
Generates: ui/nav.wav (soft tab tap), ui/react-*.wav (one soft rising sound per reaction).
refresh.wav is NOT touched."""
import numpy as np, wave, os
SR = 44100
LEVEL = 0.26  # refresh.wav peaks ~0.25 FS; keep the same loudness
OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "sounds", "ui")

def tone(f0, f1, dur, vol=1.0, harm=(1, .06)):
    n = int(SR * dur); t = np.arange(n) / SR
    f = f0 + (f1 - f0) * (t / dur) ** 1.5
    ph = 2 * np.pi * np.cumsum(f) / SR
    y = sum(a * np.sin((i + 1) * ph) for i, a in enumerate(harm))
    a = int(SR * .014); r = int(SR * min(.12, dur * .7))
    env = np.ones(n); env[:a] = np.linspace(0, 1, a)
    env[-r:] *= np.linspace(1, 0, r) ** 2
    env *= np.exp(-t * (3.2 / dur))
    return vol * y * env

def mix(parts, total):
    y = np.zeros(int(SR * total))
    for start, s in parts:
        i = int(SR * start); y[i:i + len(s)] += s[:len(y) - i]
    m = np.max(np.abs(y)) or 1
    return y / m * LEVEL

def save(name, y):
    with wave.open(os.path.join(OUT, name), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(y, -1, 1) * 32767).astype("<i2").tobytes())

# soft tab tap: short low "pop" with tiny upward chirp, airy and quiet
save("nav.wav", mix([(0, tone(500, 560, .10, 1, (1, .04)))], .12))

# reactions: soft rising 2-3 note motifs, each with its own interval/colour (Hz)
R = {
 "wansatni": [(392, 523), (523, 659)],            # warm 'hello' rise
 "wrood":    [(523, 659), (659, 784), (784, 988)],  # blossoming arpeggio
 "athar":    [(330, 392), (392, 494)],            # tender, low
 "mobhir":   [(523, 784), (784, 1047), (1047, 1319)],  # sparkle
 "ahbbto":   [(440, 587), (587, 740), (740, 880)],     # love
 "adaamo":   [(349, 466), (466, 587)],            # supportive, steady
 "abkani":   [(311, 349), (349, 415)],            # soft sympathetic, slow rise
 "sakhsakhni": [(587, 740), (740, 587), (587, 880)],  # playful wobble rise
 "laauafiq": [(294, 330), (330, 392)],            # neutral low rise
}
for k, notes in R.items():
    parts = []; t0 = 0
    for a, b in notes:
        parts.append((t0, tone(a, b, .16, 1, (1, .05)))); t0 += .075
    save(f"react-{k}.wav", mix(parts, t0 + .2))
print("ok")
