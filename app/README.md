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

Offline, no keys, no cost. `tests/review.ts` holds the defects the AI review found in the scoring, flags and note. The others are in the two browser test files below. `tests/claims.ts` lists every fixed sentence that says something happened, with its stored record.

The patient screen in a real browser, with slow, late and failed replies. No keys, no cost, about 5 minutes:

```bash
pip install playwright && playwright install chromium
SULLY_API_KEY= SULLY_ACCOUNT_ID= npm run dev -- -p 3262   # demo mode, in another terminal
npm run test:browser                                      # each test 3 times
npm run test:together                                     # two requests at the same moment, each pair 20 times
```

The live eval:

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
| `lib/typed.ts` | One entry for each text box, what a typed text means for the flags, and who reviewed it |
| `lib/facts.ts`, `lib/note.ts` | The facts, M1's sentences, the checks, what blocks signing |
| `lib/denial.ts` | Finds a clinician's own line about suicide, self-harm, safety or item 9 in the note |
| `lib/trend.ts`, `lib/exports.ts` | Earlier totals, FHIR, CSV, copied text |
| `lib/ask.ts` | One request to M1, or the recorded reply in demo mode |
| `lib/samples.ts` | Plays a sample session |
| `app/p/[token]`, `components/patient/PatientScreen.tsx` | The patient screen |
| `lib/outbox.ts` | Every typed word leaves the browser through here, in order, and every answer to item 9 in a line of its own. Tries again, and keeps what is not saved for a reload |

Records are JSON files under `data/` (gitignored). Use a real database before real patient data.
