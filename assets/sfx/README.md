# assets/sfx — أصوات ونس الأصلية

Every `.wav` in this folder is **original work**: synthesised from scratch by
`scripts-sfx/gen_sfx.py` (sine partials + filtered noise). Nothing here is sampled,
downloaded or copied from a sound library, so there is no third-party licence and no
attribution to carry. The old library-based set in `assets/sounds/` keeps its own
`LICENSES.md`.

## Files

| File | Used for | Length |
|---|---|---|
| `tab.wav` | every button tap | 90 ms |
| `publish.wav` | post / story published | 320 ms |
| `share.wav` | share sheet sent | 255 ms |
| `done.wav` | pull-to-refresh finished | 260 ms |
| `react-ahbbto.wav` | reaction أحببته | 250 ms |
| `react-mobhir.wav` | reaction مبهر | 250 ms |
| `react-wrood.wav` | reaction ورود | 220 ms |
| `react-abkani.wav` | reaction أبكاني | 270 ms |
| `react-sakhsakhni.wav` | reaction سخسخني | 215 ms |
| `react-adaamo.wav` | reaction أدعمه | 210 ms |
| `react-athar.wav` | reaction أثر فيّ | 260 ms |
| `react-wansatni.wav` | reaction ونسّتني | 235 ms |
| `react-laauafiq.wav` | reaction لا أوافقك الرأي | 170 ms |

## Format and budget

Mono, 22 050 Hz, 16-bit PCM. Each file is under 15 KB and the folder totals ~130 KB
(limit 200 KB). The generator refuses to write a file that breaks either limit.

## Regenerate

```
python3 scripts-sfx/gen_sfx.py            # writes this folder
python3 scripts-sfx/gen_sfx.py --list     # prints the recipe table, writes nothing
```

The script is deterministic (fixed noise seeds), standard library only, and takes under
a second. Tweak the recipes at the bottom of the script to change a sound.

## Playing them

`lib/sfx.ts` owns playback (lazy players, respects the device silent switch, persisted
on/off under the AsyncStorage key `wanas-sfx`).
