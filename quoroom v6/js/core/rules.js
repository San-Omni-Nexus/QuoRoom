// ---------------------------------------------------------------------------
// QuoRoom rules: pure functions shared by the student app and admin side.
// No storage or network here, so these stay the same when the backend changes.
// ---------------------------------------------------------------------------

// Quiz sizing (San, 2026-12-07)
//   "This topic only"        -> 20 questions
//   Cumulative "Topics 1..N" -> 20, 30, 40, 50, then capped at 60
//   The chosen topic gets the majority (60%); the rest is split evenly over earlier topics.
export const TOPIC_ONLY_SIZE = 20;
export const CUMULATIVE_CAP = 60;
export const CHOSEN_TOPIC_SHARE = 0.6;

/** topic is 1-based here. mode: 'only' | 'cum' */
export function quizTotal(topic, mode) {
  return mode === 'only' ? TOPIC_ONLY_SIZE : Math.min(10 + 10 * topic, CUMULATIVE_CAP);
}

/** How many questions come from each topic. Returns [{t (1-based), c}] */
export function quizMix(topic, mode) {
  const T = quizTotal(topic, mode);
  if (mode === 'only' || topic === 1) return [{ t: topic, c: T }];
  const own = Math.round(T * CHOSEN_TOPIC_SHARE);
  const rest = T - own;
  const k = topic - 1;
  const base = Math.floor(rest / k);
  const extra = rest - base * k;
  return Array.from({ length: k }, (_, i) => ({ t: i + 1, c: base + (i < extra ? 1 : 0) })).concat([{ t: topic, c: own }]);
}

export function quizLabel(topic, mode) {
  return mode === 'only' ? 'Topic ' + topic + ' only' : 'Topics 1 to ' + topic;
}

// KNUST class bands for CWA
export function cwaClass(cwa) {
  if (cwa >= 70) return 'First Class';
  if (cwa >= 60) return 'Second Class Upper';
  if (cwa >= 50) return 'Second Class Lower';
  if (cwa >= 40) return 'Pass';
  return 'Below pass';
}

/** Credit-hour weighted average. items: [{score, cr}] */
export function weightedAverage(items) {
  const tot = items.reduce((a, c) => a + c.cr, 0);
  if (!tot) return 0;
  return items.reduce((a, c) => a + c.score * c.cr, 0) / tot;
}

// --- Dates -----------------------------------------------------------------
export function todayISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

export function parseISO(s) {
  return new Date(s + 'T00:00:00');
}

export function daysBetween(a, b) {
  return Math.round((parseISO(b) - parseISO(a)) / 86400000);
}

export function fmtDate(s, opts) {
  return parseISO(s).toLocaleDateString('en-GB', opts || { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Work out the current semester from the calendar.
 * A semester starts at an event of type "Semester" whose title says it begins.
 * "Second"/"2nd" in the title means semester 2, otherwise semester 1.
 */
export function currentSemester(events, today = todayISO()) {
  const starts = events
    .filter((e) => !e.draft && e.type === 'Semester' && /begin|start/i.test(e.title))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  let cur = starts.filter((e) => e.date <= today).pop();
  if (!cur) cur = starts[0];
  if (!cur) return { n: 1, start: today, week: 1 };
  const n = /second|2nd|semester 2/i.test(cur.title) ? 2 : 1;
  const week = Math.max(1, Math.floor(daysBetween(cur.date, today) / 7) + 1);
  return { n, start: cur.date, week: cur.date > today ? 0 : week };
}

/** Week number (1-based) of a date inside a semester that starts at `start`. */
export function weekOf(start, date) {
  return Math.floor(daysBetween(start, date) / 7) + 1;
}

export function relativeDay(date, today = todayISO()) {
  const d = daysBetween(today, date);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d > 1 && d < 7) return 'in ' + d + ' days';
  if (d >= 7 && d < 14) return 'next week';
  if (d >= 14) return 'in ' + Math.round(d / 7) + ' weeks';
  if (d === -1) return 'yesterday';
  return Math.abs(d) + ' days ago';
}

// --- Sign-up validation ------------------------------------------------------
export function signupErrors(s) {
  const e = {};
  const name = (s.name || '').trim();
  if (!name) e.name = 'Enter your full name.';
  else if (name.split(/\s+/).length < 2) e.name = 'Enter your first and last name.';
  const email = (s.email || '').trim();
  if (!email) e.email = 'Enter your email address.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) e.email = 'That email doesn\'t look right.';
  const ph = (s.phone || '').replace(/[\s-]/g, '');
  if (!ph) e.phone = 'Enter your phone number.';
  else if (!/^(0\d{9}|\+233\d{9})$/.test(ph)) e.phone = 'Use 10 digits (024 123 4567) or +233 format.';
  if (!s.college) e.college = 'Choose your college.';
  if (!s.programme) e.programme = 'Choose your programme.';
  if (!s.year) e.year = 'Choose your current year.';
  return e;
}

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
