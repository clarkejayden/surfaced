# web/

Owner dashboard (Kian, workstream 3). Vite + plain TypeScript, no framework.
Design rules come from the "Surfaced UI references" board: one thing first, plain
words, a clear next step, calm, numbers set with care, warm not corporate. Warm cream
background, one coral accent (`#e0533a`), Fraunces for headlines, Inter for text.

## Screens

1. **Start**: one question ("Which restaurant or bar should we check?"), or a sample report.
2. **Live check**: plain-language steps stream in from the run's WebSocket (polling locally),
   with running tallies (questions asked, named you, named others).
3. **Results**, in reading order: greeting sentence, the score (big number, a word for it,
   one sentence, the parts behind it), before and after (when 2a/2b fill `simulation`),
   where you rank, why others get recommended (evidence cards), what AI says (real answers
   with sources), your facts (confirm screen plus what AI gets wrong), next steps (fixes
   with copyable text), and try a change.

## Data

Reads `DashboardData` (`src/pipeline/dashboard.ts`). `source: "sample"` shows a banner:
the sample is a made-up restaurant, never presented as real. Sections `facts`,
`accuracy`, `fixes` and `simulation` are optional and hide when absent; 2a and 2b fill
them in once connected.

## Run it

```bash
npm run dev          # builds web/ and serves it with the API on http://localhost:8888
npm run dev:web      # Vite with hot reload on :5173, proxying /api to :8888
```

`/?sample` opens the sample dashboard directly.
