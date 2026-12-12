# Surfaced

AI visibility and accuracy sandbox for local businesses. Shows what Google AI Mode
and ChatGPT say about a business, why competitors get recommended instead, which
facts the AI gets wrong, and tests fixes in a simulator instead of waiting weeks
for reindexing.

Hackathon build. Venue: Bilt NYC, 837 Washington Street (Meatpacking District).

## Layout

- `prompts/` — the frozen prompt grid, accuracy questions and the rules for both.
  See `prompts/RULES.md`.

## Secrets

Never commit API keys or the Bilt track guide PDF (it contains a client secret).
Keys go in environment variables only (`STRING_API_KEY`, `OPENAI_API_KEY`).
