// Scanner for the contest's bounded, valid UTF-8 JSON. All offsets are bytes.
// One heap: hash slots at 64 KiB, trie records at 128 KiB, row slots at
// 512 KiB, input at 1 MiB, quoted values at 6 MiB, cell log at 14 MiB
// and final output at 24 MiB. Zero is the root and never a cell address.
function kernel(std, foreign, heap) {
  'use asm';
  var b = new std.Uint8Array(heap), w = new std.Int32Array(heap);
  var mul = std.Math.imul;
  var pos = 1048576, scratch = 6291456, log = 14680064, next = 131072;

  function hex4() {
    var n = 0, c = 0, stop = 0;
    stop = (pos + 4)|0;
    while ((pos|0) < (stop|0)) {
      c = b[pos]|0;
      pos = (pos + 1)|0;
      n = (n << 4) | ((c & 15) + ((c >> 6) * 9));
    }
    return n|0;
  }

  // Keys decode in place. Strings go into scratch with one byte reserved
  // for the opening CSV quote, so unquoted strings need no second copy.
  function string(out, field) {
    out = out|0; field = field|0;
    var c = 0, quoted = 0, low = 0;
    while (1) {
      c = b[pos]|0;
      pos = (pos + 1)|0;
      if ((c|0) == 34) break;
      if (!c) return 0;
      if ((c|0) == 92) {
        c = b[pos]|0;
        pos = (pos + 1)|0;
        if ((c|0) == 117) {
          c = hex4()|0;
          if ((c|0) >= 128) {
            if ((c|0) < 2048) {
              b[out] = 192 | (c >> 6);
              out = (out + 1)|0;
            } else {
              if ((c & 64512) == 55296) {
                pos = (pos + 2)|0;
                low = hex4()|0;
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
    var depth = 1, c = 0, out = 0, quoted = 0;
    out = (scratch + 1)|0;
    b[out] = 91;
    out = (out + 1)|0;
    while (depth) {
      c = b[pos]|0;
      pos = (pos + 1)|0;
      if ((c|0) <= 32) {
        if (!c) return 0;
        continue;
      }
      if ((c|0) == 34) {
        quoted = 1;
        b[out] = 34; b[(out+1)|0] = 34;
        out = (out + 2)|0;
        while (1) {
          c = b[pos]|0;
          pos = (pos + 1)|0;
          if (!c) return 0;
          if ((c|0) == 92) {
            b[out] = 92;
            out = (out + 1)|0;
            c = b[pos]|0;
            pos = (pos + 1)|0;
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
    return finish(out, quoted)|0;
  }

  // Resolve (parent, decoded key) to a trie node. Compare actual bytes on
  // every hash hit. Each record holds parent, key start, key length and rank.
  function child(parent) {
    parent = parent|0;
    var start = 0, end = 0, h = 0, i = 0, p = 0, node = 0, len = 0, other = 0;
    start = pos;
    end = string(start, 0)|0;
    if (!end) return 0;
    len = (end - start)|0;
    h = parent + 1 | 0;
    for (i = start; (i|0) < (end|0); i = (i+1)|0)
      h = mul(h ^ b[i], 16777619)|0;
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
    var parent = 0, c = 0, node = 0, start = 0, end = 0;
    while (1) {
      c = b[pos]|0;
      pos = (pos + 1)|0;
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
      node = child(parent)|0;
      if (!node) return 0;
      do {
        c = b[pos]|0;
        if (!c) return 0;
        pos = (pos + 1)|0;
      } while (((c|0) <= 32) | ((c|0) == 58));
      if ((c|0) == 123) {
        parent = node;
        continue;
      }
      w[(node+12)>>2] = 0;
      if ((c|0) == 110) {
        pos = (pos+3)|0;
        continue;
      }
      if ((c|0) == 34) {
        start = string((scratch+1)|0, 1)|0;
        end = scratch;
      } else if ((c|0) == 91) {
        start = array()|0;
        end = scratch;
      } else {
        // Numbers and booleans use their original spelling.
        start = (pos-1)|0;
        while (1) {
          c = b[pos]|0;
          if (((c|0) <= 32) | ((c|0) == 44) | ((c|0) == 125)) break;
          pos = (pos+1)|0;
        }
        end = pos;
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
      for (p = 524288; (p|0) < (last|0); p = (p+4)|0) {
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
        }
        b[out] = 44;
        out = (out+1)|0;
      }
      b[(out-1)|0] = 10;
    }
    return out|0;
  }
  return { scan: scan, emit: emit };
}

export function fast(input) {
  if (input.length > 4194304) return null;
  // Scratch costs at most two bytes per source byte (quote doubling).
  // A 12-byte log entry consumes at least six input bytes per field on
  // average, including separators. The row terminator costs four bytes.
  // Trie and final CSV sizes are checked separately on allocation.
  const heap = new ArrayBuffer(33554432);
  const bytes = Buffer.from(heap);
  const words = new Int32Array(heap);
  bytes.set(input, 1048576);
  const machine = kernel(globalThis, {}, heap);
  const stop = machine.scan();
  if (!stop) return null;
  const paths = [];
  const cols = new Map();
  for (let p = 131072; p < stop; p += 16) {
    const i = p >> 2;
    const parent = words[i];
    const key = bytes.toString('utf8', words[i+1], words[i+1] + words[i+2]);
    const name = parent ? paths[(parent-131072) >> 4] + '.' + key : key;
    paths.push(name);
    if (words[i+3] === 0) cols.set(name, 0);
  }
  // Merge literal dots and nested paths before sorting in UTF-16 order.
  const names = [...cols.keys()].sort();
  for (let i = 0; i < names.length; i++) cols.set(names[i], 524288 + 4*i);
  for (let i = 0; i < paths.length; i++) {
    if (words[32771 + 4*i] === 0) words[32771 + 4*i] = cols.get(paths[i]);
  }
  const header = names.map(s => /[",\r\n]/.test(s) ? '"' + s.replaceAll('"','""') + '"' : s).join(',') + '\n';
  const start = 25165824;
  if (Buffer.byteLength(header) >= heap.byteLength - start) return null;
  const end = machine.emit(names.length, start + bytes.write(header, start));
  return end ? bytes.subarray(start, end) : null;
}
