// @ts-check
'use strict';

/**
 * Guards the one shape of API responses (see E38): `success`, `data`,
 * `message` and `error` are the keys a JSON response object carries.
 *
 * Many routes predate that rule. tests/fixtures/api-response-shape.json lists,
 * per route file, the other top-level keys its `.json({ ... })` calls already
 * use. The test reads every routes/*.js file and fails when a response gains a
 * key that is neither allowed nor listed, so new responses keep the shape. It
 * also fails when a listed key is no longer used, so the list only shrinks.
 *
 * After moving a response to the shape:  node tests/test-api-response-shape.js --update
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ROUTES_DIR = path.join(ROOT, 'routes');
const FIXTURE = path.join(__dirname, 'fixtures', 'api-response-shape.json');
const ALLOWED = new Set(['success', 'data', 'message', 'error']);

/**
 * Index just past the string, template or comment that starts at `i`, or `i`
 * when nothing starts there.
 *
 * @param {string} src
 * @param {number} i
 * @returns {number}
 */
function skipLiteral(src, i) {
  const ch = src[i];
  if (ch === '/' && src[i + 1] === '/') {
    const end = src.indexOf('\n', i);
    return end === -1 ? src.length : end;
  }
  if (ch === '/' && src[i + 1] === '*') {
    const end = src.indexOf('*/', i + 2);
    return end === -1 ? src.length : end + 2;
  }
  if (ch === '"' || ch === "'" || ch === '`') {
    let j = i + 1;
    while (j < src.length && src[j] !== ch) {
      if (src[j] === '\\') j += 1;
      j += 1;
    }
    return j + 1;
  }
  return i;
}

/**
 * Top-level keys of the object literal whose `{` is at `start`.
 *
 * @param {string} src
 * @param {number} start
 * @returns {string[]}
 */
function topLevelKeys(src, start) {
  const keys = [];
  let depth = 0;
  let expectKey = false;
  let i = start;
  while (i < src.length) {
    const skipped = skipLiteral(src, i);
    if (skipped !== i) {
      if (depth === 1 && expectKey && /['"]/.test(src[i])) {
        keys.push(src.slice(i + 1, skipped - 1));
        expectKey = false;
      }
      i = skipped;
      continue;
    }
    const ch = src[i];
    if (ch === '{' || ch === '[' || ch === '(') {
      depth += 1;
      if (depth === 1) expectKey = true;
    } else if (ch === '}' || ch === ']' || ch === ')') {
      depth -= 1;
      if (depth === 0) return keys;
    } else if (depth === 1 && ch === ',') {
      expectKey = true;
    } else if (depth === 1 && expectKey && !/\s/.test(ch)) {
      const match = /^(\.\.\.)?[A-Za-z_$][\w$]*/.exec(src.slice(i));
      if (match) {
        keys.push(match[1] ? '...' : match[0]);
        i += match[0].length;
        expectKey = false;
        continue;
      }
      expectKey = false;
    }
    i += 1;
  }
  return keys;
}

/**
 * Keys outside the allowed four, per route file.
 *
 * @returns {Record<string, string[]>}
 */
function collect() {
  /** @type {Record<string, string[]>} */
  const result = {};
  const files = fs
    .readdirSync(ROUTES_DIR)
    .filter((f) => f.endsWith('.js'))
    .sort();
  for (const file of files) {
    const src = fs.readFileSync(path.join(ROUTES_DIR, file), 'utf8');
    const extra = new Set();
    const call = /\.json\(\s*\{/g;
    let match;
    while ((match = call.exec(src))) {
      const open = match.index + match[0].length - 1;
      for (const key of topLevelKeys(src, open)) {
        if (!ALLOWED.has(key)) extra.add(key);
      }
    }
    if (extra.size) result[file] = [...extra].sort();
  }
  return result;
}

function main() {
  const current = collect();

  if (process.argv.includes('--update')) {
    fs.writeFileSync(FIXTURE, `${JSON.stringify(current, null, 2)}\n`);
    console.log(
      `[api-response-shape] fixture written: ${path.relative(ROOT, FIXTURE)}`
    );
    return;
  }

  /** @type {Record<string, string[]>} */
  const listed = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  const problems = [];
  for (const [file, keys] of Object.entries(current)) {
    const known = new Set(listed[file] || []);
    for (const key of keys) {
      if (!known.has(key)) {
        problems.push(
          `routes/${file}: response key "${key}" is new. Put it under data (see E38).`
        );
      }
    }
  }
  for (const [file, keys] of Object.entries(listed)) {
    const used = new Set(current[file] || []);
    for (const key of keys) {
      if (!used.has(key)) {
        problems.push(
          `routes/${file}: "${key}" is listed but no longer used. Run node tests/test-api-response-shape.js --update.`
        );
      }
    }
  }

  // The parser itself: nested objects, strings and spreads.
  const sample =
    "x.json({ success: true, data: { a: 1, b: [2, 3] }, 'quoted': 'a,b', ...rest, short })";
  const parsed = topLevelKeys(sample, sample.indexOf('{'));
  if (parsed.join(' ') !== 'success data quoted ... short') {
    problems.push(`parser read ${JSON.stringify(parsed)} from its own sample`);
  }

  if (problems.length) {
    for (const p of problems) console.error(`  ✗ ${p}`);
    console.error(`[api-response-shape] ${problems.length} problem(s)`);
    process.exit(1);
  }
  console.log(
    `[api-response-shape] ok: ${Object.keys(current).length} route files with listed legacy keys, no new ones`
  );
}

main();
