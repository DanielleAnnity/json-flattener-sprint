import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { fast } from './bytes.js';

function convert(input) {
  return fast(input) ?? flattenObjects(input.toString('utf8'));
}

export function flatten(input) {
  return convert(Buffer.from(input)).toString('utf8');
}

const special = /[",\r\n]/;
function csv(value) {
  return special.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
}

function flattenObjects(input) {
  const rows = JSON.parse(input);
  const columns = new Map();
  const root = { path: '', children: new Map() };
  const cells = [];
  function walk(object, parent, output) {
    for (const key of Object.keys(object)) {
      let node = parent.children.get(key);
      if (node === undefined) {
        node = { path: parent === root ? key : parent.path + '.' + key, children: new Map(), column: undefined };
        parent.children.set(key, node);
      }
      const value = object[key];
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        walk(value, node, output);
      } else {
        let column = node.column;
        if (column === undefined) {
          column = columns.get(node.path);
          if (column === undefined) {
            column = { name: node.path, rank: 0 };
            columns.set(node.path, column);
          }
          node.column = column;
        }
        const text = value === null ? '' : typeof value === 'string' ? value : JSON.stringify(value);
        output.push(column, csv(text));
      }
    }
  }
  for (const row of rows) {
    const output = [];
    walk(row, root, output);
    cells.push(output);
  }
  const names = [...columns.keys()].sort();
  for (let i = 0; i < names.length; i++) columns.get(names[i]).rank = i;
  const lines = [names.map(csv).join(',') + '\n'];
  // A sparse row needs only its populated cells and runs of commas. This avoids
  // scanning every column for every row of a wide, mostly empty table.
  const commas = new Map([[0, '']]);
  function gap(length) {
    let text = commas.get(length);
    if (text === undefined) { text = ','.repeat(length); commas.set(length, text); }
    return text;
  }
  const fields = new Array(names.length);
  for (const row of cells) {
    if (row.length >= names.length) {
      fields.fill('');
      for (let i = 0; i < row.length; i += 2) fields[row[i].rank] = row[i + 1];
      lines.push(fields.join(',') + '\n');
      continue;
    }
    const present = [];
    for (let i = 0; i < row.length; i += 2) {
      const rank = row[i].rank;
      const value = row[i + 1];
      if (value !== '') { fields[rank] = value; present.push(rank); }
    }
    present.sort((a, b) => a - b);
    let previous = 0;
    let line = '';
    for (const rank of present) {
      line += gap(rank - previous) + fields[rank];
      previous = rank;
    }
    lines.push(line + gap(Math.max(0, names.length - 1 - previous)) + '\n');
  }
  return lines.join('');
}

if (process.env.FLATTENER_LIBRARY !== '1') {
  const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const file = readdirSync(inputDir).find(name => name.endsWith('.in'));
  if (file) {
    writeFileSync(join(outputDir, basename(file, '.in') + '.out'), convert(readFileSync(join(inputDir, file))));
  } else {
    process.stdout.write(convert(readFileSync(0)));
  }
}
