# UI language quality

Source of truth is the Arabic literal in code. `lib/i18n-catalog/dict/<lang>.json` maps each Arabic string to its translation. At runtime the lookup order is: chosen language, then English, then the Arabic original. Raw keys never show.

| Language | Status |
|---|---|
| ar | original |
| en, fr | human-written (by the build agent), complete, all strings |
| de, hi, id, it, nl, pt, ru, tr | first 250 strings written by hand; the rest falls back to English |
| ur, zh, fa, tr, es, de, ja, ko | machine translated from the English catalog (free Google gtx endpoint through `scripts/machine-translate.mjs`), complete, not reviewed by a native speaker |
| pl and others in the picker | 60 core keys only (tabs, buttons); everything else falls back to English |
| ckb, am and the other 40+ picker languages | English fallback for now |

Machine translated text can be wrong or stiff. Placeholders (`{0}`, `%s`) and emoji are checked at build time; any entry that loses one is dropped and falls back to English.

To fill more languages: `node scripts/machine-translate.mjs <codes>` then `node scripts/build-i18n-dicts.mjs`. The gtx endpoint throttles by IP; if it answers 302 or 429, wait and retry.
