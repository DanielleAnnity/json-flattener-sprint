// Scanner for the contest's bounded, valid UTF-8 JSON. All offsets are bytes.
// One heap: hash slots at 64 KiB, trie records at 128 KiB, row slots at
// 512 KiB, input at 1 MiB, quoted values at 6 MiB, cell log at 14 MiB
// and final output at 24 MiB. Zero is the root and never a cell address.
function kernel(std, foreign, heap) {
  'use asm';
  var b = new std.Uint8Array(heap), w = new std.Int32Array(heap);
  var mul = std.Math.imul;
  var pos = 1048576, scratch = 6291456, log = 14680064, next = 131072;

  function hex4(i) {
    i = i|0;
    var a = 0, d = 0, e = 0, f = 0;
    a = b[i]|0;
    d = b[(i+1)|0]|0;
    e = b[(i+2)|0]|0;
    f = b[(i+3)|0]|0;
    return (((a & 15) + (a >> 6)*9) << 12) |
           (((d & 15) + (d >> 6)*9) << 8) |
           (((e & 15) + (e >> 6)*9) << 4) |
            ((f & 15) + (f >> 6)*9);
  }

  // Keys decode in place. Strings go into scratch with one byte reserved
  // for the opening CSV quote, so unquoted strings need no second copy.
  function string(out, field) {
    out = out|0; field = field|0;
    var c = 0, quoted = 0, low = 0, cursor = 0;
    cursor = pos;
    while (1) {
      c = b[cursor]|0;
      cursor = (cursor + 1)|0;
      if ((c|0) == 34) break;
      if (!c) return 0;
      if ((c|0) == 92) {
        c = b[cursor]|0;
        cursor = (cursor + 1)|0;
        if ((c|0) == 117) {
          c = hex4(cursor)|0;
          cursor = (cursor+4)|0;
          if ((c|0) >= 128) {
            if ((c|0) < 2048) {
              b[out] = 192 | (c >> 6);
              out = (out + 1)|0;
            } else {
              if ((c & 64512) == 55296) {
                low = hex4((cursor+2)|0)|0;
                cursor = (cursor+6)|0;
                c = (((c & 1023) << 10) + (low & 1023) + 65536)|0;
                b[out] = 240 | (c >> 18);
                out = (out + 1)|0;
                b[out] = 128 | ((c >> 12) & 63);
              } else {
                b[out] = 224 | (c >> 12);
              }
              out = (out + 1)|0;
              b[out] = 128 | ((c >> 6) & 63);
              out = (out + 1)|0;
            }
            c = 128 | (c & 63);
          }
        } else {
          if ((c|0) == 110) c = 10;
          if ((c|0) == 114) c = 13;
          if ((c|0) == 116) c = 9;
          if ((c|0) == 98) c = 8;
          if ((c|0) == 102) c = 12;
        }
        if ((c|0) == 34) {
          b[out] = 34;
          out = (out + field)|0;
          quoted = 1;
        }
        if (((c|0) == 10) | ((c|0) == 13)) quoted = 1;
      }
      if ((c|0) == 44) quoted = 1;
      b[out] = c;
      out = (out + 1)|0;
    }
    pos = cursor;
    if (!field) return out|0;
    return finish(out, quoted)|0;
  }

  function finish(out, quoted) {
    out = out|0; quoted = quoted|0;
    var start = 0;
    start = scratch;
    if (quoted) {
      b[start] = 34;
      b[out] = 34;
      out = (out + 1)|0;
    } else start = (start + 1)|0;
    scratch = out;
    return start|0;
  }

  // Array tokens already have JSON.stringify spelling. Strip only whitespace
  // outside strings and double every literal quote for the enclosing CSV.
  function array() {
    var depth = 1, c = 0, out = 0, quoted = 0, cursor = 0;
    cursor = pos;
    out = (scratch + 1)|0;
    b[out] = 91;
    out = (out + 1)|0;
    while (depth) {
      c = b[cursor]|0;
      cursor = (cursor + 1)|0;
      if ((c|0) <= 32) {
        if (!c) return 0;
        continue;
      }
      if ((c|0) == 34) {
        quoted = 1;
        b[out] = 34; b[(out+1)|0] = 34;
        out = (out + 2)|0;
        while (1) {
          c = b[cursor]|0;
          cursor = (cursor + 1)|0;
          if (!c) return 0;
          if ((c|0) == 92) {
            b[out] = 92;
            out = (out + 1)|0;
            c = b[cursor]|0;
            cursor = (cursor + 1)|0;
            if ((c|0) == 34) { b[out] = 34; out = (out + 1)|0; }
          } else if ((c|0) == 34) {
            b[out] = 34;
            out = (out + 1)|0;
            break;
          }
          b[out] = c;
          out = (out + 1)|0;
        }
      } else {
        if ((c|0) == 44) quoted = 1;
        if ((c|0) == 91) depth = (depth + 1)|0;
        if ((c|0) == 93) depth = (depth - 1)|0;
      }
      b[out] = c;
      out = (out + 1)|0;
    }
    pos = cursor;
    return finish(out, quoted)|0;
  }

  // Resolve (parent, decoded key) to a trie node. Compare actual bytes on
  // every hash hit. Each record holds parent, key start, key length and rank.
  function child(parent) {
    parent = parent|0;
    var start = 0, end = 0, h = 0, i = 0, p = 0, node = 0, len = 0, other = 0, c = 0;
    start = pos;
    // Most keys have no escapes. Hash them while finding the closing quote.
    // Decode only the suffix starting at the first escape.
    h = parent + 1 | 0;
    i = start;
    while (1) {
      c = b[i]|0;
      if ((c|0) == 34) {
        end = i;
        pos = (i+1)|0;
        break;
      }
      if ((c|0) == 92) {
        pos = i;
        end = string(i, 0)|0;
        if (!end) return 0;
        for (; (i|0) < (end|0); i = (i+1)|0)
          h = mul(h ^ b[i], 16777619)|0;
        break;
      }
      if (!c) return 0;
      h = mul(h ^ c, 16777619)|0;
      i = (i+1)|0;
    }
    len = (end - start)|0;
    p = 65536 | (((h ^ (h >>> 16)) & 16383) << 2);
    while (1) {
      node = w[p>>2]|0;
      if (!node) {
        if ((next|0) >= 262144) return 0;
        node = next;
        next = (next + 16)|0;
        w[p>>2] = node;
        w[node>>2] = parent;
        w[(node+4)>>2] = start;
        w[(node+8)>>2] = len;
        w[(node+12)>>2] = -1;
        return node|0;
      }
      if (((w[node>>2]|0) == (parent|0)) & ((w[(node+8)>>2]|0) == (len|0))) {
        other = w[(node+4)>>2]|0;
        i = 0;
        while ((i|0) < (len|0)) {
          if ((b[(start+i)|0]|0) != (b[(other+i)|0]|0)) break;
          i = (i+1)|0;
        }
        if ((i|0) == (len|0)) return node|0;
      }
      p = 65536 | ((p + 4) & 65535);
    }
    return 0;
  }

  // Valid input alternates object keys and values, so a parent pointer is
  // enough to handle nesting. A zero record closes a row, including {}.
  function scan() {
    var parent = 0, c = 0, node = 0, start = 0, end = 0, i = 0;
    i = pos;
    while (1) {
      c = b[i]|0;
      i = (i + 1)|0;
      if ((c|0) == 93) break;
      if (!c) return 0;
      if ((c|0) == 125) {
        if (parent) parent = w[parent>>2]|0;
        else {
          w[log>>2] = 0;
          log = (log+4)|0;
        }
      }
      if ((c|0) != 34) continue;
      pos = i;
      node = child(parent)|0;
      if (!node) return 0;
      i = pos;
      do {
        c = b[i]|0;
        if (!c) return 0;
        i = (i + 1)|0;
      } while (((c|0) <= 32) | ((c|0) == 58));
      if ((c|0) == 123) {
        parent = node;
        continue;
      }
      w[(node+12)>>2] = 0;
      if ((c|0) == 110) {
        i = (i+3)|0;
        continue;
      }
      if ((c|0) == 34) {
        pos = i;
        start = string((scratch+1)|0, 1)|0;
        i = pos;
        end = scratch;
      } else if ((c|0) == 91) {
        pos = i;
        start = array()|0;
        i = pos;
        end = scratch;
      } else {
        // Numbers and booleans use their original spelling.
        start = (i-1)|0;
        while (1) {
          c = b[i]|0;
          if (((c|0) <= 32) | ((c|0) == 44) | ((c|0) == 125)) break;
          i = (i+1)|0;
        }
        end = i;
      }
      if (!start) return 0;
      w[log>>2] = node;
      w[(log+4)>>2] = start;
      w[(log+8)>>2] = end;
      log = (log+12)|0;
    }
    return next|0;
  }

  function emit(width, out) {
    width = width|0; out = out|0;
    var i = 0, p = 0, last = 0, node = 0, cell = 0, src = 0, end = 0;
    last = (524288 + (width << 2))|0;
    i = 14680064;
    while ((i|0) < (log|0)) {
      while (1) {
        node = w[i>>2]|0;
        i = (i + 4)|0;
        if (!node) break;
        w[w[(node+12)>>2]>>2] = i;
        i = (i + 8)|0;
      }
      if (((out + width)|0) >= 33554432) return 0;
      if (!width) { b[out] = 10; out = (out+1)|0; continue; }
      p = 524288;
      while ((p|0) < (last|0)) {
        cell = w[p>>2]|0;
        if (cell) {
          w[p>>2] = 0;
          src = w[cell>>2]|0;
          end = w[(cell+4)>>2]|0;
          if (((out + end - src + width)|0) >= 33554432) return 0;
          while ((src|0) < (end|0)) {
            b[out] = b[src];
            out = (out+1)|0;
            src = (src+1)|0;
          }
        } else if (((out & 3) == 0) & (((p+16)|0) <= (last|0))) {
          // The current slot is empty. If the next three are also empty,
          // emit four separators at once at this aligned destination.
          if (!(w[(p+4)>>2] | w[(p+8)>>2] | w[(p+12)>>2])) {
            w[out>>2] = 0x2c2c2c2c;
            out = (out+4)|0;
            p = (p+16)|0;
            continue;
          }
        }
        b[out] = 44;
        out = (out+1)|0;
        p = (p+4)|0;
      }
      b[(out-1)|0] = 10;
    }
    return out|0;
  }
  return { scan: scan, emit: emit };
}

