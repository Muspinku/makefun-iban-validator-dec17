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

- **Weighted checksum instead of a running remainder.** Each chunk of
  the rearranged number contributes `value * 10^-offset mod 97`,
  where `offset` is its position in the expanded digit stream. The
  contributions are independent, so there is no dependent
  multiply-accumulate chain and no mod reduction inside the loop;
  the sum stays under ~10^6 and one multiply at the end of the line
  recovers the rearranged number mod 97.
- **Pair table.** Characters are consumed two at a time (four when
  two pairs line up) through a 65536-entry table holding each pair's
  expanded value and width.
- **Native skips.** A line that is already certainly invalid (fewer
  than two leading ASCII letters, a letter in the check digits, an
  illegal character, or a 35th character) is skipped to its LF with
  `Buffer.indexOf`.
- **One read, one write.** Answers are raw bytes in a preallocated
  buffer; the whole output goes out in a single `writeFileSync`.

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
