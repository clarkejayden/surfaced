# Real Google AI Mode batch: Pastis (Meatpacking District)

Collected 2026-12-12 through String's API (`engine: google_ai_mode`), searched
from the Meatpacking District (lat 40.7406, lng -74.008, radius 1000 m).
50 prompts × 3 runs = 150 answers: 150 ok, 0 errors, 0 empty.

| File | What it is |
| --- | --- |
| `prompts.json` | All 50 prompts with id, text, intent and `split` (30 tuning, 20 holdout). |
| `real.json` | 150 `AnswerRecord`s: prompt, engine, run (0–2), businesses named in order, cited URLs, raw text, status. |
| `businesses.json` | 150 businesses (Pastis first) with ids, aliases and domains. |
| `raw.json` | One row per answer: target, area, location, coordinates, prompt_id, query, run, status, fetched_at, full answer text, citations (url, title, snippet) and place cards kept separately (name, address, url). |

Notes
- Answers come from the cache (`cache/real`), so re-running costs nothing.
- AI Mode sometimes shows a place only as a card. Those cards count as mentions,
  added after the ones named in the text.
- A few names in `businesses.json` are combined entries
  (e.g. "Pastis & Serafina Meatpacking"); treat them as noise.
