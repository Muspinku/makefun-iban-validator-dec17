// Fastest Bulk IBAN Checksum Validator in Node
//
// One pass over the raw input bytes, no strings, no regex, no BigInt.
//
// The checksum trick: instead of building the rearranged number and
// reducing it mod 97 again and again, each character (or pair of
// characters) contributes value * 10^-(offset) mod 97, where offset is
// its position in the expanded digit stream counted from the left.
// The contributions are independent, so there is no dependent
// multiply-accumulate chain and no reduction inside the loop: the sum
// stays under ~10^6. At the end of a line, multiplying the sum by
// 10^(total expanded digits) mod 97 gives the rearranged number
// mod 97, with the first four characters appended as the last chunk.
//
// Characters are consumed two at a time through a 65536-entry pair
// table (value and expanded width of the pair), and four at a time
// when two pairs line up. A line that is already certainly invalid
// (fewer than two leading ASCII letters, a letter in the check
// digits, an illegal character, or a 35th character) is skipped to
// its LF with the native Buffer.indexOf instead of a byte loop.
// Answers are written as raw bytes into one preallocated buffer and
// the whole output goes out in a single write.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const buf = readFileSync(inDir + '/' + name);
const n = buf.length;

// VAL[b]: 0-9 for a digit, 10-35 for a letter (either case), else -1.
const VAL = new Int8Array(256).fill(-1);
for (let d = 0; d < 10; d++) VAL[48 + d] = d;
for (let c = 0; c < 26; c++) {
  VAL[65 + c] = 10 + c;
  VAL[97 + c] = 10 + c;
}
// POW10[k] = 10^k mod 97, WINV[k] = 10^-k mod 97 (10^-1 mod 97 = 68).
// 72 entries suffice: a valid line has at most 30 body characters, all
// letters expanding to 60 digits, plus the 6-digit head appended at
// the end, so no index ever passes 66; building more only costs
// startup time on every one of the graded runs.
const POW10 = new Int32Array(72);
const WINV = new Int32Array(72);
{
  let p = 1;
  let q = 1;
  for (let k = 0; k < 72; k++) {
    POW10[k] = p;
    p = (p * 10) % 97;
    WINV[k] = q;
    q = (q * 68) % 97;
  }
}
// Pair table over two alphanumeric bytes: PVAL is the pair's expanded
// value (a digit is 1 expanded digit, a letter is 2), PWID its
// expanded width (2, 3 or 4); PWID 0 means "not an alphanumeric pair".
const PVAL = new Int16Array(65536);
const PWID = new Uint8Array(65536);
{
  const syms = [];
  for (let b = 0; b < 256; b++) if (VAL[b] >= 0) syms.push(b);
  for (const b0 of syms) {
    const v0 = VAL[b0];
    const w0 = v0 < 10 ? 1 : 2;
    for (const b1 of syms) {
      const v1 = VAL[b1];
      const w1 = v1 < 10 ? 1 : 2;
      const idx = (b0 << 8) | b1;
      PVAL[idx] = v0 * (w1 === 1 ? 10 : 100) + v1;
      PWID[idx] = w0 + w1;
    }
  }
}

let out = Buffer.allocUnsafe(n > 1024 ? n : 1024);
let o = 0;
let i = 0;

