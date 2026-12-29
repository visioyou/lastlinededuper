// Last-line deduper: keep the last copy of each distinct line, in order
// of that last appearance. Byte-exact: lines are compared as raw bytes,
// only LF (0x0A) separates lines, so BOMs, accents, trailing spaces and
// characters like U+2028 inside a line all survive untouched.
//
// Strategy is picked from a sample of the file head:
//  - short lines on average: one backwards byte scan with a custom
//    open-addressing hash table over typed arrays (no string is ever
//    built for a short line), plus a Set for the occasional long line.
//  - long lines on average: decode as latin1 (one char per byte, so
//    string equality is byte equality), split, walk backwards with a Set.
// Either way the first sighting from the back is the last occurrence.
// The sample can lie (long lines up front, short ones after), so the
// table and the kept-line arrays both grow when they fill up.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const names = readdirSync("/input");
const name = names[0];
const outName = name.slice(0, -2) + "out";

const data = readFileSync("/input/" + name);
const n = data.length;

if (n === 0) {
  writeFileSync("/output/" + outName, Buffer.alloc(0));
} else {
  // Estimate line count and average line length from the first 64 KiB.
  const sampleLen = Math.min(n, 65536);
  let sampleLines = 0;
  for (let i = 0; i < sampleLen; i++) {
    if (data[i] === 10) sampleLines++;
  }
  // Bytes per line including the LF; no LF in the sample means long lines.
  const bytesPerLine = sampleLines > 0 ? sampleLen / sampleLines : Infinity;
  const estLines = Math.max(1, Math.round(n / bytesPerLine));

  if (bytesPerLine <= 13) {
    // ---- Short lines: backwards byte scan + custom hash table ----
    const bytes = new Uint8Array(data.buffer, data.byteOffset, n);

    // Table sized from the estimate, power of two, grows past it if the
    // sample underestimated. start === -1 marks an empty slot.
    let cap = 1024;
    while (cap < estLines / 0.7 && cap < 4194304) cap <<= 1;
    let mask = cap - 1;
    let tStart = new Int32Array(cap).fill(-1);
    let tHash = new Uint32Array(cap);
    let tLen = new Uint32Array(cap);
    let tableCount = 0;

    function growTable(): void {
      const oldStart = tStart;
      const oldHash = tHash;
      const oldLen = tLen;
      cap <<= 1;
      mask = cap - 1;
      tStart = new Int32Array(cap).fill(-1);
      tHash = new Uint32Array(cap);
      tLen = new Uint32Array(cap);
      for (let i = 0; i < oldStart.length; i++) {
        const s = oldStart[i];
        if (s === -1) continue;
        let slot = oldHash[i] & mask;
        while (tStart[slot] !== -1) slot = (slot + 1) & mask;
        tStart[slot] = s;
        tHash[slot] = oldHash[i];
        tLen[slot] = oldLen[i];
      }
    }

    // Kept lines, recorded back-to-front; grows by doubling.
    let keptCap = Math.min(Math.max(1024, estLines), 1048576);
    let keptStart = new Int32Array(keptCap);
    let keptEnd = new Int32Array(keptCap);
    let keptCount = 0;
    let totalOut = 0;

    function remember(start: number, end: number): void {
      if (keptCount === keptCap) {
        keptCap <<= 1;
        const nextStart = new Int32Array(keptCap);
        const nextEnd = new Int32Array(keptCap);
        nextStart.set(keptStart);
        nextEnd.set(keptEnd);
        keptStart = nextStart;
        keptEnd = nextEnd;
      }
      keptStart[keptCount] = start;
      keptEnd[keptCount] = end;
      keptCount++;
      totalOut += end - start + 1;
    }

    const longSeen = new Set<string>();

    // Walk backwards. lineEnd is the exclusive end of the line being
    // scanned; a final LF is that line's terminator, not an extra line,
    // and a missing final LF still leaves a last line to process.
    let lineEnd = n;
    let i = n - 1;
    if (bytes[n - 1] === 10) {
      lineEnd = n - 1;
      i = n - 2;
    }
    let hash = 2166136261;
    let hashed = 0;

    for (; i >= -1; i--) {
      if (i >= 0) {
        const b = bytes[i];
        if (b !== 10) {
          // Hash at most the last 12 bytes of the line; for short
          // lines that is the whole line.
          if (hashed < 12) {
            hash = Math.imul(hash ^ b, 16777619);
            hashed++;
          }
          continue;
        }
      }
      // LF boundary (or start of file): line is [i + 1, lineEnd).
      const start = i + 1;
      const len = lineEnd - start;
      if (len <= 12) {
        if ((tableCount + 1) * 10 > cap * 7) growTable();
        // Mix in the length and normalise to unsigned 32-bit so the
        // stored and compared values always agree.
        const h = Math.imul(hash ^ len, 16777619) >>> 0;
        let slot = h & mask;
        for (;;) {
          const s = tStart[slot];
          if (s === -1) {
            tStart[slot] = start;
            tHash[slot] = h;
            tLen[slot] = len;
            tableCount++;
            remember(start, lineEnd);
            break;
          }
          if (tHash[slot] === h && tLen[slot] === len) {
            // Hash match is not enough: verify byte for byte.
            let same = true;
            for (let k = 0; k < len; k++) {
              if (bytes[s + k] !== bytes[start + k]) {
                same = false;
                break;
              }
            }
            if (same) break; // duplicate, a later copy is already kept
          }
          slot = (slot + 1) & mask;
        }
      } else {
        // Rare long line among short ones: latin1 string, byte-exact.
        const key = data.toString("latin1", start, lineEnd);
        if (!longSeen.has(key)) {
          longSeen.add(key);
          remember(start, lineEnd);
        }
      }
      lineEnd = i;
      hash = 2166136261;
      hashed = 0;
    }

    // Kept lines are back-to-front; write them in reverse, each + LF.
    const out = Buffer.allocUnsafe(totalOut);
    let pos = 0;
    for (let j = keptCount - 1; j >= 0; j--) {
      const s = keptStart[j];
      const e = keptEnd[j];
      data.copy(out, pos, s, e);
      pos += e - s;
      out[pos] = 10;
      pos++;
    }
    writeFileSync("/output/" + outName, out);
  } else {
    // ---- Long lines: latin1 string, split, backwards Set walk ----
    // latin1 keeps every byte as one code unit, so string equality is
    // exactly byte equality (BOM, accents, trailing spaces survive).
    const lines = data.toString("latin1").split("\n");
    // A trailing LF produces a final empty element, not a real line.
    if (lines[lines.length - 1] === "") lines.pop();

    const seen = new Set<string>();
    const kept: string[] = [];
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i];
      if (!seen.has(line)) {
        seen.add(line);
        kept.push(line);
      }
    }
    kept.reverse();

    const out = kept.length === 0 ? "" : kept.join("\n") + "\n";
    writeFileSync("/output/" + outName, Buffer.from(out, "latin1"));
  }
}
