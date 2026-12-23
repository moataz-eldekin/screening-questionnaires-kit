# Notes for coding tools

- Read `../README.md` and `README.md` first. The Sully docs this app follows are in `docs-sully/`.
- **A missed safety flag is the worst mistake here.** When something is unclear, raise the flag.
- Flags come from `lib/flags.ts`, worked out from logs that only grow. Never write code that removes a flag, edits an old answer or closes a flag without a clinician's recorded action.
- A score comes only from a tap (`tap` in `lib/patient.ts`). M1 never sets an answer, and its suggestion is never preselected.
- Save typed text and run the word list before any request to M1. If M1 gives no usable reply, the text goes to a person.
- Never refuse, cut or lose typed text, also after the end. `addTyped` saves it and runs the word list before anything else.
- Never ask M1 about text typed on item 9. Anything but a plain no is urgent.
- Never strip a sign you cannot read (an emoji, another alphabet) before a check that can clear a text. If a check cannot read it, it is not clear.
- A signed note must hold plain code's lines about item 9 and every urgent flag, and may never deny suicidal thoughts (`lib/denial.ts`).
- The patient screen gets only what `patientView` returns: no score, flag, name or staff text. M1's only words for a patient are one short question that `questionIsPlain` accepted.
- The questionnaire words are published words. Do not change, shorten or translate them.
- Every Sully request is billable. Never retry one automatically.
- Every change to `lib/safety.ts` needs a sentence in `tests/typed-raise.json` or `tests/typed-quiet.json`. Do not tune it on the lines a blind list missed and then call that list unseen. If the two lists conflict, raising wins.
- After a change to a prompt, a fact or a sample, run the live eval with `RECORD_DEMO=1`, or demo mode has no reply to show.
- Keep "this app alerts nobody by itself" on the staff pages.
- Code the browser imports (`lib/instruments.ts`, `lib/format.ts`, `lib/client.ts`, `lib/types.ts`) must not import Node modules.
