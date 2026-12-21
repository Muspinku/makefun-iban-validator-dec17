// Fastest Bulk IBAN Checksum Validator in Node — v2
//
// One pass over the raw input bytes, no strings, no regex, no BigInt.
//
// Core idea: a 97x256 transition table TRANS[rem][byte]. One lookup
// classifies the byte and updates the mod-97 remainder at once:
// values below 97 are the new remainder, 253 is '\n', 254 is a space
// and 255 is an illegal character. No division or modulo runs inside
// the per-character loop; the table is built at load by filling 255
// and writing only the alphanumeric entries.
//
// The common compact head (two letters + two check digits, no spaces)
// is recognised directly, then the body runs in a tight loop bounded
// by the 34-character clean-length limit, so no per-character position
// check is needed. A space in the body hands over to the general path
// with the remainder carried across; an illegal character, a 35th
// clean character, or a line that is certainly XX from its first one
// or two characters is skipped straight to the newline.
//
// Checksum rotation: the body (from the fifth character on) is
// accumulated as the remainder, and the first four characters are
// folded into one head value appended at the end with a single
// modulo: valid iff (rem * 10^6 + headVal) % 97 === 1, where 10^6
// matches the head expanding to six digits (letter, letter, digit,
// digit). Answers are raw bytes in one preallocated buffer, suffixes
// copied with the native Buffer.set, and the whole output leaves in
// a single write per file. A missing final newline is supplied by
// appending one sentinel byte so every loop can assume a terminator;
// an empty file produces empty output.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function buildTrans() {
  const T = new Uint8Array(97 * 256).fill(255);
  for (let r = 0; r < 97; r++) {
    const o = r << 8;
    T[o + 10] = 253; // '\n'
    T[o + 32] = 254; // space
    const r10 = (r * 10) % 97;
    const r100 = (r * 100) % 97;
    for (let d = 0; d < 10; d++) {
      let v = r10 + d;
      if (v >= 97) v -= 97;
      T[o + 48 + d] = v;
    }
    for (let l = 0; l < 26; l++) {
      let v = r100 + l + 10;
      if (v >= 194) v -= 194;
      else if (v >= 97) v -= 97;
      T[o + 65 + l] = v; // A-Z
      T[o + 97 + l] = v; // a-z
    }
  }
  return T;
}
const TRANS = buildTrans();
const SUF_VALID = new Uint8Array([32, 86, 65, 76, 73, 68, 10]); // " VALID\n"
const SUF_INVALID = new Uint8Array([32, 73, 78, 86, 65, 76, 73, 68, 10]); // " INVALID\n"

