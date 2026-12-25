// Fails if any string literal in js/ contains mojibake: "??" or " ? ".
// Run from the pre-commit hook or `npm run check-text`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// js/ and api/ string literals, plus every string in data/*.json (the
// prompt rules and tool descriptions Hannah reads; review A5).
const files = ['js', 'api'].flatMap((d) => fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.js')).map((f) => d + '/' + f));
const jsonFiles = fs.readdirSync(path.join(root, 'data')).filter((f) => f.endsWith('.json')).map((f) => 'data/' + f);
// '??' or ' ? ' (a lost character), the replacement character, or 'caf?' (a lost é).
const BAD = (t) => /\?\?/.test(t) || / \? /.test(t) || /\uFFFD/.test(t) || /\bcaf\?/i.test(t);

// Minimal JS scanner: returns string/template literal text with positions.
// Regex literals are recognised by the previous significant token.
function literals(src) {
  const out = [];
  const n = src.length;
  let i = 0;
  let prev = '';
  const regexAfter = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);
  function skipString(q) {
    const start = i;
    i++;
    let buf = '';
    while (i < n) {
      const d = src[i];
      if (d === '\\') { buf += src[i + 1] || ''; i += 2; continue; }
      if (d === q) { i++; break; }
      if (q === '`' && d === '$' && src[i + 1] === '{') {
        i += 2;
        let depth = 1;
        while (i < n && depth > 0) {
          const e = src[i];
          if (e === '{') { depth++; i++; }
          else if (e === '}') { depth--; i++; }
          else if (e === "'" || e === '"' || e === '`') { skipString(e); }
          else if (e === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; }
          else if (e === '/' && src[i + 1] === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; }
          else i++;
        }
        continue;
      }
      buf += d; i++;
    }
    out.push({ text: buf, at: start });
  }
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (c === "'" || c === '"' || c === '`') { skipString(c); prev = 'x'; continue; }
    if (c === '/' && regexAfter.has(prev)) {
      i++;
      let inClass = false;
      while (i < n) {
        const d = src[i];
        if (d === '\\') { i += 2; continue; }
        if (d === '[') inClass = true;
        else if (d === ']') inClass = false;
        else if (d === '/' && !inClass) { i++; break; }
        else if (d === '\n') break;
        i++;
      }
      prev = 'x';
      continue;
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out;
}

let bad = 0;
for (const f of files) {
  const src = fs.readFileSync(path.join(root, f), 'utf8');
  for (const lit of literals(src)) {
    if (BAD(lit.text)) {
      const line = src.slice(0, lit.at).split('\n').length;
      console.error(`${f}:${line}: mojibake in string literal: ${JSON.stringify(lit.text.slice(0, 120))}`);
      bad++;
    }
  }
}
for (const f of jsonFiles) {
  let data;
  try { data = JSON.parse(fs.readFileSync(path.join(root, f), 'utf8').replace(/^\uFEFF/, '')); } catch (e) { console.error(`${f}: not valid JSON: ${e.message}`); bad++; continue; }
  const walk = (v, at) => {
    if (typeof v === 'string') { if (BAD(v)) { console.error(`${f} ${at}: mojibake: ${JSON.stringify(v.slice(0, 120))}`); bad++; } }
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${at}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, at + '.' + k);
  };
  walk(data, '');
}
if (bad) {
  console.error(`check-text: ${bad} problem(s) found`);
  process.exit(1);
}
console.log('check-text: ok');
