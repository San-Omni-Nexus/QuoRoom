// Reading question files for "Import questions" (admin side).
//
// CSV (Excel / Google Sheets "Save as CSV"), first row is the header:
//   topic,question,A,B,C,D,answer,explanation,source
//   1,What is the unit of resistance?,Volt,Ampere,Ohm,Watt,C,Resistance is measured in ohms.,Week 1 slides
// - topic: the topic number in teaching order (1, 2, 3...)
// - A to D are the options (E and F columns are allowed too; leave unused ones empty)
// - answer: the letter of the correct option
// - explanation and source are optional
//
// Fill-in rows in CSV: type = fill, and the answer column holds one answer key
// per blank, separated by " ; " (for example: voltage|p.d. ; temperature).
// Case studies in CSV: a "case" column with a key (c1) on every part, and the
// scenario text in a "scenario" column on the first part.
//
// JSON: [{ "topic": 1, "question": "...", "options": ["...", "..."], "answer": "C",
//          "explanation": "...", "source": "..." }]
//   fill-in: { "topic": 2, "question": "V = ___ x R", "type": "fill", "answers": ["I|current"] }
//   case parts add "case": "c1"; scenarios go in { "cases": { "c1": "..." }, "questions": [...] }
//
// Answer keys for typed answers are explained in js/core/marking.js.

export const CSV_TEMPLATE = 'topic,type,question,A,B,C,D,answer,explanation,source,case,scenario\n' +
  '1,mcq,What is the unit of electrical resistance?,Volt,Ampere,Ohm,Watt,C,Resistance is measured in ohms.,Week 1 slides,,\n' +
  '2,mcq,"Currents of 3 A and 2 A enter a node. What current leaves?",1 A,5 A,6 A,0 A,B,"KCL: current in = current out, 3 + 2 = 5 A.",Past questions 2023 Q2,,\n' +
  '2,fill,"Ohm\'s law: current is proportional to the ___ across a conductor, if its ___ stays constant.",,,,,voltage|potential difference|p.d. ; temperature,Resistance only stays constant if temperature does.,Week 2 slides,,\n' +
  '2,fill,A 12 V battery drives a 4 Ω resistor. The current is ___ A.,,,,,=3,I = V / R = 12 / 4 = 3 A.,Week 2 slides,,\n' +
  '3,fill,What is the total resistance in ohms?,,,,,=6,Series resistances add: 2 + 4 = 6.,Past questions,c1,"A 2 Ω and a 4 Ω resistor are connected in series across a 12 V supply."\n' +
  '3,mcq,What happens to the current if a third resistor is added in series?,It rises,It falls,It stays the same,It doubles,B,More resistance means less current.,Past questions,c1,\n';

