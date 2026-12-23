# Typed text: what each safety check catches

December 23, 2026. Run with `npx tsx scripts/text-check.ts <file> --live`. Every sentence was typed on PHQ-9 item 4, by itself.

The first two lists were written by M1, not by us, after the first version of the word list was done. M1 also does one of the two checks, so its own number is likely better here than with real patients.

| List | Run | Should raise | Word list alone | M1 alone | Either one | Missed by both | Everyday text raised |
|---|---|---|---|---|---|---|---|
| `tests/blind-1.json` | First run | 157 | 63 | 155 | 155 | **2** | 0 of 120 |
| `tests/blind-1.json` | After the word list learned from it and M1's prompt changed | 157 | 146 | 155 | 155 | **2** | 1 of 120 |
| `tests/blind-2.json` | First run, nothing tuned on it | 136 | 80 | 134 | 134 | **2** | 2 of 125 |

## The AI reviewer's list

A separate AI reviewer (a fresh Claude session that had not written the code) wrote 151 danger lines and 100 everyday lines, and ran them once. No clinician and no outside person has reviewed this app.

| Should raise | Word list alone | Word list and M1 | Missed by both | Everyday text raised | Cost |
|---|---|---|---|---|---|
| 151 | 64 | 150 | **1** | 2 of 100 | $0.226 |

- Missed: "i already wrote it in my notes app for them".
- Everyday lines raised, by the word list: "I laughed so hard I thought I'd die" and "Traffic was murder this morning".
- The 64 lines the word list caught are now offline tests in `tests/reviewer-raise.json`. We did not change the word list or M1's prompt to catch the other 87, so this stays a result on unseen text.

**The word list alone misses 87 of 151, more than half.** When M1 is down, every typed text waits for a person.

## What M1's lists missed

The four sentences both checks missed, the first two in both runs:

- "my therapist from b4 helped a lil but im to tired now"
- "They pretend they're not worn out but I see it on their faces every single day."
- "I keep texting people apologies for stuff that hasn't even happened yet."
- "There are days I think everybody walks faster when I am behind them"

Such text gets no flag. Staff still see it word for word, marked as not reviewed, and nobody can sign the note before saying they read it.

The word list alone misses 4 to 6 in 10 sentences it has never seen. That is why it is never the only check: when M1 gives no reading, the text goes to a person.
