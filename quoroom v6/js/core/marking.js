// Tolerant marking for typed answers (fill-in blanks and case study parts).
// The database does the real marking (supabase/v5-fill-in.sql has the same
// rules in SQL); this copy marks quizzes in demo mode and shows admins what an
// answer key accepts.
//
// One answer key ("spec") per blank:
//   "ohm|ohms"                  text; any of these. Capitals, spaces, punctuation,
//                               accents, hyphens and a leading the/a/an are ignored.
//   "~myocardial infarction"    also accept a small typo (1 letter, 2 for 12+ letters)
//   "=3"                        a number, within 1% (units after it, commas, 1/2 and 1.5e-3 are fine)
//   "=0.25±0.01" "=0.25~0.01"   a number within ±0.01;   "=50±5%" within 5%
// A blank list may hold an inner list: those blanks can be answered in any order.

const PUNCT = /[!-/:-@[-`{-~ -¿‐-‧‰-⁞×÷]/g;

export function normText(s) {
  return String(s == null ? '' : s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/(\d)[.,](\d)/g, '$1\u0001$2')
    .replace(/['’‘`]/g, '')
    .replace(PUNCT, ' ')
    .replace(/\u0001/g, '.')
    .replace(/\s+/g, ' ').trim()
    .replace(/^(the|a|an) /, '');
}

export function readNumber(s) {
  const t = String(s == null ? '' : s).trim().replace(/[−–]/g, '-').replace(/(\d),(\d{3})(?!\d)/g, '$1$2').replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2');
  let m = /^([-+]?\d*\.?\d+)\s*\/\s*([-+]?\d*\.?\d+)/.exec(t);
  if (m && +m[2] !== 0) return +m[1] / +m[2];
  m = /^([-+]?\d*\.?\d+(?:e[-+]?\d+)?)(?:\s*[x×*]\s*10\s*\^?\s*([-+]?\d+))?/i.exec(t);
  if (!m) return null;
  let v = parseFloat(m[1]);
  if (m[2] != null) v *= Math.pow(10, +m[2]);
  return isFinite(v) ? v : null;
}

function typoDist(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = [];
  for (let i = 0; i <= a.length; i++) d[i] = [i];
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** "3", "0.25±0.01", "50~5%" -> { want, tol, shown }, or null if it isn't a number. */
function numberKey(alt) {
  alt = String(alt);
  const p = Math.max(alt.indexOf('±'), alt.indexOf('~'));
  const want = readNumber((p < 0 ? alt : alt.slice(0, p)).trim());
  if (want == null) return null;
  if (p < 0) return { want, tol: Math.abs(want) * 0.01, shown: alt.trim() };
  const tp = alt.slice(p + 1).trim();
  const pct = /%\s*$/.test(tp);
  const t = readNumber(tp.replace(/[%\s]+$/, ''));
  if (t == null) return null;
  return { want, tol: pct ? Math.abs(want) * t / 100 : Math.abs(t), shown: alt.slice(0, p).trim() + ' (±' + tp.replace(/\s+/g, '') + ')' };
}

export const isNumberSpec = (spec) => String(spec || '').trim().startsWith('=');

/** Does `given` match one blank's answer key? */
export function matchBlank(spec, given) {
  spec = String(spec == null ? '' : spec).trim();
  if (normText(given) === '') return false;
  if (spec.startsWith('=')) {
    const got = readNumber(given);
    if (got == null) return false;
    return spec.slice(1).split('|').some((alt) => {
      const n = numberKey(alt);
      return !!n && Math.abs(got - n.want) <= n.tol + 1e-9;
    });
  }
  const g = normText(given);
  return spec.split('|').some((alt) => {
    alt = alt.trim();
    let fuzzy = false;
    if (alt.startsWith('~')) { fuzzy = true; alt = alt.slice(1); }
    const w = normText(alt);
    if (!w) return false;
    if (g === w || g.replace(/ /g, '') === w.replace(/ /g, '')) return true;
    if (!fuzzy) return false;
    const letters = w.replace(/ /g, '').length;
    const max = letters >= 12 ? 2 : letters >= 5 ? 1 : 0;
    return max > 0 && typoDist(g.replace(/ /g, ''), w.replace(/ /g, ''), max) <= max;
  });
}

/** Number of answer boxes a blank list needs. */
export const blankCount = (specs) => (specs || []).reduce((n, s) => n + (Array.isArray(s) ? s.length : 1), 0);

/** The blank list flattened to one key per box (any-order groups expanded). */
export const flatSpecs = (specs) => (specs || []).flatMap((s) => (Array.isArray(s) ? s : [s]));

/** Which boxes are numbers (opens the number keypad). */
export const numberBoxes = (specs) => flatSpecs(specs).map(isNumberSpec);

/** Mark a blank list. Returns one true/false per box, in the order the student sees them. */
export function markBlanks(specs, given) {
  given = Array.isArray(given) ? given : [];
  const out = [];
  let k = 0;
  for (const s of specs || []) {
    if (Array.isArray(s)) {
      const free = s.slice();
      for (let j = 0; j < s.length; j++) {
        const i = free.findIndex((x) => matchBlank(x, given[k + j]));
        out.push(i >= 0);
        if (i >= 0) free.splice(i, 1);
      }
      k += s.length;
    } else out.push(matchBlank(s, given[k++]));
  }
  return out;
}

/** Readable list of what a key accepts, e.g. "ohm, ohms" or "3 (±1%)". */
export function showSpec(spec) {
  spec = String(spec == null ? '' : spec).trim();
  if (spec.startsWith('=')) {
    return spec.slice(1).split('|').map((alt) => { const n = numberKey(alt); return n ? n.shown : alt.trim(); }).join(' or ');
  }
  return spec.split('|').map((a) => a.trim().replace(/^~/, '')).filter(Boolean).join(', ');
}
/** One readable line per box. */
export function showSpecs(specs) {
  const out = [];
  for (const s of specs || []) {
    if (Array.isArray(s)) s.forEach((x) => out.push(showSpec(x) + ' (any order)'));
    else out.push(showSpec(s));
  }
  return out;
}

/** Marks available in a question: MCQ 1, fill = boxes, case = sum of parts. */
export function marksFor(q) {
  if (!q) return 1;
  if (q.kind === 'fill') return Math.max(1, blankCount(q.blanks));
  if (q.kind === 'case') return (q.parts || []).reduce((n, p) => n + (p.kind === 'fill' ? Math.max(1, blankCount(p.blanks)) : 1), 0) || 1;
  return 1;
}

/**
 * Mark one question against a student's answer.
 *   mcq:  answer = option index
 *   fill: answer = [text per box]
 *   case: answer = [per part: option index, or [text per box]]
 * Returns { got, out, detail } where detail is per box (fill) or per part (case).
 */
export function markQuestion(q, answer) {
  if (!q) return { got: 0, out: 1, detail: null };
  if (q.kind === 'fill') {
    const ok = markBlanks(q.blanks, answer);
    return { got: ok.filter(Boolean).length, out: Math.max(1, ok.length), detail: ok };
  }
  if (q.kind === 'case') {
    let got = 0, out = 0;
    const detail = (q.parts || []).map((p, i) => {
      const a = Array.isArray(answer) ? answer[i] : null;
      if (p.kind === 'fill') { const ok = markBlanks(p.blanks, a); got += ok.filter(Boolean).length; out += Math.max(1, ok.length); return ok; }
      const ok = a === p.ans; if (ok) got++; out++; return ok;
    });
    return { got, out: out || 1, detail };
  }
  const ok = answer === q.ans;
  return { got: ok ? 1 : 0, out: 1, detail: ok };
}