function processBuffer(bufIn) {
  let buf = bufIn;
  if (buf.length && buf[buf.length - 1] !== 10) {
    buf = Buffer.concat([buf, Buffer.from([10])]);
  }
  const n = buf.length;
  const T = TRANS;
  let out = Buffer.allocUnsafe(n + 16);
  let o = 0;
  let i = 0;
  while (i < n) {
    let cc0 = 88; // 'X'
    let cc1 = 88;
    let valid = 0;
    let end = -1;
    const b0 = buf[i];
    const b1 = buf[i + 1];
    const b2 = buf[i + 2];
    const b3 = buf[i + 3];
    const c0 = b0 | 32; // case fold: only A-Z/a-z land in 97..122
    const c1 = b1 | 32;
    if (c0 >= 97 && c0 <= 122 && c1 >= 97 && c1 <= 122 &&
        b2 >= 48 && b2 <= 57 && b3 >= 48 && b3 <= 57) {
      // Fast head: CC + check digits with no spaces. A '\n' or space
      // byte can never pass this class check, so the peek cannot
      // cross into the next line.
      cc0 = c0 - 32;
      cc1 = c1 - 32;
      const headVal = (((c0 - 87) * 100 + (c1 - 87)) * 10 + (b2 - 48)) * 10 + (b3 - 48);
      let rem = 0;
      let j = i + 4;
      let state = 0; // 0=body filled the limit, 1=space->general, 2=doomed, 3=ended at '\n'
      const limit = i + 34; // maximum clean length
      for (; j < limit; j++) {
        const t = T[(rem << 8) + buf[j]];
        if (t < 97) rem = t;
        else if (t === 253) { state = 3; end = j; break; }
        else if (t === 254) { state = 1; break; }
        else { state = 2; break; }
      }
      if (state === 0) {
        const b = buf[j];
        if (b === 10) { state = 3; end = j; }
        else if (b === 32) state = 1;
        else state = 2; // 35th clean character / illegal
      }
      if (state === 1) {
        // Space in the body: continue on the general path. The clean
        // position is j - i (no space seen before this point) and
        // the remainder carries over unchanged.
        let pos = j - i;
        let ok = 1;
        for (; j < n; j++) {
          const b = buf[j];
          if (b === 10) { end = j; break; }
          if (b === 32) continue;
          if (pos >= 34) { ok = 0; end = j; while (buf[end] !== 10) end++; break; }
          const t = T[(rem << 8) + b];
          if (t < 97) rem = t;
          else { ok = 0; end = j; while (buf[end] !== 10) end++; break; }
          pos++;
        }
        if (ok && pos >= 15) valid = ((rem * 1000000 + headVal) % 97 === 1) ? 1 : 0;
      } else if (state === 2) {
        end = j; while (buf[end] !== 10) end++;
      } else {
        const pos = j - i;
        if (pos >= 15) valid = ((rem * 1000000 + headVal) % 97 === 1) ? 1 : 0;
      }
    } else if (b0 !== 32 && b0 !== 10 && !(c0 >= 97 && c0 <= 122)) {
      end = i; while (buf[end] !== 10) end++; // certainly XX from char one
    } else if (c0 >= 97 && c0 <= 122 && b1 !== 32 && b1 !== 10 &&
               !((b1 | 32) >= 97 && (b1 | 32) <= 122)) {
      end = i; while (buf[end] !== 10) end++; // certainly XX from char two
    } else if (b0 === 10) {
      end = i; // empty line -> XX INVALID
    } else {
      // General path: spaces in the head or any other shape.
      let pos = 0;
      let ok = 1;
      let rem = 0;
      let h0 = 0;
      let h1 = 0;
      let f0 = 0;
      let f1 = 0;
      let f2 = 0;
      let f3 = 0;
      let j = i;
      for (; j < n; j++) {
        const b = buf[j];
        if (b === 10) { end = j; break; }
        if (b === 32) continue;
        if (pos >= 4) {
          if (pos >= 34) { ok = 0; end = j; while (buf[end] !== 10) end++; break; }
          const t = T[(rem << 8) + b];
          if (t < 97) rem = t;
          else { ok = 0; end = j; while (buf[end] !== 10) end++; break; }
        } else if (pos < 2) {
          const c = b | 32;
          if (c >= 97 && c <= 122) {
            if (pos === 0) { cc0 = c - 32; h0 = 1; f0 = c - 87; }
            else { cc1 = c - 32; h1 = 1; f1 = c - 87; }
          } else { ok = 0; end = j; while (buf[end] !== 10) end++; break; }
        } else {
          if (b >= 48 && b <= 57) {
            if (pos === 2) f2 = b - 48;
            else f3 = b - 48;
          } else { ok = 0; end = j; while (buf[end] !== 10) end++; break; }
        }
        pos++;
      }
      if (!(h0 && h1)) { cc0 = 88; cc1 = 88; }
      if (ok && pos >= 15) {
        const headVal = (((f0 * 100 + f1) * 10 + f2) * 10 + f3);
        valid = ((rem * 1000000 + headVal) % 97 === 1) ? 1 : 0;
      }
    }
    if (o + 11 > out.length) {
      const bigger = Buffer.allocUnsafe(out.length * 2);
      out.copy(bigger);
      out = bigger;
    }
    out[o] = cc0;
    out[o + 1] = cc1;
    if (valid) { out.set(SUF_VALID, o + 2); o += 9; }
    else { out.set(SUF_INVALID, o + 2); o += 11; }
    i = end + 1;
  }
  return out.subarray(0, o);
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
mkdirSync(outputDir, { recursive: true });
const names = readdirSync(inputDir).filter((name) => name.endsWith('.in')).sort();
for (const name of names) {
  const data = readFileSync(join(inputDir, name));
  writeFileSync(join(outputDir, name.slice(0, -3) + '.out'), processBuffer(data));
}
