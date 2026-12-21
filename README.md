# 1M IBANs, One Byte Pass: mod-97 Without BigInt

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/Muspinku/makefun-iban-validator-dec17/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/Muspinku/makefun-iban-validator-dec17/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

Entry for the make.fun bounty **Fastest Bulk IBAN Checksum Validator in
Node**: validate ~100,000 candidate IBANs per test (ISO 13616 mod-97),
least CPU time wins.

## How it works

`main.ts` (plain JavaScript, run as `node main.ts`) reads the single
file in `/input` and writes one `CC VALID` / `CC INVALID` /
`XX INVALID` line per input line to `/output`, in one pass over the
raw bytes — no strings, no regex, no BigInt.

- **Transition table.** A 97x256 table `TRANS[rem][byte]` classifies
  each byte and updates the mod-97 remainder in a single lookup:
  values below 97 are the new remainder, 253 is LF, 254 is a space,
  255 is an illegal character. No division or modulo runs inside the
  per-character loop.
- **Fast head, tight body.** The compact `CCdd` opening is recognised
  directly, then the body loops under the 34-character clean-length
  bound with no per-character position check. A space in the body
  hands over to the general path with the remainder carried across.
- **Doom skips.** A line that is already certainly invalid (fewer
  than two leading ASCII letters, an illegal character, or a 35th
  clean character) is skipped straight to its LF.
- **Head rotation, one modulo.** The body accumulates as the
  remainder and the first four characters fold into one head value:
  valid iff `(rem * 10^6 + headVal) % 97 === 1`.
- **One read, one write.** Answers are raw bytes in a preallocated
  buffer, suffixes copied with native `Buffer.set`; the whole output
  goes out in a single `writeFileSync` per file.

Rules honored exactly: spaces stripped anywhere, lower case folded,
length 15–34, pattern `^[A-Z]{2}\d{2}[A-Z0-9]+$`, no country list
(`XX` can be VALID, check digits `00`/`01`/`99` can pass), empty and
spaces-only lines answer `XX INVALID`, letters outside A-Z are
illegal characters.

## Local checks

- All 3 public examples from the kit (brief, edges, 95,189-line
  practice) byte-identical to the reference outputs, twice
  (deterministic).
- 128,000 generated lines across every hidden-test kind named in the
  rules (valid, layouts, letters, long, odd characters, single
  errors, lengths, odd check digits, fewer-than-2-leading-letters,
  mixed) matched an independent Python big-int reference.
- v2 core: 800,000 mixed lines plus 10 categories x 100,000 lines
  byte-identical to a simple baseline, 20,000 lines matched a BigInt
  reference with 0 mismatches, and 200,000 fresh fuzz lines matched
  the previous version byte for byte. Local median 91.96 ms vs
  231.72 ms baseline on the 800k mixed set (2.52x).
