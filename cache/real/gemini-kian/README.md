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
- `results.json`: 6 runs. Same kind of sources as AI Mode (Business Profile listings). Top-3 overlap was about 40%, and
  the first pick matched in 1 of 6. Accepted tool setup: maps+location (search+maps+location returns 400).
- `overlap()` is still a stub.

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
