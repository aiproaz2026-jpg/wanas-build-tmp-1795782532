# Privacy of the AI assistant and translation (Gemini)

Checked 2026-11-27.

## What our functions send and keep
- `ai-chat` sends to Google: the last 20 messages of that chat, the system prompt and the API key in a header. No user id, email, username or profile data.
- `translate` sends to Google: the text (max 3000 chars) and the target language. No user id.
- Neither function writes prompts to logs or tables. `translate` keeps a cache row in `ai_cache`: a SHA-256 hash of (language + text) as key and the translated text as value, no user id, deleted after 30 days (`ai_cache_prune()`). If chat messages must not be cached, translation of private chats can bypass the cache (open decision for the owner).
- Requests include `store: false` where Google accepts it (see Google logging below), with automatic retry without it if the API rejects the field.

## What Google's terms say (sources)
- Free ("unpaid quota") Gemini API: Google may use the prompts and responses to improve its products, and human reviewers may read them. Google says it disconnects the data from the Google Account, API key and Cloud project before reviewers see it, and says not to send sensitive, confidential or personal information. Source: https://ai.google.dev/gemini-api/terms (section "Unpaid Services").
- In the EEA, Switzerland and the UK the paid-service terms apply even on the free tier (no training use). Same page.
- Paid quota: prompts are not used to improve products; logged only for a limited time for abuse detection. Same page. (We do not use paid services.)
- API usage logs in the AI Studio dashboard: storage is only available on paid-tier projects. For new projects created from 2026-10-26 the Generate Content API stores requests by default, per-request `store` overrides it. Source: https://ai.google.dev/gemini-api/docs/logs-datasets
- I found no Google page saying API prompts show up in the personal "Gemini Apps Activity" history of the account that owns the key. The logs page describes a separate AI Studio project logs dashboard, visible to whoever owns the project/key.

## Plain answer
One shared key does not tell Google which WANAS user wrote what, and we send no identifiers. But on the free tier Google can read and use the text, and anyone with access to the key's AI Studio project could see logs if logging is on. So: do not send private chats, passwords or personal data to the assistant, tell users the assistant is not private, and keep the project's logging off.

## To do for the owner
- Show a one-line notice in the assistant screen: "الكلام هنا بيتبعت لـGoogle Gemini، ما تكتبش أسرار" (UI file, not in Stream D).
- In AI Studio, keep logging disabled for both projects.
