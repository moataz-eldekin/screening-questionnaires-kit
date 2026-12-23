# Screening questionnaires app

Next.js app. Start with the [main README](../README.md).

```bash
cp .env.example .env.local   # Sully keys, or leave empty for demo mode
npm install
npm run dev
```

Log in as `dr.rivera@example.com` / `change-me`. The admin is `admin@example.com` / `change-me`. Change both.

## Test

```bash
npm test
```

Offline, no keys, no cost. `tests/review.ts` holds the defects an independent review found.

```bash
npm run dev -- -p 3260
python3 scripts/eval.py sessions --runs 2      # about $0.12 with the judge
python3 scripts/eval.py held-out hard          # about $0.06
npx tsx scripts/text-check.ts tests/blind-2.json          # word list only, free
npx tsx scripts/text-check.ts tests/blind-2.json --live   # with M1, about $0.30
```

The live eval needs your keys. It ends with an error if any flag was missed. To save M1's replies for demo mode, start the app with `RECORD_DEMO=1`. Any change to a prompt, a fact or a sample needs new recordings.

## Change things

- **Crisis words and phone numbers:** `config/crisis.json`.
- **A questionnaire:** `config/instruments.json`. Copy the published words exactly, keep the source link, and check the permission. A new one also needs its key in `lib/types.ts` and its place in `lib/flow.ts`.
- **The word list:** `lib/safety.ts`. `ALWAYS` and `REST` raise a flag. `EVERYDAY` cuts out harmless phrases first. Add every new phrase to `tests/typed-raise.json` or `tests/typed-quiet.json`. If a phrase could go either way, let it raise.

Restart the dev server after a change in `lib/` or `config/`.

## Where things are

| Path | What it is |
|---|---|
| `lib/patient.ts` | Everything a patient can do, and what their screen may show |
| `lib/flow.ts`, `lib/score.ts` | Next question, totals, bands, ranges |
| `lib/safety.ts` | The word list |
| `lib/reader.ts` | M1's two requests for typed text, and the checks on its replies |
| `lib/flags.ts` | Every flag, worked out from the logs |
| `lib/typed.ts` | What a typed text means for the flags, and who reviewed it |
| `lib/facts.ts`, `lib/note.ts` | The facts, M1's sentences, the checks, what blocks signing |
| `lib/denial.ts` | Finds "denies", "no thoughts of" and the like in an edited note |
| `lib/trend.ts`, `lib/exports.ts` | Earlier totals, FHIR, CSV, copied text |
| `lib/ask.ts` | One request to M1, or the recorded reply in demo mode |
| `lib/samples.ts` | Plays a sample session |
| `app/p/[token]` | The patient screen |

Records are JSON files under `data/` (gitignored). Use a real database before real patient data.