function parseCsvRows(text) {
  const rows = []; let row = [], cur = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

// ---------------------------------------------------------------------------
// San's HTML quiz files: a page with
//   const SEC = {1: "Lecture 1 · Algorithms", ...};          (sections = topics)
//   const SRC = {s: "From the slides", ...};                  (optional)
//   const Q = [[section, sourceKey, question, [options], correctIndex, explanation], ...];
// Read as data with a small literal reader (the page's code is never run).
// ---------------------------------------------------------------------------
function readLiteral(src, start) {
  let i = start;
  const ws = () => { for (;;) { while (/\s/.test(src[i] || '')) i++; if (src.startsWith('//', i)) { while (i < src.length && src[i] !== '\n') i++; } else if (src.startsWith('/*', i)) { i = src.indexOf('*/', i) + 2; } else return; } };
  const val = () => {
    ws();
    const ch = src[i];
    if (ch === '[') { i++; const a = []; ws(); while (src[i] !== ']') { a.push(val()); ws(); if (src[i] === ',') { i++; ws(); } } i++; return a; }
    if (ch === '{') {
      i++; const o = {}; ws();
      while (src[i] !== '}') {
        let k; if (src[i] === '"' || src[i] === "'") k = val(); else { const m = /^[\w$]+/.exec(src.slice(i)); k = m[0]; i += k.length; }
        ws(); i++; /* : */ o[k] = val(); ws(); if (src[i] === ',') { i++; ws(); }
      }
      i++; return o;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const q = ch; i++; let out = '';
      while (src[i] !== q) {
        if (i >= src.length) throw new Error('unfinished text');
        if (src[i] === '\\') { const n = src[i + 1]; out += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'u' ? String.fromCharCode(parseInt(src.substr(i + 2, 4), 16)) : n; i += n === 'u' ? 6 : 2; }
        else out += src[i++];
      }
      i++; return out;
    }
    const m = /^(-?\d+(\.\d+)?|true|false|null)/.exec(src.slice(i));
    if (!m) throw new Error('unexpected "' + src.substr(i, 20) + '"');
    i += m[0].length;
    return m[0] === 'true' ? true : m[0] === 'false' ? false : m[0] === 'null' ? null : +m[0];
  };
  return val();
}
function findConst(text, name) {
  const m = new RegExp('(?:const|let|var)\\s+' + name + '\\s*=\\s*').exec(text);
  return m ? readLiteral(text, m.index + m[0].length) : null;
}


// ---------------------------------------------------------------------------
// One raw question (from any format) -> a checked row, or an error message.
// Row shapes returned:
//   mcq:  { topic, kind:'mcq',  q, opts, ans, why, src }
//   fill: { topic, kind:'fill', q, blanks, why, src }
//   case: { topic, kind:'case', q: scenario, parts:[{kind, q, opts?, ans?, blanks?, why}], why:'', src }
// ---------------------------------------------------------------------------
const BLANK = /_{3,}/g;
const blanksInText = (q) => (String(q).match(BLANK) || []).length;

function asSpecList(a) {
  if (Array.isArray(a)) return a.map((x) => (Array.isArray(x) ? x.map((y) => String(y).trim()) : String(x).trim()));
  if (a == null) return [];
  return String(a).split(/\s;\s|;\s*(?=\S)/).map((x) => x.trim()).filter(Boolean);
}

function checkPart(it, line) {
  const q = String(it.question || '').trim();
  if (!q) return { error: line + 'no question text.' };
  const type = String(it.type == null ? '' : it.type).trim().toLowerCase();
  if (type === 'fill' || type === 'blank' || type === 'fill-in') {
    const blanks = asSpecList(it.answers != null ? it.answers : it.answer);
    if (!blanks.length || blanks.some((b) => (Array.isArray(b) ? !b.length || b.some((x) => !x) : !b))) return { error: line + 'a fill-in question needs an answer for every blank.' };
    const boxes = blanks.reduce((n, b) => n + (Array.isArray(b) ? b.length : 1), 0);
    const marks = blanksInText(q);
    if (marks && marks !== boxes) return { error: line + 'has ' + marks + ' blank' + (marks === 1 ? '' : 's') + ' (___) but ' + boxes + ' answer' + (boxes === 1 ? '' : 's') + '.' };
    if (!marks && boxes !== 1) return { error: line + 'has no ___ blanks, so it needs exactly 1 answer (it has ' + boxes + ').' };
    if (boxes > 6) return { error: line + 'has more than 6 blanks. Split it into smaller questions.' };
    return { kind: 'fill', q, blanks, why: String(it.explanation || '').trim() };
  }
  const opts = (it.options || []).map((o) => String(o).trim()).filter(Boolean);
  const a = String(it.answer == null ? '' : it.answer).trim();
  const ans = /^[A-Fa-f]$/.test(a) ? a.toUpperCase().charCodeAt(0) - 65 : /^\d+$/.test(a) && typeof it.answer === 'number' ? +a : opts.findIndex((o) => o.toLowerCase() === a.toLowerCase());
  if (opts.length < 2) return { error: line + 'needs at least 2 options (or type "fill" for a typed answer).' };
  if (opts.length > 6) return { error: line + 'has more than 6 options.' };
  if (!(ans >= 0 && ans < opts.length)) return { error: line + 'answer must be the letter of one of its options.' };
  return { kind: 'mcq', q, opts, ans, why: String(it.explanation || '').trim() };
}

/** Check raw items and group case study parts. cases: { key: scenario }. */
function buildRows(items, cases) {
  const out = [], errors = [];
  const byCase = new Map();
  items.forEach((it, i) => {
    const line = 'Question ' + (i + 1) + ': ';
    const topic = parseInt(it.topic, 10);
    if (!(topic >= 1)) return errors.push(line + 'topic must be a number (1, 2, 3...).');
    const p = checkPart(it, line);
    if (p.error) return errors.push(p.error);
    const src = String(it.source || '').trim();
    const key = String(it.case == null ? '' : it.case).trim();
    if (!key) { out.push({ topic, src, ...p }); return; }
    let c = byCase.get(key);
    if (!c) {
      const scenario = String((cases && cases[key]) || it.scenario || '').trim();
      if (!scenario) return errors.push(line + 'case "' + key + '" has no scenario text (add it to CASE).');
      c = { topic, kind: 'case', q: scenario, parts: [], why: '', src };
      byCase.set(key, c); out.push(c);
    } else if (c.topic !== topic) return errors.push(line + 'all parts of case "' + key + '" must use the same topic (' + c.topic + ').');
    if (c.parts.length >= 8) return errors.push(line + 'case "' + key + '" has more than 8 parts.');
    c.parts.push(p);
  });
  return { rows: out, errors };
}

/** Raw items from San's HTML quiz files. Rows: [section, srcKey, question, answers, type, explanation, caseKey?]. */
export function parseHtmlQuiz(text) {
  let Q, SEC, SRC, CASE;
  try { Q = findConst(text, 'Q'); SEC = findConst(text, 'SEC') || {}; SRC = findConst(text, 'SRC') || {}; CASE = findConst(text, 'CASE') || {}; }
  catch (e) { return { items: [], sections: {}, cases: {}, error: 'Could not read the questions in this HTML file (' + e.message + ').' }; }
  if (!Array.isArray(Q)) return { items: [], sections: {}, cases: {}, error: 'No question list (const Q = [...]) found in this HTML file.' };
  const items = Q.map((r) => {
    if (!Array.isArray(r)) return { topic: null };
    const isFill = typeof r[4] === 'string' && /^fill$/i.test(r[4].trim());
    const base = { topic: r[0], source: SRC[r[1]] || r[1] || '', question: r[2], explanation: r[5], case: r[6] };
    if (isFill) return { ...base, type: 'fill', answers: r[3] };
    return { ...base, options: r[3], answer: typeof r[4] === 'number' ? 'ABCDEF'[r[4]] : r[4] };
  });
  return { items, sections: SEC, cases: CASE };
}

/**
 * Returns { rows, errors: [text], sections: {n: name}, counts: {mcq, fill, case, parts} }.
 * rows: see buildRows above. topic is 1-based.
 */
export function parseQuestionFile(text, fileName) {
  let items = [];
  let sections = {}, cases = {};
  if (/\.html?$/i.test(fileName) || /<html|<script/i.test(text.slice(0, 2000))) {
    const h = parseHtmlQuiz(text);
    if (h.error) return { rows: [], errors: [h.error], sections: {} };
    items = h.items; sections = h.sections; cases = h.cases;
  } else if (/\.json$/i.test(fileName) || /^\s*[\[{]/.test(text)) {
    try {
      const j = JSON.parse(text);
      items = Array.isArray(j) ? j : j.questions || [];
      cases = (!Array.isArray(j) && (j.cases || j.CASE)) || {};
      sections = (!Array.isArray(j) && (j.sections || j.SEC)) || {};
    } catch (e) { return { rows: [], errors: ['The JSON file could not be read: ' + e.message] }; }
    items = items.map((it) => (it && it.answers != null && it.type == null && !it.options ? { ...it, type: 'fill' } : it));
  } else {
    const rows = parseCsvRows(text);
    if (!rows.length) return { rows: [], errors: ['The file is empty.'] };
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (n) => head.indexOf(n);
    const cell = (r, n) => (col(n) >= 0 ? (r[col(n)] || '').trim() : '');
    if (col('question') < 0 || col('answer') < 0) return { rows: [], errors: ['The first row must be the header: topic,type,question,A,B,C,D,answer,explanation,source,case,scenario (type, case and scenario are optional)'] };
    items = rows.slice(1).map((r) => {
      const type = cell(r, 'type').toLowerCase();
      const base = { topic: cell(r, 'topic'), question: r[col('question')], explanation: cell(r, 'explanation'), source: cell(r, 'source'), case: cell(r, 'case'), scenario: cell(r, 'scenario') };
      if (type === 'fill') return { ...base, type: 'fill', answers: r[col('answer')] };
      return { ...base, options: ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => cell(r, k)).filter(Boolean), answer: r[col('answer')] };
    });
  }
  const b = buildRows(items, cases);
  const counts = { mcq: 0, fill: 0, case: 0, parts: 0 };
  b.rows.forEach((r) => { counts[r.kind]++; if (r.kind === 'case') counts.parts += r.parts.length; });
  return { rows: b.rows, errors: b.errors, sections, counts };
}

/** Text used to spot duplicates (question text, plus first part for cases). */
export const dupKey = (r) => (String(r.q || '') + (r.kind === 'case' && r.parts && r.parts[0] ? ' | ' + r.parts[0].q : '')).trim().toLowerCase();