while (i < n) {
  if (o + 11 > out.length) {
    const bigger = Buffer.allocUnsafe(out.length * 2);
    out.copy(bigger, 0, 0, o);
    out = bigger;
  }
  let cc0 = 88; // 'X'
  let cc1 = 88;
  let v0 = 0;
  let v1 = 0;
  let d2 = 0;
  let d3 = 0;
  let stage = 0; // 0: XX INVALID done, 1: CC INVALID done, 2: scan body

  // Fast head: the common compact "CCdd" opening with no spaces.
  if (
    i + 3 < n &&
    (v0 = VAL[buf[i]]) >= 10 &&
    (v1 = VAL[buf[i + 1]]) >= 10 &&
    (d2 = VAL[buf[i + 2]]) >= 0 && d2 <= 9 &&
    (d3 = VAL[buf[i + 3]]) >= 0 && d3 <= 9
  ) {
    cc0 = buf[i] & 0xdf;
    cc1 = buf[i + 1] & 0xdf;
    i += 4;
    stage = 2;
  } else {
    // General head: spaces anywhere, every early-exit case.
    while (i < n && buf[i] === 32) i++;
    if (i >= n) break;
    const b = buf[i];
    if (b === 10) {
      i++; // empty or spaces-only line: XX INVALID
    } else if ((v0 = VAL[b]) < 10) {
      const j = buf.indexOf(10, i); // digit/punct/non-ASCII first
      i = j < 0 ? n : j + 1;
    } else {
      cc0 = b & 0xdf;
      i++;
      while (i < n && buf[i] === 32) i++;
      if (i >= n || buf[i] === 10) {
        if (i < n) i++;
        cc0 = 88; // one letter only: XX INVALID
      } else if ((v1 = VAL[buf[i]]) < 10) {
        const j = buf.indexOf(10, i); // second char not a letter
        i = j < 0 ? n : j + 1;
        cc0 = 88;
      } else {
        cc1 = buf[i] & 0xdf;
        i++;
        stage = 1; // CC known; INVALID unless the rest proves valid
        while (i < n && buf[i] === 32) i++;
        if (i < n && buf[i] !== 10 && (d2 = VAL[buf[i]]) >= 0 && d2 <= 9) {
          i++;
          while (i < n && buf[i] === 32) i++;
          if (i < n && buf[i] !== 10 && (d3 = VAL[buf[i]]) >= 0 && d3 <= 9) {
            i++;
            stage = 2;
          } else if (i < n && buf[i] !== 10) {
            const j = buf.indexOf(10, i); // letter/punct in check digits
            i = j < 0 ? n : j + 1;
          } else if (i < n) i++;
        } else if (i < n && buf[i] !== 10) {
          const j = buf.indexOf(10, i);
          i = j < 0 ? n : j + 1;
        } else if (i < n) i++;
      }
    }
  }

  let valid = false;
  if (stage === 2) {
    let count = 4; // normalized characters so far
    let acc = 0; // sum of chunk * 10^-offset (mod 97 weights)
    let off = 0; // expanded digits consumed from the body
    let illegal = false;
    while (i < n) {
      if (i + 1 < n) {
        const idx = (buf[i] << 8) | buf[i + 1];
        const w = PWID[idx];
        if (w !== 0) {
          // Two pairs at once when they line up.
          if (i + 3 < n) {
            const idx2 = (buf[i + 2] << 8) | buf[i + 3];
            const w2 = PWID[idx2];
            if (w2 !== 0) {
              count += 4;
              if (count > 34) { illegal = true; i += 4; break; }
              off += w;
              acc += PVAL[idx] * WINV[off];
              off += w2;
              acc += PVAL[idx2] * WINV[off];
              i += 4;
              continue;
            }
          }
          count += 2;
          if (count > 34) { illegal = true; i += 2; break; }
          off += w;
          acc += PVAL[idx] * WINV[off];
          i += 2;
          continue;
        }
      }
      const b = buf[i++];
      const v = VAL[b];
      if (v >= 0) {
        if (++count > 34) { illegal = true; break; }
        off += v < 10 ? 1 : 2;
        acc += v * WINV[off];
      } else if (b === 32) {
        continue; // spaces are stripped
      } else if (b === 10) {
        break; // end of line
      } else {
        illegal = true; // punctuation or a letter outside A-Z
        break;
      }
    }
    if (illegal) {
      const j = buf.indexOf(10, i);
      i = j < 0 ? n : j + 1;
    } else if (count >= 15) {
      // Append the first four characters (6 expanded digits) at the
      // end: (acc + head * 10^-(off+6)) * 10^(off+6) is congruent to
      // acc * 10^(off+6) + head (mod 97), the rearranged number.
      const head = ((v0 * 100 + v1) * 10 + d2) * 10 + d3;
      valid = (acc * POW10[off + 6] + head) % 97 === 1;
    }
  }

  out[o++] = cc0;
  out[o++] = cc1;
  out[o++] = 32;
  if (valid) {
    out[o++] = 86; out[o++] = 65; out[o++] = 76; out[o++] = 73;
    out[o++] = 68; out[o++] = 10;
  } else {
    out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
    out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
  }
}

const outName = name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out';
writeFileSync(outDir + '/' + outName, out.subarray(0, o));
