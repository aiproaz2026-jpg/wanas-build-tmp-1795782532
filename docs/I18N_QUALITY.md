# UI language quality

Source of truth is the Arabic literal in code. `lib/i18n-catalog/dict/<lang>.json` maps each Arabic string to its translation. At runtime the lookup order is: chosen language, then English, then the Arabic original. Raw keys never show.

| Language | Status |
|---|---|
| ar | original |
| en, fr | human-written (by the build agent), complete, all strings |
| de, hi, id, it, nl, pt, ru, tr | first 250 strings written by hand; the rest falls back to English |
| ur, zh, fa, tr, es, de, ja, ko, pl, hi, id | machine translated from the English catalog (free Google gtx endpoint through `scripts/machine-translate.mjs`), complete, not reviewed by a native speaker |
| ckb, am and the other 40+ picker languages | English fallback for now |

Machine translated text can be wrong or stiff. Placeholders (`{0}`, `%s`) and emoji are checked at build time; any entry that loses one is dropped and falls back to English.

To fill more languages: `node scripts/machine-translate.mjs <codes>` then `node scripts/build-i18n-dicts.mjs`. The gtx endpoint throttles by IP; if it answers 302 or 429, wait and retry.

## Downloadable language packs (no new build needed)

Finished languages are bundled in the app. On a language switch the app also loads `i18n/<lang>.json` from the public Supabase Storage bucket `i18n` (`{ "v": n, "d": { arabic: translation } }`, versions listed in `manifest.json`), stores it on the device, and uses it over the bundled one. English stays the fallback per string. A failed fetch changes nothing. Entries that lose a `{0}`, `%s` or emoji are ignored on the device.

To publish more or updated languages after the APK ships: `node scripts/machine-translate.mjs <codes>`, `node scripts/build-i18n-dicts.mjs`, `python3 scripts/upload-i18n-packs.py` (bumps the version only for packs whose content changed). The bucket is read-only for the public; writes need the service key (checked: anon upload is denied). The app picks up a new version the next time that language is active, then reloads the UI once.
