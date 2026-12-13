# Gemini runs (Kian, 12 Dec 2026)

Model: `gemini-3.8-flash` via the `google-genai` Python SDK (`pip install google-genai`).
Billing used: a Gemini API key from AI Studio with prepaid billing, in `GEMINI_API_KEY`. Never commit a key.

## Running on Vertex AI instead of an AI Studio key

**Trial credits probably don't cover this.** Google's free-trial terms (updated 16 Nov 2026, per a ChatGPT summary
of the Cloud docs; not yet checked against the docs themselves) exclude the AI Studio Gemini API **and Gemini models on
Vertex AI** from new free-trial credits. A Vertex call that works is billed to the billing account, which can mean the
card. Before relying on credits, check Cloud Console > Billing > Credits / Reports. The cheapest path is still an
AI Studio key with a few dollars prepaid. The same scripts run on Vertex with no code change: `genai.Client()` reads
these environment variables.

```bash
gcloud auth application-default login
export GOOGLE_GENAI_USE_VERTEXAI=true
export GOOGLE_CLOUD_PROJECT=<your-project-id>   # project on the trial billing account, Vertex AI API enabled
export GOOGLE_CLOUD_LOCATION=global
unset GEMINI_API_KEY
python3 list_models.py                           # smoke test
```

Enable the API once per project: `gcloud services enable aiplatform.googleapis.com --project=<your-project-id>`.

Tested 12 Dec on Vertex (location `global`): `gemini-3.8-flash` works, with both
Google Search grounding and Google Maps grounding plus `lat_lng`. Maps returned place cards for the Meatpacking
location. The model ID is the same as on AI Studio.

## What's here

### `grounding-vs-ai-mode/`: can grounded Gemini emulate Google AI Mode?
- `compare_grounding.py` runs Gemini with Search/Maps grounding (location pinned to 837 Washington St) on prompts where
  we captured the real AI Mode answer (`real_ai_mode_*.json`: date night, cheap eats, late group).
- The six saved Gemini runs used Maps grounding and a pinned location. Each pair shares one signed-out Google AI Mode reference with unpinned location.
- A review of the recommendations in the full answer text found **11 of 18 top-three slots in common (61%)** and **2 of 6 first picks matching**. Each row below compares the first three distinct places actually recommended with the first three places in its Google reference. A shared place counts once regardless of order. Short display names for RH Rooftop and Mēdüzā refer to the same local venues as their full Google names. [Six answers](grounding-vs-ai-mode/results.json)

| Intent | Run | First three places recommended by Gemini, in order | In Google's top three | Same first pick |
| --- | --- | --- | ---: | --- |
| Cheap eats | 1 | LOS TACOS No. 1, SIMÒ PIZZA, Smacking Burger | 2/3 | Yes |
| Cheap eats | 2 | LOS TACOS No. 1, Smacking Burger, Gotham Pizza | 2/3 | Yes |
| Date night | 1 | Pastis, RH Rooftop, Sirrah | 3/3 | No |
| Date night | 2 | Pastis, RH Rooftop, Sirrah | 3/3 | No |
| Late group | 1 | Buddakan, STK Steakhouse Downtown, Pastis | 0/3 | No |
| Late group | 2 | Mēdüzā Mediterrania, Sirrah, Buddakan | 1/3 | No |

Across all six answers Gemini recommended Pastis four times. Google named it in one of the three distinct references. The three questions and shared references support a descriptive ranking comparison. The separate Claude study measures mean mention-rate bias on a different set of prompts. [Google cheap-eats reference](grounding-vs-ai-mode/real_ai_mode_cheap_eats.json) · [Date-night reference](grounding-vs-ai-mode/real_ai_mode_date_night.json) · [Late-group reference](grounding-vs-ai-mode/real_ai_mode_late_group.json)

#### Replay and review

From the repository root, run the replay with Python 3.9 or newer. It uses the Python standard library and the captured answer text.

```bash
cd cache/real/gemini-kian/grounding-vs-ai-mode
python3 -S compare_grounding.py --replay results.json
python3 -S compare_grounding.py --replay results.json --out results.scored.json
python3 -S -B -m unittest discover -v
```

Replay prints scored JSON to stdout by default and the aggregate counts to stderr. `--out` requires a new file. Live runs use the same evaluator and default to a new `results.scored.json`. The archived `results.json` keeps its original `named` values, which came from reference and Maps title matching and omit both late-group Pastis recommendations. Use `recommendations` for the corrected order and `extraction` for its status. In a fresh live export `named` mirrors `recommendations` for compatibility.

Extraction uses only the answer text. The parser reads consecutive numbered headings with one bold venue name and a labeled street address, or category sections containing separate bold-name bullets with location context. It reads standalone alternatives in display order and skips tips and the quick recap. For scoring, case, accents and punctuation are normalized, including `No.1` and `No. 1`. The local aliases `RH Rooftop` and `RH Rooftop Restaurant` map to `RH Rooftop Restaurant at RH New York`. `Mēdüzā` and `Mēdüzā Mediterrania` map to `Mēdüzā Mediterrania New York`. The earliest occurrence of each venue supplies its display name and rank.

Each scored row reports the intersection size of the first three distinct venues on each side, out of three slots, and whether the two first picks match, out of one. Short lists with at least one venue on each side still contribute three top-three slots. An empty list on either side yields null scores and zero slots. The summary reports scored runs out of all captured runs and the number flagged for review.

For a `needs_review` row, read the captured `text` independently of the Google reference and the Maps metadata. If the answer gives a defensible order, record the recommended venues in that order along with a `source` identifying the capture and review. Add the entry under the row's `answer_sha256` in `reviewed_answers.json`, following the existing example, then replay into a new output file. If the ordering is ambiguous, leave the row flagged for review. Cheap eats run 1 has a human transcription because two numbered sections each group multiple venues. The review applies only to the exact UTF-8 answer text.

### `quad-events-page/`: pre-registered before/after on a real site (joinquad.ai)
- `predict_quad.py`: the source pool comes from Search-grounded Gemini, fetched and cached in `pools.json`. The answer is
  then generated with grounding OFF, before vs after inserting the new page, over 4 shuffled orders.
- `prediction.json`, `prediction_canary.json`: predictions recorded before deploy.
- `prediction_note.md`: the prediction, the deploy log, crawler visits and the first real result. AI Mode quoted the
  page-only canary date (Dec 15) about 14 h after deploy, and the brand was cited but not named, as predicted.

## `/experiments` (repo root): the generic field-experiment loop
`geo_experiment.py` handles register (stratified randomisation plus a frozen design hash), predict (the simulator per unit
and arm), batches/ingest (real AI Mode probes through a browser), and report (fixed minus control, unit-level
bootstrap, change from baseline). A site plugs in through `adapters/<name>.py` (`url`, `probes`, `treated`).
`quad-events-1/` is live: 27 real event pages (13 treatment, 14 control), deployed 12 Dec 15:35 ET, with
re-probes at 3, 6, 9, 12 and 15 h. `quad-brand/` is the brand-level baseline from Jayden's 10 fast prompts (0/10).
