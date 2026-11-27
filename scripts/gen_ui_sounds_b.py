"""Original UI sounds for WANAS stream B (pure synthesis, no samples).
Generates: ui/nav.wav (soft tab tap), ui/react-*.wav (one soft rising sound per reaction).
refresh.wav is NOT touched."""
import numpy as np, wave, os
SR = 44100
OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "sounds", "ui")

def tone(f0, f1, dur, vol=1.0, harm=(1, .25, .08)):
    n = int(SR * dur); t = np.arange(n) / SR
    f = f0 + (f1 - f0) * (t / dur) ** 1.5
    ph = 2 * np.pi * np.cumsum(f) / SR
    y = sum(a * np.sin((i + 1) * ph) for i, a in enumerate(harm))
    a = int(SR * .006); r = int(SR * min(.09, dur * .6))
    env = np.ones(n); env[:a] = np.linspace(0, 1, a)
    env[-r:] *= np.linspace(1, 0, r) ** 2
    env *= np.exp(-t * (2.2 / dur))
    return vol * y * env

def mix(parts, total):
    y = np.zeros(int(SR * total))
    for start, s in parts:
        i = int(SR * start); y[i:i + len(s)] += s[:len(y) - i]
    m = np.max(np.abs(y)) or 1
    return y / m * 0.8

def save(name, y):
    with wave.open(os.path.join(OUT, name), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(y, -1, 1) * 32767).astype("<i2").tobytes())

# soft tab tap: short low "pop" with tiny upward chirp, airy and quiet
save("nav.wav", mix([(0, tone(420, 560, .09, 1, (1, .12))), (0.004, tone(840, 900, .05, .18, (1,)))], .11))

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
        parts.append((t0, tone(a, b, .2, 1, (1, .3, .1)))); t0 += .085
    save(f"react-{k}.wav", mix(parts, t0 + .25))
print("ok")