const MiB = 1024 * 1024;
const INPUT_BASE = MiB;
const CSV_BASE = 24 * MiB;
const TRIE_BASE = 128 * 1024;
const ROW_BASE = 512 * 1024;
const NODE_BYTES = 16;
const WORD_BYTES = Int32Array.BYTES_PER_ELEMENT;

function headerField(name) {
  if (!/[",\r\n]/.test(name)) return name;
  return '"' + name.replaceAll('"', '""') + '"';
}

// Use a view of the occupied trie only. The last word of each leaf becomes
// its row-slot address, shared by all nodes with the same dotted name.
function assignColumns(heap, bytes, stop) {
  const nodes = new Int32Array(heap, TRIE_BASE, (stop - TRIE_BASE) / WORD_BYTES);
  const count = nodes.length / 4;
  const paths = new Array(count);
  const slots = new Map();
  for (let index = 0; index < count; ++index) {
    const offset = index * 4;
    const ancestor = nodes[offset];
    const begin = nodes[offset + 1];
    const limit = begin + nodes[offset + 2];
    const segment = bytes.toString('utf8', begin, limit);
    const parentIndex = (ancestor - TRIE_BASE) / NODE_BYTES;
    const path = ancestor === 0 ? segment : paths[parentIndex] + '.' + segment;
    paths[index] = path;
    if (nodes[offset + 3] === 0) slots.set(path, 0);
  }

  const headers = Array.from(slots.keys()).sort();
  for (let col = 0; col < headers.length; ++col) {
    const name = headers[col];
    slots.set(name, ROW_BASE + col * WORD_BYTES);
    headers[col] = headerField(name);
  }
  for (let index = 0; index < count; ++index) {
    const slotWord = index * 4 + 3;
    if (nodes[slotWord] === 0) nodes[slotWord] = slots.get(paths[index]);
  }
  return headers;
}

function transform(heap, bytes) {
  // Scratch costs at most two bytes per source byte (quote doubling).
  // A 12-byte log entry consumes at least six input bytes per field on
  // average, including separators. The row terminator costs four bytes.
  // Trie and final CSV sizes are checked separately on allocation.
  const machine = kernel(globalThis, {}, heap);
  const stop = machine.scan();
  if (!stop) return null;
  const headers = assignColumns(heap, bytes, stop);
  const line = headers.join(',') + '\n';
  const capacity = heap.byteLength - CSV_BASE;
  if (Buffer.byteLength(line) >= capacity) return null;
  const firstRow = CSV_BASE + bytes.write(line, CSV_BASE);
  const limit = machine.emit(headers.length, firstRow);
  return limit === 0 ? null : bytes.subarray(CSV_BASE, limit);
}

const MAX_INPUT = 4 * MiB;
const HEAP_SIZE = 32 * MiB;

function fast(input) {
  if (input.length > MAX_INPUT) return null;
  const heap = new ArrayBuffer(HEAP_SIZE);
  const bytes = Buffer.from(heap);
  bytes.set(input, INPUT_BASE);
  return transform(heap, bytes);
}

exports.fast = fast;
exports.flatten = function flatten(input) {
  const data = fast(Buffer.from(input));
  return data === null ? require('./objects.js')(input.toString()) : data.toString('utf8');
};

// The grader supplies one regular file. Read directly into the scanner's
// input region. A short read need not be EOF, so continue until read returns 0.
function convertFile(fs, path) {
  const heap = new ArrayBuffer(HEAP_SIZE);
  const bytes = Buffer.from(heap);
  const fd = fs.openSync(path, 'r');
  let length = 0;
  try {
    while (length <= MAX_INPUT) {
      const n = fs.readSync(fd, bytes, INPUT_BASE + length, MAX_INPUT + 1 - length, null);
      if (n === 0) break;
      length += n;
    }
  } finally {
    fs.closeSync(fd);
  }
  if (length <= MAX_INPUT) {
    const result = transform(heap, bytes);
    if (result !== null) return result;
  }
  // Key decoding overwrites part of the input. Reopen the original on overflow.
  return require('./objects.js')(fs.readFileSync(path, 'utf8'));
}

exports.run = function run() {
  const fs = require('node:fs');
  const input = process.env.MAKEFUN_INPUT_DIR || '/input';
  const output = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const file = fs.readdirSync(input).find(name => name.endsWith('.in'));
  if (file === undefined) {
    process.stdout.write(exports.flatten(fs.readFileSync(0)));
    return;
  }
  const csv = convertFile(fs, input + '/' + file);
  fs.writeFileSync(output + '/' + file.slice(0, -3) + '.out', csv);
};
