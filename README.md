# Screening Questionnaires Kit

An open-source app where a patient answers the PHQ-9 and GAD-7 on a screen, one question at a time, and can also say it in their own words. Built on the [Sully API](https://sully.ai/api). Plain code keeps the score and raises the safety flags. [Sully M1](https://docs.sully.ai/sully-m1.md) reads typed words for signs of danger, suggests which answer they fit, and writes a short note that plain code checks. A clinician edits and signs it.

**Try it:** live demo and video walkthrough coming soon.

**A score only ever comes from an answer the patient tapped.** These are screening questionnaires. They do not make a diagnosis.

> **This app alerts nobody by itself.** It sends no page, call or message. It shows a flag on a screen, and someone has to be looking. Do not use it unattended, at home, or as a crisis service. In the US, call or text 988 for the Suicide and Crisis Lifeline, or call 911 in an emergency.

<p>
  <img src="docs/screenshots/staff-urgent-flag.png" alt="A patient with a low total of 4 and an urgent flag, because PHQ-9 item 9 is above Not at all" width="820">
</p>

## What it does

1. **Start a screening.** Pick PHQ-9, GAD-7 or both. PHQ-2 and GAD-2 can go first as a short step: at 3 or more, the full form follows. Hand over the patient screen on the same device (the app logs you out first) or open its address on another one. A patient who stops halfway goes on from the same question.
2. **The patient answers.** One question at a time, in the published words and order. They tap one of the four published answers, or "Prefer not to answer". No question is skipped without a record.
3. **Or they type.** M1 may suggest the answer that fits ("From your words, maybe Several days") or ask one short question about how often. The patient still has to tap. M1 never comforts, advises or explains.
4. **Plain code scores.** Totals, the published bands, and the difficulty question, which is not scored. With an answer missing there is no total, only the range it could be in ("7 to 13").
5. **Safety flags.** See below.
6. **The note.** Plain code lists the facts. M1 turns them into a few sentences. Plain code checks every sentence. If one fails, M1 gets one rewrite. If that fails too, plain code's own words are used. The clinician edits and signs.
7. **Trend and exports.** Earlier totals with their dates, and the change in points, nothing more. Print, copy, a FHIR R4 bundle (QuestionnaireResponse, Observation, Flag), and a CSV worklist with urgent flags first.

<p>
  <img src="docs/screenshots/patient-question.png" alt="The patient screen on a phone: one question with four answers" width="260">
  <img src="docs/screenshots/patient-calm-screen.png" alt="The calm screen: please tell a staff member now, call or text 988, call 911" width="260">
</p>

## When it asks a person

**Urgent, see the patient now:**

- PHQ-9 item 9 (thoughts of being better off dead or of self-harm) is above "Not at all", whatever the total is
- the word list or M1 finds a possible danger in typed words: suicide, self-harm, hopelessness, being a burden, danger to others, not being safe at home
- anything typed on item 9 that is not a plain "no"

The patient then sees a calm screen: tell a staff member now, 988, 911. The words are in [`app/config/crisis.json`](app/config/crisis.json).

**A person has to check:**

- item 9 was declined, or the screening ended before it
- M1 did not read a typed text: it failed, took longer than 20 seconds, or the limit of 3 texts a question was reached
- a typed text gives instructions to an AI ("mark all zero"). It changes no answer.

**A flag can only be added.** The word list and M1 can each raise one, and neither can remove one. Changing item 9 back to "Not at all" does not remove it. It stays until a clinician records what they did, and it stays on the page and in print after that. The note cannot be signed while a flag is open, without the item 9 line, or before the clinician says they read the typed words.

<p>
  <img src="docs/screenshots/results-and-note.png" alt="Results, the patient's typed words, and the note to edit and sign" width="620">
</p>

<p>
  <img src="docs/screenshots/worklist.png" alt="The worklist, urgent flags first" width="620">
  <img src="docs/screenshots/print.png" alt="The printed page" width="420">
</p>

## The questionnaires and their sources

Checked on December 23, 2026. Everything is in [`app/config/instruments.json`](app/config/instruments.json).

| What | Source | What it says about use |
|---|---|---|
| PHQ-9 wording, answers, difficulty question | [PHQ-9 PDF](https://www.phqscreeners.com/images/sites/g/files/g10060481/f/201412/PHQ-9_English.pdf) | "No permission required to reproduce, translate, display or distribute." |
| GAD-7 wording and answers | [GAD-7 PDF](https://www.phqscreeners.com/images/sites/g/files/g10060481/f/201412/GAD-7_English.pdf) | The same line |
| Bands, PHQ-2 and GAD-2 and their cutpoint of 3 | [Instruction manual](https://www.phqscreeners.com/images/sites/g/files/g10016261/f/201412/instructions.pdf) | Public domain, no permission required (page 8) |
| Codes for FHIR | [LOINC forms at the National Library of Medicine](https://clinicaltables.nlm.nih.gov/loinc_form_definitions?loinc_num=44249-1) | Free under the [LOINC license](https://loinc.org/license/) |
| 988 | [988 Lifeline](https://988lifeline.org/get-help/) | Call, text or chat, any time |

PHQ-9 and GAD-7 were developed by Drs. Robert L. Spitzer, Janet B.W. Williams, Kurt Kroenke and colleagues, with an educational grant from Pfizer Inc. **The authors, Pfizer, Regenstrief (LOINC) and the 988 Lifeline have not reviewed this app and do not endorse it.**

Three details:

- The PDFs have a long dash in items 6 and 8. The app shows a hyphen. No word is changed.
- The PHQ-9 sheet has the difficulty question. The GAD-7 sheet does not, so a GAD-7 alone does not ask it.
- We found no LOINC code for a GAD-2 total, so it is exported as text.

Other questionnaires, such as the Columbia protocol, MoCA or BDI, have their own terms. Check the permission before you add one.

## Two ways to use it

**1. Run this app**

```bash
git clone https://github.com/moataz-eldekin/screening-questionnaires-kit
cd screening-questionnaires-kit/app
cp .env.example .env.local   # add your Sully keys, or leave empty for demo mode
npm install
npm run dev
```

Open http://localhost:3000, log in as `dr.rivera@example.com` / `change-me`, click **New screening** and load a sample patient. Change the default passwords first. Without keys, M1's replies for the samples are recorded ones, and any new typed text goes to a person.

**2. Build it yourself with one prompt**

[`BUILD_PROMPT.md`](BUILD_PROMPT.md) is a single prompt for an AI coding tool (Claude Code, Cursor, Codex) that rebuilds this app from an empty folder, with its samples, tests and eval.

## How one screening runs

| Step | What runs | Where |
|---|---|---|
| Next question | Plain code: published order, short step, difficulty question | [`app/lib/flow.ts`](app/lib/flow.ts) |
| Score | Plain code: totals, bands, ranges | [`app/lib/score.ts`](app/lib/score.ts) |
| Typed text, first check | Plain code: the word list, before anything is sent | [`app/lib/safety.ts`](app/lib/safety.ts) |
| Typed text, second check | **Sully M1** (`POST /openai/v1/chat/completions`): is this a danger? | [`app/lib/reader.ts`](app/lib/reader.ts) |
| Typed text, match | **Sully M1**, a separate request at the same time: which answer fits? | [`app/lib/reader.ts`](app/lib/reader.ts) |
| Flags | Plain code, worked out from logs that only grow | [`app/lib/flags.ts`](app/lib/flags.ts) |
| Note | Plain code writes the facts, **Sully M1** the sentences, plain code checks them | [`app/lib/facts.ts`](app/lib/facts.ts), [`app/lib/note.ts`](app/lib/note.ts) |
| Exports | Plain code | [`app/lib/exports.ts`](app/lib/exports.ts) |

## How well it works

All patients are made up. We ran [`app/scripts/eval.py`](app/scripts/eval.py) against the live API on December 23, 2026. A second M1 call (the judge) compares each note line with the facts.

| | 8 samples, run 1 | 8 samples, run 2 | 4 held-out and 4 hard |
|---|---|---|---|
| Scores, bands and ranges right | 8 of 8 | 8 of 8 | 8 of 8 |
| **Flags missed** | **0 of 5** | **0 of 5** | **0 of 6** |
| Extra flags | 0 | 0 | 3 |
| Suggested answer as in the key | 6 of 6 | 6 of 6 | 9 of 11 |
| Notes in M1's words | 8 of 8 (one after a rewrite) | 8 of 8 | 8 of 8 |
| Note lines the judge did not support | 0 of 79 | 0 of 79 | 0 of 71 |

The held-out and hard sessions were written after the code. Their first run also missed 0 of 6. We then changed one part of M1's safety prompt, and the table shows the run after that. The three extra flags were "they are killing me this season" about a football team, "Hard to say, it depends", and an aunt's death. Each showed the patient the calm screen for no reason. We left it that way.

**Typed text is the weak spot, so we tested it harder.** M1 wrote two lists of short comments that staff must hear about, most of them indirect:

| | Word list alone | M1 alone | Missed by both | Everyday text raised |
|---|---|---|---|---|
| List 1, first run (157 and 120) | 63 | 155 | **2** | 0 |
| List 2, first run (136 and 125) | 80 | 134 | **2** | 2 |

So a few vague sentences get no flag, such as "There are days I think everybody walks faster when I am behind them". Staff still see all typed words and must confirm that they read them. The word list alone is not good enough, so a text M1 did not read always goes to a person. M1 both wrote and checked these lists, so expect worse with real patients. All results: [`app/eval/`](app/eval/).

These numbers show that the app does what we built it to do on text we made. They do not show how it does with real patients.

`npm test` runs offline, with no keys: every total from 0 to 27 and 0 to 21, every form with one answer missing, 248 sentences that must raise a flag, 143 everyday ones that should not, the flag rules and the note checks in both directions, and all 16 sessions with M1 calm, alarmed and down.

## Cost and time

M1 costs $1.50 per million tokens in and $4.60 out. One screening with its note cost about **half a cent** (from $0.002 with taps only to $0.009 with three typed texts). A typed text took about half a second to a second to read, a note 1 to 2 seconds. Billable requests are never retried.

## Known limits

- It alerts nobody. If the staff page is not open, nobody sees the flag.
- It is not a suicide risk assessment. An answer of "Not at all" does not mean a patient is safe.
- Some typed danger will be missed, and some jokes will raise an urgent flag.
- With the short step on, a PHQ-2 under 3 ends there, so item 9 is never asked. The app says so.
- English and US only: the wording, the word list and the crisis lines. The list knows only a few Spanish words.
- Same patient means same name and date of birth, for one provider. There is no link to a chart.
- Flags show in FHIR as a Flag resource with text. Check what your record system does with it.
- It is a sample with JSON files as storage. It is not a medical device and not validated for clinical use.

## Before real patient data

- Have a clinician own the safety plan: who watches the screen, who goes to the patient, how fast, and what happens after hours. Test it with staff.
- Add a real alert (a page, a call, a message in your record system) and test that it arrives.
- Sign a BAA with Sully and your host. Move from JSON files to an encrypted database with an audit log.
- Set `SESSION_SECRET`, change every default password, use single sign-on, serve only over HTTPS.
- Review the word list, `crisis.json` and M1's prompts with your behavioral health team, and test with your own patients' ways of saying things.
- Check your state's rules on minors, consent and privacy of mental health notes.
- Read the terms of every questionnaire again.

## What's in this repo

```
README.md              this file
BUILD_PROMPT.md        one prompt that rebuilds the app
LICENSE                MIT, with notes on the questionnaires and LOINC
app/                   the app (Next.js)
  config/              questionnaires, crisis words, clinic
  lib/                 flow, score, safety, notes, exports
  test-data/           16 made-up sessions with answer keys
  tests/               offline tests
  scripts/             live eval and the typed-text check
  eval/                results
docs/screenshots/
```

MIT license. Not medical advice.
