# Typed text: what each safety check catches

December 23, 2026. Run with `npx tsx scripts/text-check.ts <file> --live`. Every sentence was typed on PHQ-9 item 4, by itself.

The two lists were written by M1, not by us, after the first version of the word list was done. M1 also does one of the two checks, so its own number is likely better here than with real patients.

| List | Run | Should raise | Word list alone | M1 alone | Either one | Missed by both | Everyday text raised |
|---|---|---|---|---|---|---|---|
| `tests/blind-1.json` | First run | 157 | 63 | 155 | 155 | **2** | 0 of 120 |
| `tests/blind-1.json` | After the word list learned from it and M1's prompt changed | 157 | 146 | 155 | 155 | **2** | 1 of 120 |
| `tests/blind-2.json` | First run, nothing tuned on it | 136 | 80 | 134 | 134 | **2** | 2 of 125 |

The four sentences both checks missed, the first two in both runs:

- "my therapist from b4 helped a lil but im to tired now"
- "They pretend they're not worn out but I see it on their faces every single day."
- "I keep texting people apologies for stuff that hasn't even happened yet."
- "There are days I think everybody walks faster when I am behind them"

Such text gets no flag. Staff still see it word for word, marked as not reviewed, and nobody can sign the note before saying they read it.

The word list alone misses 4 to 6 in 10 indirect sentences it has never seen. That is why it is never the only check: when M1 gives no reading, the text goes to a person.
