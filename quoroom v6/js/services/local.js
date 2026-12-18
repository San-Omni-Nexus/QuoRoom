// ===========================================================================
//  QuoRoom DEMO BACKEND  (used when js/config.js has no Supabase address)
// ===========================================================================
//
//  Everything below runs in the browser, so you can try QuoRoom with Live
//  Server and no accounts:
//    - Data lives in localStorage (shared by the student app and the admin
//      side, because both are served from the same address by Live Server).
//    - Uploaded files live in IndexedDB on this computer.
//    - AI question writing, OCR, email codes and phone notifications are
//      SIMULATED. Look for "SIMULATED" below.
//
//  js/services/supabase.js exports the same functions for the real backend.
//  js/services/backend.js picks one of the two.
//
//  Pattern: init() loads everything into a local cache; reads are
//  synchronous from that cache; writes update the cache straight away and
//  return a Promise (so a real network call can slot in).
// ===========================================================================

import { seedDb, defaultCourses, defaultTopics, SIX_YEAR_PROGRAMMES } from './seed.js';
import { quizMix, shuffle, todayISO, daysBetween } from '../core/rules.js';
import { markQuestion, numberBoxes, normText } from '../core/marking.js';
import { AI_ENABLED, EMAIL_CODES } from '../config.js';

const DB_KEY = 'quoroom.db.v1';
const STUDENT_KEY = 'quoroom.student.v1';

export const mode = 'demo';

let db = null;
let student = null;
const listeners = new Set();

const clone = (x) => JSON.parse(JSON.stringify(x));
const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function persist() {
  try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch (e) { console.error('QuoRoom: could not save data', e); }
}
function persistStudent() {
  try { localStorage.setItem(STUDENT_KEY, JSON.stringify(student)); } catch (e) { console.error('QuoRoom: could not save your progress', e); }
}
function emit() { listeners.forEach((fn) => fn()); }

function freshStudent() {
  return { user: null, pending: null, attempts: {}, results: [], sets: {}, seen: {}, reported: {}, reminders: [], remindOn: true, notified: {}, installSeen: false,
    mistakes: {}, badges: {}, days: {}, plan: null, rulesOk: false, mutes: [], ban: null };
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------
export async function init() {
  try { db = JSON.parse(localStorage.getItem(DB_KEY)); } catch (e) { db = null; }
  if (!db || db.version !== 1) { db = seedDb(); persist(); }
  try { student = JSON.parse(localStorage.getItem(STUDENT_KEY)); } catch (e) { student = null; }
  if (!student) { student = freshStudent(); persistStudent(); }
  student = Object.assign(freshStudent(), student);

  // Changes made in another tab (e.g. admin approves questions) show up here.
  window.addEventListener('storage', (ev) => {
    if (ev.key === DB_KEY && ev.newValue) { db = JSON.parse(ev.newValue); emit(); }
    if (ev.key === STUDENT_KEY && ev.newValue) { student = JSON.parse(ev.newValue); emit(); }
  });
}

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** Wipe everything back to the sample data (admin "Reset sample data"). */
export async function resetAll() {
  db = seedDb(); persist();
  student = freshStudent(); persistStudent();
  await files.clear();
  emit();
}

// ---------------------------------------------------------------------------
// Colleges, programmes, courses, topics
// ---------------------------------------------------------------------------
export const getColleges = () => db.colleges;
export const getCollege = (id) => db.colleges.find((c) => c.id === id) || null;
export const collegeOfProgramme = (prog) => db.colleges.find((c) => c.progs.includes(prog)) || null;

export function addProgramme(collegeId, name) {
  db.colleges = db.colleges.map((c) => (c.id === collegeId && !c.progs.includes(name) ? Object.assign({}, c, { progs: c.progs.concat([name]) }) : c));
  persist(); return Promise.resolve();
}

export function programmeLength(prog) {
  return db.progLen[prog] || (SIX_YEAR_PROGRAMMES.includes(prog) ? 6 : 4);
}
export function setProgrammeLength(prog, years) {
  db.progLen[prog] = years; persist(); return Promise.resolve();
}

/** Courses for a programme/year, highest credit hours first. */
export function getCourses(prog, year) {
  const list = db.courses[prog + '|' + year] || defaultCourses(prog, year);
  return list.slice().sort((a, b) => b.cr - a.cr || a.name.localeCompare(b.name));
}
/** True while a programme/year still shows placeholder courses (no credit-hour sheet loaded). */
export const isSampleCourses = (prog, year) => !db.courses[prog + '|' + year];
export function setCourses(prog, year, list) {
  db.courses[prog + '|' + year] = list; persist(); return Promise.resolve();
}
export function findCourse(courseId) {
  for (const k of Object.keys(db.courses)) {
    const c = db.courses[k].find((x) => x.id === courseId);
    if (c) return c;
  }
  const [prog, year] = courseId.split('|');
  return defaultCourses(prog, +year).find((c) => c.id === courseId) || null;
}

export const getTopics = (courseId) => db.topics[courseId] || defaultTopics();
export function setTopics(courseId, list) { db.topics[courseId] = list; persist(); return Promise.resolve(); }

// ---------------------------------------------------------------------------
// Files (slides, reference material, past questions)
// ---------------------------------------------------------------------------
const files = {
  _db: null,
  open() {
    if (this._db) return this._db;
    this._db = new Promise((resolve, reject) => {
      const r = indexedDB.open('quoroom-files', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return this._db;
  },
  async put(id, blob) {
    const d = await this.open();
    return new Promise((res, rej) => { const t = d.transaction('files', 'readwrite'); t.objectStore('files').put(blob, id); t.oncomplete = res; t.onerror = () => rej(t.error); });
  },
  async get(id) {
    const d = await this.open();
    return new Promise((res, rej) => { const r = d.transaction('files').objectStore('files').get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => rej(r.error); });
  },
  async del(id) {
    const d = await this.open();
    return new Promise((res) => { const t = d.transaction('files', 'readwrite'); t.objectStore('files').delete(id); t.oncomplete = res; t.onerror = res; });
  },
  async clear() {
    try { const d = await this.open(); return new Promise((res) => { const t = d.transaction('files', 'readwrite'); t.objectStore('files').clear(); t.oncomplete = res; t.onerror = res; }); } catch (e) { /* no IndexedDB */ }
  }
};

export const getUploads = (courseId) => db.uploads.filter((u) => !courseId || u.courseId === courseId);

/** Slides students can see for one topic (0-based). */
export const slidesForTopic = (courseId, topicIdx) => db.uploads.filter((u) => u.courseId === courseId && u.kind === 'Slides' && u.topics.includes(topicIdx));

export async function addUpload({ courseId, kind, name, topics, scanned, file }) {
  const up = { id: uid('u'), courseId, kind, name, topics: topics.slice().sort((a, b) => a - b), status: scanned ? 'ocr' : 'reading', hasFile: !!file, size: file ? file.size : 0, type: file ? file.type : '' };
  if (file) { try { await files.put(up.id, file); } catch (e) { up.hasFile = false; console.warn('QuoRoom: file not stored', e); } }
  db.uploads = db.uploads.concat([up]); persist(); emit();
  // SIMULATED text extraction / OCR. A real backend reads the file here.
  if (AI_ENABLED) AI.processUpload(up, scanned).then((status) => updateUpload(up.id, { status }));
  else updateUpload(up.id, { status: 'ready', notes: 'Saved. AI reading is off, so students can open it but no questions are written from it.' });
  return up;
}
export function updateUpload(id, patch) {
  db.uploads = db.uploads.map((u) => (u.id === id ? Object.assign({}, u, patch) : u)); persist(); emit(); return Promise.resolve();
}
export async function removeUpload(id) {
  db.uploads = db.uploads.filter((u) => u.id !== id); persist(); await files.del(id); emit();
}
/** Returns a blob URL for an uploaded file, or null if the file isn't stored on this device. */
export async function fileUrl(id) {
  const blob = await files.get(id).catch(() => null);
  return blob ? URL.createObjectURL(blob) : null;
}

// ---------------------------------------------------------------------------
// Questions, review queue and student reports
// ---------------------------------------------------------------------------
export const getSettings = () => db.settings;
export function setSettings(patch) { db.settings = Object.assign({}, db.settings, patch); persist(); return Promise.resolve(); }

export const getQuestion = (id) => db.questions.find((q) => q.id === id) || null;
export const questionsFor = (courseId) => db.questions.filter((q) => q.courseId === courseId);

/** Can this question be served in quizzes right now? */
function servable(q) {
  const s = db.settings;
  if (q.state !== 'approved') return false;
  return !(s.autoHide && q.reportOpen && q.openReports >= s.hideAfterReports);
}

/** Approved questions per topic for a course (the "pool"). */
export function poolCounts(courseId) {
  const n = getTopics(courseId).length;
  const out = Array(n).fill(0);
  db.questions.forEach((q) => { if (q.courseId === courseId && q.state === 'approved' && q.topic < n) out[q.topic]++; });
  return out;
}

/** Items for one review tab: 'pending' | 'reported' | 'approved' | 'removed' */
export function reviewList(tab) {
  const f = {
    pending: (q) => q.state === 'pending' && !q.reportOpen,
    reported: (q) => q.reportOpen,
    approved: (q) => q.state === 'approved' && !q.reportOpen,
    removed: (q) => q.state === 'removed'
  }[tab];
  return db.questions.filter(f).sort((a, b) => b.createdAt - a.createdAt);
}

function patchQ(id, patch) {
  db.questions = db.questions.map((q) => (q.id === id ? Object.assign({}, q, patch) : q));
}

/**
 * Admin review actions.
 *   approve  - pending draft goes live
 *   keep     - reported question checked and correct
 *   save     - edited (and approved). If the answer changed on a question students
 *              already answered, it is dropped from those earlier scores.
 *   remove   - taken out of quizzes, and dropped from every score it counted in
 *   undo     - back to waiting
 * Returns { recalculated: boolean }
 */
export function review(id, action, edits) {
  const q = getQuestion(id);
  if (!q) return Promise.resolve({ recalculated: false });
  const now = Date.now();
  let recalculated = false;
  const resolved = { reportOpen: false, openReports: 0 };
  if (action === 'approve') patchQ(id, Object.assign({ state: 'approved' }, resolved));
  if (action === 'keep') patchQ(id, Object.assign({ state: 'approved', live: false }, resolved));
  if (action === 'save') {
    const wasServed = q.state === 'approved' || q.state === 'live';
    const answerChanged = edits.ans !== q.ans;
    if (q.kind === 'fill' || q.kind === 'case') {
      // Typed answers: scores are re-marked against the new answers (demo marks on the fly).
      patchQ(id, Object.assign({ state: 'approved', live: false, q: edits.q || q.q, why: edits.why != null ? edits.why : q.why },
        q.kind === 'fill' ? { blanks: edits.blanks } : { parts: edits.parts }, resolved));
      recalculated = wasServed && student.results.some((r) => r.qids.includes(id));
    } else {
      const p = Object.assign({ state: 'approved', live: false, q: edits.q, opts: edits.opts, ans: edits.ans, why: edits.why }, resolved);
      if (wasServed && answerChanged) { p.correctedAt = now; recalculated = true; }
      patchQ(id, p);
    }
  }
  if (action === 'remove') {
    recalculated = q.state === 'approved' || q.state === 'live';
    patchQ(id, Object.assign({ state: 'removed', removedAt: now }, resolved));
  }
  if (action === 'undo') patchQ(id, { state: 'pending', removedAt: null });
  persist(); emit();
  return Promise.resolve({ recalculated });
}

export function approveAllPending() {
  db.questions = db.questions.map((q) => (q.state === 'pending' && !q.reportOpen ? Object.assign({}, q, { state: 'approved' }) : q));
  persist(); emit(); return Promise.resolve();
}

/** Admin: draft new questions for one topic (0-based). fileIds: uploads to read from. */
export async function generateQuestions({ courseId, topic, fileIds, count, style, difficulty, onProgress }) {
  const files = db.uploads.filter((u) => fileIds.includes(u.id)).map((u) => u.name);
  if (onProgress) onProgress(0, count);
  const drafts = await AI.generateDrafts({ courseId, topic, topicName: getTopics(courseId)[topic] || 'Topic ' + (topic + 1), files, count, style, difficulty });
  db.questions = drafts.concat(db.questions); persist(); emit();
  if (onProgress) onProgress(count, count);
  return { inserted: drafts.length };
}

/** Admin: add questions from an imported file. rows from parseQuestionFile (mcq, fill or case; topic is 1-based). */
export async function importQuestions(courseId, rows, { review } = {}) {
  const now = Date.now();
  const list = rows.map((r, k) => ({ id: uid('i'), courseId, topic: r.topic - 1, kind: r.kind || 'mcq', q: r.q, opts: r.opts || [], ans: r.ans || 0, blanks: r.blanks || null, parts: r.parts || null, why: r.why || '', src: r.src || 'Imported',
    state: review ? 'pending' : 'approved', live: false, reports: 0, openReports: 0, reasons: {}, reportOpen: false, createdAt: now + k, correctedAt: null, removedAt: null }));
  db.questions = list.concat(db.questions); persist(); emit();
  return { inserted: list.length };
}

/** Admin: wrong typed answers for a fill-in or case question, most common first. [{part, box, text, n}] */
export async function typedAnswers(id) {
  const q = getQuestion(id);
  if (!q || q.kind === 'mcq') return [];
  const seen = new Map();
  const add = (part, box, text) => {
    const k = part + '|' + box + '|' + normText(text);
    if (!normText(text)) return;
    const e = seen.get(k) || { part, box, text: String(text).trim(), n: 0 }; e.n++; seen.set(k, e);
  };
  student.results.forEach((r) => r.qids.forEach((qid, i) => {
    if (qid !== id) return;
    const m = markQuestion(q, r.answers[i]);
    if (q.kind === 'fill') m.detail.forEach((ok, b) => { if (!ok) add(null, b, (r.answers[i] || [])[b]); });
    else m.detail.forEach((ok, p) => { if (Array.isArray(ok)) ok.forEach((o, b) => { if (!o) add(p, b, ((r.answers[i] || [])[p] || [])[b]); }); });
  }));
  return Array.from(seen.values()).sort((a, b) => b.n - a.n).slice(0, 40);
}

/** A student reports a question. Goes straight to the admin "Reported by students" tab. */
export function reportQuestion(id, reason) {
  const q = getQuestion(id);
  if (!q || student.reported[id]) return Promise.resolve();
  const reasons = Object.assign({}, q.reasons);
  reasons[reason] = (reasons[reason] || 0) + 1;
  patchQ(id, { reports: (q.reports || 0) + 1, openReports: (q.openReports || 0) + 1, reportOpen: true, reasons });
  student.reported[id] = reason;
  persist(); persistStudent(); emit();
  return Promise.resolve();
}

// ---------------------------------------------------------------------------
// Calendar, timetable, announcements, team
// ---------------------------------------------------------------------------
export const getEvents = () => db.events.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
export function addEvent(ev) { db.events = db.events.concat([Object.assign({ id: uid('e') }, ev)]); persist(); emit(); return Promise.resolve(); }
export function updateEvent(id, patch) { db.events = db.events.map((e) => (e.id === id ? Object.assign({}, e, patch) : e)); persist(); emit(); return Promise.resolve(); }
export function removeEvent(id) { db.events = db.events.filter((e) => e.id !== id); persist(); emit(); return Promise.resolve(); }

export const getTimetable = (prog, year) => db.timetable[prog + '|' + year] || null;
export function setTimetable(prog, year, slots) { db.timetable[prog + '|' + year] = slots; persist(); emit(); return Promise.resolve(); }

export const getAnnouncements = () => db.announcements.slice().sort((a, b) => b.at - a.at);
export async function sendAnnouncement(a) {
  const item = Object.assign({ id: uid('a'), at: Date.now() }, a);
  db.announcements = [item].concat(db.announcements); persist(); emit();
  if (a.push) await Notify.push(item);
  return item;
}

/** Admin: read an academic calendar file into draft events. Returns how many were found. */
export async function readCalendar(file) {
  const drafts = await AI.readCalendar(file);
  for (const d of drafts) await addEvent(d);
  return drafts.length;
}

export const getTeam = () => db.team.map((m, i) => Object.assign({ key: String(i), self: i === 0 }, m));
export function inviteAdmin({ email, role, scope }) {
  db.team = db.team.concat([{ name: email + ' (invited)', email, role, scope, invited: true }]); persist(); emit(); return Promise.resolve();
}
export function removeTeamMember(key) { db.team = db.team.filter((_, k) => String(k) !== key); persist(); emit(); return Promise.resolve(); }

// ---------------------------------------------------------------------------
// Student account (sign-up + email code)
// ---------------------------------------------------------------------------
export const getStudent = () => student;
export function saveStudent() { persistStudent(); }

/** Step 1 of sign-up: keep the details and email a 6-digit code. */
export async function startSignup(profile) {
  if (!EMAIL_CODES) {
    const { password, ...rest } = profile;
    student.user = Object.assign({}, rest, { verified: true, joinedAt: Date.now() }); student.pending = null;
    persistStudent(); emit();
    return { sent: false, signedIn: true };
  }
  const code = String(Math.floor(100000 + Math.random() * 900000));
  student.pending = { profile, email: profile.email, code, expires: Date.now() + 10 * 60 * 1000 };
  persistStudent();
  const res = await Email.sendCode(profile.email, code);
  return res; // { sent: boolean, devCode?: string }
}

/** Returning student on a new device. Demo accounts only live on this device. */
export async function startSignIn() {
  return { sent: false, error: 'In demo mode accounts are kept on this device only. Sign up again to try the app.' };
}

/** Step 2: check the code. */
export async function verifyCode(code) {
  const p = student.pending;
  if (!p) return { ok: false, error: 'Start again from the sign-up form.' };
  if (Date.now() > p.expires) return { ok: false, error: 'That code has expired. Tap Resend code.' };
  if (code !== p.code) return { ok: false, error: 'That code doesn\'t match. Check the latest email.' };
  student.user = Object.assign({}, p.profile, { verified: true, joinedAt: Date.now() });
  student.pending = null;
  persistStudent();
  return { ok: true };
}

export function resendCode() {
  if (!student.pending) return Promise.resolve({ sent: false });
  return startSignup(student.pending.profile);
}

export function cancelPending() { const p = student.pending; student.pending = null; persistStudent(); return p; }

/** Signed in but no profile yet (only happens with the real backend). */
export const needsProfile = () => false;
export async function completeProfile() { return { ok: true }; }

export async function updateUser(patch) { student.user = Object.assign({}, student.user, patch); persistStudent(); }

export async function signOut() { student = freshStudent(); persistStudent(); emit(); }

// ---------------------------------------------------------------------------
// Admin sign-in (demo: everyone on this computer is the owner)
// ---------------------------------------------------------------------------
export const adminState = () => ({ signedIn: true, role: 'owner', scope: 'Everything', name: 'San', demo: true });
export async function adminStartSignIn() { return { sent: true }; }
export async function adminVerify() { return { ok: true, role: 'owner' }; }
export async function adminClaim() { return { ok: true, role: 'owner' }; }
export async function adminSignOut() {}
export async function adminStats() { return null; }

// ---------------------------------------------------------------------------
// Practice quizzes
// ---------------------------------------------------------------------------
const attemptKey = (courseId, topic, mode) => courseId + '#' + topic + '#' + mode;

/** Paused attempt summary { id, q, total } or null. */
export function getAttempt(courseId, topic, mode) {
  const a = student.attempts[attemptKey(courseId, topic, mode)];
  return a ? { id: a.key, q: a.q, total: a.qids.length } : null;
}

// What the quiz screen gets: no answers (same shape as the real backend).
function forStudent(q) {
  const base = { id: q.id, topic: q.topic, q: q.q };
  if (q.kind === 'fill') return { ...base, kind: 'fill', nums: numberBoxes(q.blanks) };
  if (q.kind === 'case') return { ...base, kind: 'case', parts: q.parts.map((p) => (p.kind === 'fill' ? { kind: 'fill', q: p.q, nums: numberBoxes(p.blanks) } : { kind: 'mcq', q: p.q, opts: p.opts })) };
  return { ...base, kind: 'mcq', opts: q.opts };
}
function withQuestions(a, fresh) {
  const questions = a.qids.map((id) => getQuestion(id)).map((q, i) => (q ? forStudent(q) : { id: a.qids[i], topic: 0, kind: 'mcq', q: 'This question was removed. Pick any option to move on.', opts: ['A', 'B', 'C', 'D'] }));
  return { id: a.key, key: a.key, courseId: a.courseId, topic: a.topic, mode: a.mode, set: a.set, qids: a.qids, answers: JSON.parse(JSON.stringify(a.answers)), q: a.q, deadline: a.deadline || null, fresh, questions };
}

/**
 * Build a fresh question set. Unseen approved questions first; when a student
 * has seen them all, new live questions are written on the spot (unreviewed).
 * topic is 1-based.
 */
export async function startQuiz(courseId, topic, mode, opts = {}) {
  const key = attemptKey(courseId, topic, mode);
  const seen = new Set(student.seen[courseId] || []);
  const qids = [];
  for (const { t, c } of quizMix(topic, mode)) {
    const fresh = shuffle(db.questions.filter((q) => q.courseId === courseId && q.topic === t - 1 && servable(q) && !seen.has(q.id))).slice(0, c);
    fresh.forEach((q) => qids.push(q.id));
    if (fresh.length < c && !AI_ENABLED) {
      // AI off: reuse questions this student has seen before, then accept a shorter set.
      const again = shuffle(db.questions.filter((q) => q.courseId === courseId && q.topic === t - 1 && servable(q) && !qids.includes(q.id))).slice(0, c - fresh.length);
      again.forEach((q) => qids.push(q.id));
      continue;
    }
    if (fresh.length < c) {
      if (opts.onStatus) opts.onStatus('Writing new questions for Topic ' + t + '…');
      const live = await AI.liveQuestions({ courseId, topic: t - 1, topicName: getTopics(courseId)[t - 1] || 'Topic ' + t, count: c - fresh.length });
      db.questions = db.questions.concat(live);
      live.forEach((q) => qids.push(q.id));
    }
  }
  if (!qids.length) throw new Error('No questions for this topic yet. Check back soon.');
  student.seen[courseId] = Array.from(new Set([...seen, ...qids]));
  student.sets[key] = (student.sets[key] || 0) + 1;
  const attempt = { key, courseId, topic, mode, qids, answers: Array(qids.length).fill(null), q: 0, set: student.sets[key], startedAt: Date.now() };
  student.attempts[key] = attempt;
  persist(); persistStudent();
  return withQuestions(attempt, true);
}

/** Continue a paused attempt. */
export async function resumeQuiz(courseId, topic, mode) {
  const a = student.attempts[attemptKey(courseId, topic, mode)];
  return a ? withQuestions(a, false) : null;
}

/** Start the countdown for a fresh attempt. Returns the end time (ms). */
export async function setDeadline(attempt, seconds) {
  const a = student.attempts[attempt.key];
  const t = Date.now() + seconds * 1000;
  if (a) { a.deadline = t; persistStudent(); }
  return t;
}

export function saveAttempt(attempt) {
  const a = student.attempts[attempt.key];
  if (!a) return;
  a.answers = JSON.parse(JSON.stringify(attempt.answers)); a.q = attempt.q;
  persistStudent();
}

export async function finishAttempt(attempt, opts = {}) {
  const stored = student.attempts[attempt.key] || {};
  const correct = attempt.qids.map((id, i) => { const m = markQuestion(getQuestion(id), attempt.answers[i]); return m.got >= m.out; });
  const result = { id: uid('r'), courseId: attempt.courseId, topic: attempt.topic, mode: attempt.mode, qids: attempt.qids, answers: JSON.parse(JSON.stringify(attempt.answers)), correct, set: attempt.set,
    finishedAt: Date.now(), startedAt: stored.startedAt || attempt.startedAt || Date.now(), deadline: stored.deadline || attempt.deadline || null,
    answeredAt: opts.answeredAt || null, challenge: attempt.challenge || null };
  student.results = student.results.concat([result]);
  delete student.attempts[attempt.key];
  noteMistakes(result);
  const badges = awardAttempt(result);
  persistStudent(); emit();
  return { ...reviewOf(result), id: result.id, challenge: result.challenge, badges, streak: streakOf() };
}

// Typed-answer questions are re-marked when edited, so only removal drops them.
const isDropped = (q, r) => !q || q.state === 'removed' || ((q.kind || 'mcq') === 'mcq' && q.correctedAt && q.correctedAt > r.finishedAt);

/** Score plus answer-by-answer review, the same shape the real backend returns. */
function reviewOf(r) {
  const s = scoreOf(r);
  const items = r.qids.map((id, i) => {
    const q = getQuestion(id);
    const m = q ? markQuestion(q, r.answers[i]) : { got: 0, out: 1, detail: null };
    return { id, kind: q ? q.kind || 'mcq' : 'mcq', q: q ? q.q : 'Question deleted', opts: q ? q.opts : [], ans: q ? q.ans : 0, blanks: q ? q.blanks : null, parts: q ? q.parts : null,
      why: q ? q.why : '', yours: r.answers[i], correct: m.got >= m.out, got: m.got, out: m.out, detail: m.detail, dropped: isDropped(q, r) };
  });
  return { id: r.id, courseId: r.courseId, topic: r.topic, mode: r.mode, set: r.set, pct: s.pct, right: s.right, total: s.total, questions: s.questions, dropped: s.dropped, items };
}

/**
 * Score for a finished attempt, as a %. Questions that were removed, or whose
 * answer was corrected after the attempt, are dropped from the count.
 */
function scoreOf(result) {
  let total = 0, right = 0, questions = 0;
  result.qids.forEach((id, i) => {
    const q = getQuestion(id);
    if (isDropped(q, result)) return;
    const m = markQuestion(q, result.answers[i]);
    questions++; total += m.out; right += m.got;
  });
  return total ? { pct: Math.round(right / total * 100), right, total, questions, dropped: result.qids.length - questions } : { pct: null, right: 0, total: 0, questions: 0, dropped: result.qids.length };
}

export function bestScore(courseId, topic, mode) {
  const s = student.results.filter((r) => r.courseId === courseId && r.topic === topic && r.mode === mode).map((r) => scoreOf(r).pct).filter((p) => p != null);
  return s.length ? Math.max(...s) : null;
}

/** A course's score for the CWA Predictor: best practice-test score in that course. */
export function courseScore(courseId) {
  const s = student.results.filter((r) => r.courseId === courseId).map((r) => scoreOf(r).pct).filter((p) => p != null);
  return s.length ? Math.max(...s) : null;
}

export const quizzesFinished = () => student.results.length;
export const hasReported = (qid) => !!student.reported[qid];

// ===========================================================================
//  v6: Mistake Notebook, badges and streaks, CWA plan, Study Rooms, live
//  quizzes, "Want to try too?" links, room reports. Same shapes as the real
//  backend (supabase.js). Other people in rooms are SIMULATED here.
// ===========================================================================
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return todayISO(d); };
const isoOf = (ms) => todayISO(new Date(ms));

// ---------- Badges and streak ----------
function award(id, repeat) {
  const b = student.badges[id];
  if (b && !repeat) return false;
  student.badges[id] = b ? { ...b, count: b.count + 1, last: new Date().toISOString() } : { count: 1, first: new Date().toISOString(), last: new Date().toISOString() };
  return true;
}
function streakOf() {
  const days = Object.keys(student.days).sort();
  const today = todayISO();
  if (!days.length) return { current: 0, best: 0, rest: 0, today: false };
  let cur = 0, best = 0, rest = 0, run = 0;
  for (let d = days[0]; d <= today; d = addDays(d, 1)) {
    if (student.days[d]) { cur++; run++; if (run % 7 === 0) rest = Math.min(rest + 1, 2); }
    else if (d < today) { if (cur > 0 && rest > 0) rest--; else { cur = 0; run = 0; rest = 0; } }
    best = Math.max(best, cur);
  }
  return { current: cur, best, rest, today: !!student.days[today] };
}
function activity(day) {
  const d = day > todayISO() ? todayISO() : day;
  student.days[d] = (student.days[d] || 0) + 1;
  const s = streakOf(), out = [];
  [3, 7, 14, 30, 100].forEach((t) => { if (s.current >= t && award('streak' + t, false)) out.push('streak' + t); });
  return out;
}
function awardAttempt(r) {
  const out = [];
  const s = scoreOf(r), pct = s.pct, nq = r.qids.length;
  if (pct == null) return out;
  if (nq >= 20) {
    const b = pct === 100 ? 'perfect' : pct >= 90 ? 'gold' : pct >= 80 ? 'silver' : pct >= 70 ? 'bronze' : null;
    if (b) { award(b, true); out.push(b); }
  }
  if (r.deadline && !r.answeredAt && pct >= 70) {
    const allowed = r.deadline - r.startedAt, took = r.finishedAt - r.startedAt;
    const b = took <= allowed / 3 ? 'lightning' : took <= allowed / 2 ? 'quick' : null;
    if (b) { award(b, true); out.push(b); }
  }
  const prev = student.results.filter((x) => x !== r && x.courseId === r.courseId && x.topic === r.topic && x.mode === r.mode).pop();
  if (prev) {
    const p = scoreOf(prev).pct;
    if (p != null && pct - p >= 10) { award('climber', true); out.push('climber'); }
    if (p != null && p < 50 && pct >= 70) { award('comeback', true); out.push('comeback'); }
  }
  if (pct >= 80) {
    const n = getTopics(r.courseId).length;
    const all = n > 0 && Array.from({ length: n }, (_, i) => i + 1).every((t) => student.results.some((x) => x.courseId === r.courseId && x.topic === t && (scoreOf(x).pct || 0) >= 80));
    if (all && award('master:' + r.courseId, false)) out.push('master');
  }
  if (nq >= 10) {
    const when = r.answeredAt && Date.now() - r.answeredAt < 48 * 3600e3 ? r.answeredAt : r.finishedAt;
    out.push(...activity(isoOf(when)));
  }
  return out;
}
export function getProgress() {
  const today = todayISO();
  return {
    streak: streakOf(),
    badges: Object.keys(student.badges).map((id) => ({ id, ...student.badges[id] })),
    days: Object.keys(student.days).filter((d) => daysBetween(d, today) < 35).sort()
  };
}
export async function refreshProgress() { return getProgress(); }

// ---------- Mistake Notebook ----------
function noteMistakes(r, due) {
  r.qids.forEach((id, i) => {
    const q = getQuestion(id);
    if (!q || q.state === 'removed') return;
    const m = markQuestion(q, r.answers[i]);
    if (m.got >= m.out) return;
    const old = student.mistakes[id];
    student.mistakes[id] = {
      ...(old || { tag: null, note: null, created: Date.now() }),
      courseId: q.courseId, wrong: old ? old.wrong + 1 : 1, rights: 0, lastRight: null,
      due: due || addDays(todayISO(), 1), status: old ? 'learning' : 'new', yours: r.answers[i], at: Date.now()
    };
  });
}
export function getMistakes() {
  return Object.keys(student.mistakes).map((id) => {
    const m = student.mistakes[id], q = getQuestion(id);
    if (!q || q.state === 'removed') return null;
    return { id, courseId: m.courseId, topic: q.topic, kind: q.kind || 'mcq', q: q.q, opts: q.opts, ans: q.ans, blanks: q.blanks || null, parts: q.parts || null, why: q.why,
      yours: m.yours, wrong: m.wrong, rights: m.rights, due: m.due, status: m.status, tag: m.tag, note: m.note, at: m.at };
  }).filter(Boolean).sort((a, b) => (a.due || '9') < (b.due || '9') ? -1 : (a.due || '9') > (b.due || '9') ? 1 : b.at - a.at);
}
export async function refreshMistakes() { return getMistakes(); }
export async function setMistake(id, tag, note) {
  const m = student.mistakes[id]; if (!m) return;
  m.tag = ['unknown', 'careless', 'misread'].includes(tag) ? tag : null;
  m.note = (note || '').trim().slice(0, 500) || null;
  persistStudent();
}
export async function drillFinish(results) {
  const today = todayISO(); let newly = 0, n = 0; const out = [];
  results.forEach(({ id, right }) => {
    const m = student.mistakes[id]; if (!m) return; n++;
    if (right) {
      if (m.status !== 'mastered' && (!m.lastRight || m.lastRight < today)) {
        m.rights++; m.lastRight = today;
        if (m.rights >= 2) { m.status = 'mastered'; m.due = null; newly++; } else { m.status = 'learning'; m.due = addDays(today, 3); }
      }
    } else Object.assign(m, { wrong: m.wrong + 1, rights: 0, lastRight: null, due: addDays(today, 1), status: 'learning' });
  });
  const mastered = Object.values(student.mistakes).filter((m) => m.status === 'mastered').length;
  if (mastered >= 25 && award('slayer', false)) out.push('slayer');
  const dueLeft = Object.values(student.mistakes).some((m) => m.due && m.due <= today);
  if (n >= 3 || (n > 0 && !dueLeft)) out.push(...activity(today));
  persistStudent(); emit();
  return { badges: out, mastered: newly };
}

// ---------- CWA Planner ----------
export const getPlan = () => student.plan;
export async function savePlan(plan) { student.plan = plan; persistStudent(); }

// ---------- Study Rooms (SIMULATED classmates) ----------
const ME = 'me';
const BOTS = [{ id: 'b1', name: 'Kofi Boateng' }, { id: 'b2', name: 'Efua Asante' }, { id: 'b3', name: 'Kwame Owusu' }];
const LINES = ['Has anyone finished the Topic 2 slides?', 'The past questions for this course are tough', 'Who is up for a live quiz tonight?', 'Thanks, that helped!', 'I keep mixing up the formulas in Topic 3'];
function roomsDb() {
  if (!db.rooms) db.rooms = { list: [], messages: {}, members: {}, live: {}, reports: [], challenges: {} };
  return db.rooms;
}
function ensureLounge() {
  const R = roomsDb(), u = student.user;
  const key = u.programme + '|' + u.year;
  let l = R.list.find((r) => r.kind === 'lounge' && r.key === key);
  if (!l) {
    l = { id: uid('room'), kind: 'lounge', key, programme: u.programme, name: u.programme.slice(0, 30) + ' Y' + u.year + ' lounge', open: true, created: Date.now() };
    R.list.push(l);
    R.members[l.id] = BOTS.map((b) => ({ id: b.id, name: b.name, role: 'member' }));
    R.messages[l.id] = BOTS.map((b, i) => ({ id: uid('m'), userId: b.id, name: b.name, body: LINES[i], kind: 'text', at: Date.now() - (3 - i) * 3600e3 }));
    const g = { id: uid('room'), kind: 'group', programme: u.programme, name: 'Past questions crew', about: 'We go through past questions together', open: true, code: 'PQC7K2', owner: 'b2', created: Date.now() - 86400e3 };
    R.list.push(g);
    R.members[g.id] = [{ id: 'b2', name: 'Efua Asante', role: 'owner' }, { id: 'b3', name: 'Kwame Owusu', role: 'member' }];
    R.messages[g.id] = [{ id: uid('m'), userId: null, name: 'QuoRoom', body: 'Efua started the group.', kind: 'system', at: Date.now() - 86400e3 }];
  }
  const mem = R.members[l.id];
  if (!mem.some((m) => m.id === ME)) mem.push({ id: ME, name: u.name, role: 'member', lastRead: Date.now() - 4 * 3600e3 });
  return l;
}
const myMember = (roomId) => (roomsDb().members[roomId] || []).find((m) => m.id === ME);
const MONTH = 30 * 86400e3;
function roomJson(r) {
  const R = roomsDb(), mem = R.members[r.id] || [], me = myMember(r.id);
  const msgs = (R.messages[r.id] || []).filter((m) => Date.now() - m.at < MONTH);
  const last = msgs[msgs.length - 1];
  const live = Object.values(R.live).filter((l) => l.roomId === r.id && l.status !== 'done').pop();
  return { id: r.id, kind: r.kind, name: r.name, about: r.about || null, open: r.open, code: me ? r.code || null : null, courseId: r.courseId || null,
    owner: r.owner === ME, members: mem.length, member: !!me,
    unread: me ? msgs.filter((m) => m.at > (me.lastRead || 0) && m.userId !== ME).length : 0,
    last: last ? { name: last.name, body: last.deleted ? 'Message removed' : last.body.slice(0, 80), at: new Date(last.at).toISOString() } : null,
    live: live ? { id: live.id, label: live.label, status: live.status } : null };
}
export const myUserId = () => (student.user ? ME : null);
export const startedOffline = () => false;
export async function reconnect() {}
export async function roomsHome() {
  const R = roomsDb(), l = ensureLounge();
  Object.keys(R.messages).forEach((k) => { R.messages[k] = R.messages[k].filter((m) => Date.now() - m.at < MONTH); });
  persist();
  return {
    rulesOk: !!student.rulesOk, banned: student.ban && (!student.ban.until || student.ban.until > Date.now()) ? student.ban : null,
    lounge: roomJson(l),
    mine: R.list.filter((r) => r.kind === 'group' && myMember(r.id)).map(roomJson),
    open: R.list.filter((r) => r.kind === 'group' && r.open && r.programme === student.user.programme && !myMember(r.id) && (R.members[r.id] || []).length < 30).map(roomJson),
    mutes: student.mutes
  };
}
export async function acceptRoomRules() { student.rulesOk = true; persistStudent(); }
export async function createRoom({ name, open, about, courseId }) {
  const R = roomsDb();
  if ((name || '').trim().length < 2) throw new Error('Give the group a name.');
  if (R.list.filter((r) => r.owner === ME && r.kind === 'group').length >= 5) throw new Error('You can run up to 5 groups. Close one first.');
  const code = Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
  const r = { id: uid('room'), kind: 'group', programme: student.user.programme, name: name.trim().slice(0, 40), about: (about || '').trim().slice(0, 140) || null, open: open !== false, code, owner: ME, courseId: courseId || null, created: Date.now() };
  R.list.push(r);
  R.members[r.id] = [{ id: ME, name: student.user.name, role: 'owner', lastRead: Date.now() }];
  R.messages[r.id] = [{ id: uid('m'), userId: null, name: 'QuoRoom', body: student.user.name.split(' ')[0] + ' started the group.', kind: 'system', at: Date.now() }];
  persist(); return roomJson(r);
}
export async function joinRoom({ id, code }) {
  const R = roomsDb();
  const r = code ? R.list.find((x) => x.kind === 'group' && x.code === String(code).trim().toUpperCase()) : R.list.find((x) => x.id === id && x.kind === 'group' && x.open);
  if (!r) throw new Error(code ? 'No group has that code. Check it and try again.' : 'That group is private. Ask a member for its code.');
  if (!myMember(r.id)) {
    if (R.members[r.id].length >= 30) throw new Error('That group is full (30 people).');
    R.members[r.id].push({ id: ME, name: student.user.name, role: 'member', lastRead: Date.now() });
    R.messages[r.id].push({ id: uid('m'), userId: null, name: 'QuoRoom', body: student.user.name.split(' ')[0] + ' joined.', kind: 'system', at: Date.now() });
    persist();
  }
  return roomJson(r);
}
export async function leaveRoom(id) {
  const R = roomsDb(), r = R.list.find((x) => x.id === id);
  if (!r || r.kind !== 'group') throw new Error('You can\'t leave your lounge.');
  R.members[id] = R.members[id].filter((m) => m.id !== ME);
  if (r.owner === ME) {
    if (!R.members[id].length) { R.list = R.list.filter((x) => x.id !== id); persist(); return; }
    r.owner = R.members[id][0].id; R.members[id][0].role = 'owner';
  }
  R.messages[id].push({ id: uid('m'), userId: null, name: 'QuoRoom', body: student.user.name.split(' ')[0] + ' left.', kind: 'system', at: Date.now() });
  persist();
}
export async function removeFromRoom(id, userId) {
  const R = roomsDb(), r = R.list.find((x) => x.id === id);
  if (!r || r.owner !== ME) throw new Error('Only the group owner can remove people.');
  const who = R.members[id].find((m) => m.id === userId);
  R.members[id] = R.members[id].filter((m) => m.id !== userId);
  if (who) R.messages[id].push({ id: uid('m'), userId: null, name: 'QuoRoom', body: who.name.split(' ')[0] + ' was removed by the group owner.', kind: 'system', at: Date.now() });
  persist();
}
export async function roomMembers(id) {
  return (roomsDb().members[id] || []).map((m) => ({ id: m.id, name: m.name, role: m.role, me: m.id === ME }));
}
const msgOut = (m) => ({ id: m.id, userId: m.userId, name: m.name, body: m.deleted ? '' : m.body, link: m.link || null, kind: m.kind, deleted: !!m.deleted, at: new Date(m.at).toISOString(), mine: m.userId === ME });
export async function roomMessages(id, before) {
  const list = (roomsDb().messages[id] || []).filter((m) => Date.now() - m.at < MONTH && (!before || m.at < Date.parse(before)));
  return list.slice(-30).map(msgOut);
}
let lastSent = 0;
export async function sendMessage(id, body, link) {
  const R = roomsDb(), me = myMember(id);
  if (!me) throw new Error('Join this room first.');
  if (student.ban && (!student.ban.until || student.ban.until > Date.now())) throw new Error('You can\'t send messages right now. An admin paused your chat access.');
  if (!student.rulesOk) throw new Error('Accept the room rules first.');
  if (Date.now() - lastSent < 2000) throw new Error('Slow down a little: one message every 2 seconds.');
  const text = String(body || '').trim().slice(0, 1000).replace(/(\+?\d[\d\s().-]{7,}\d)/g, '[number hidden]');
  if (!text && !link) throw new Error('Type a message first.');
  lastSent = Date.now();
  const m = { id: uid('m'), userId: ME, name: student.user.name, body: text, link: link || null, kind: 'text', at: Date.now() };
  R.messages[id].push(m); me.lastRead = Date.now(); persist();
  // SIMULATED: a classmate sometimes answers.
  if (Math.random() < 0.5) setTimeout(() => {
    const b = BOTS[Math.floor(Math.random() * BOTS.length)];
    const reply = { id: uid('m'), userId: b.id, name: b.name, body: ['Nice one', 'Same here', 'Let me check the slides', 'Good idea'][Math.floor(Math.random() * 4)], kind: 'text', at: Date.now() };
    (roomsDb().messages[id] || []).push(reply); persist();
    (subs[id] || []).forEach((fn) => fn(msgOut(reply)));
  }, 2500);
  return msgOut(m);
}
const subs = {};
/** Live updates for an open room. Returns a function that stops them. */
export function subscribeRoom(id, onMessage) {
  (subs[id] = subs[id] || []).push(onMessage);
  return () => { subs[id] = (subs[id] || []).filter((f) => f !== onMessage); };
}
export async function markRoomRead(id) { const me = myMember(id); if (me) { me.lastRead = Date.now(); persist(); } }
export async function reportMessage(msgId, reason) {
  const R = roomsDb();
  if (!R.reports.some((x) => x.msgId === msgId)) R.reports.push({ id: uid('rp'), msgId, reason, at: Date.now() });
  persist();
}
export async function setMute(userId, on) {
  student.mutes = on ? Array.from(new Set(student.mutes.concat([userId]))) : student.mutes.filter((x) => x !== userId);
  persistStudent();
}

// ---------- Live quiz (SIMULATED players) ----------
const LIVE_SECS = 20, REVEAL = 6;
function liveTick(l) {
  if (l.status !== 'running') return;
  for (;;) {
    const now = Date.now();
    if (now >= l.qStart && now < l.qStart + LIVE_SECS * 1000) {
      botsAnswer(l);
      const n = Object.keys(l.answers[l.current] || {}).length;
      if (n >= l.players.length) l.qStart = now - LIVE_SECS * 1000;
    }
    if (Date.now() < l.qStart + (LIVE_SECS + REVEAL) * 1000) break;
    if (l.current + 1 >= l.qids.length) { liveDone(l); break; }
    l.current++; l.qStart = Math.max(Date.now(), l.qStart + (LIVE_SECS + REVEAL) * 1000);
  }
}
function botsAnswer(l) {
  const q = getQuestion(l.qids[l.current]); if (!q) return;
  const a = l.answers[l.current] = l.answers[l.current] || {};
  l.players.filter((p) => p.id !== ME).forEach((p, i) => {
    if (a[p.id] || Date.now() - l.qStart < (3 + i * 2.5) * 1000) return;
    const choice = Math.random() < 0.65 ? q.ans : Math.floor(Math.random() * q.opts.length);
    const took = (Date.now() - l.qStart) / 1000;
    a[p.id] = { choice, points: choice === q.ans ? 500 + Math.round(500 * Math.max(0, 1 - took / LIVE_SECS)) : 0 };
  });
}
function liveDone(l) {
  l.status = 'done';
  const tot = livePoints(l);
  const win = l.players.slice().sort((x, y) => (tot[y.id] || 0) - (tot[x.id] || 0))[0];
  if (l.players.length >= 4 && win && win.id === ME) award('champ', true);
  if (Object.values(l.answers).some((a) => a[ME])) activity(todayISO());
  persistStudent();
}
function livePoints(l) {
  const t = {};
  Object.values(l.answers).forEach((a) => Object.keys(a).forEach((k) => { t[k] = (t[k] || 0) + a[k].points; }));
  return t;
}
export async function liveCreate(roomId, courseId, topics, count) {
  const R = roomsDb();
  if (Object.values(R.live).some((l) => l.roomId === roomId && l.status !== 'done')) throw new Error('A live quiz is already on in this room. Join that one.');
  const pool = shuffle(db.questions.filter((q) => q.courseId === courseId && topics.includes(q.topic + 1) && (q.kind || 'mcq') === 'mcq' && servable(q))).slice(0, Math.max(5, Math.min(count || 10, 20)));
  if (pool.length < 3) throw new Error('Not enough multiple-choice questions in those topics yet. Pick more topics.');
  const c = findCourse(courseId);
  const label = (c ? c.code || c.name : 'Course') + ' · ' + (topics.length === 1 ? 'Topic ' + topics[0] : 'Topics ' + topics.join(', '));
  const l = { id: uid('live'), roomId, label, qids: pool.map((q) => q.id), status: 'lobby', current: 0, qStart: 0, host: ME,
    players: [{ id: ME, name: student.user.name }].concat(BOTS.map((b) => ({ id: b.id, name: b.name }))), answers: {} };
  R.live[l.id] = l;
  const sys = { id: uid('m'), userId: null, name: 'QuoRoom', body: student.user.name.split(' ')[0] + ' started a live quiz: ' + label + ' (' + l.qids.length + ' questions). Tap to join.', link: { type: 'live', id: l.id }, kind: 'system', at: Date.now() };
  R.messages[roomId].push(sys); persist();
  (subs[roomId] || []).forEach((fn) => fn(msgOut(sys)));
  return l.id;
}
export async function liveJoin(id) { const l = roomsDb().live[id]; if (l && !l.players.some((p) => p.id === ME)) { l.players.push({ id: ME, name: student.user.name }); persist(); } }
export async function liveStart(id) { const l = roomsDb().live[id]; if (l && l.host === ME && l.status === 'lobby') { l.status = 'running'; l.current = 0; l.qStart = Date.now() + 3000; persist(); } }
export async function liveEnd(id) { const l = roomsDb().live[id]; if (l && l.status !== 'done') { liveDone(l); persist(); } }
export async function liveState(id) {
  const l = roomsDb().live[id];
  if (!l) throw new Error('This live quiz has ended.');
  liveTick(l); persist();
  const now = Date.now();
  const phase = l.status === 'lobby' ? 'lobby' : l.status === 'done' ? 'done' : now < l.qStart ? 'countdown' : now < l.qStart + LIVE_SECS * 1000 ? 'question' : 'reveal';
  const left = phase === 'countdown' ? l.qStart - now : phase === 'question' ? l.qStart + LIVE_SECS * 1000 - now : phase === 'reveal' ? l.qStart + (LIVE_SECS + REVEAL) * 1000 - now : 0;
  const tot = livePoints(l);
  const out = { id: l.id, roomId: l.roomId, label: l.label, status: l.status, phase, left: Math.max(0, left), host: l.host === ME, total: l.qids.length, current: l.current, secs: LIVE_SECS,
    joined: l.players.some((p) => p.id === ME), players: l.players.map((p) => p.name),
    board: l.players.map((p) => ({ name: p.name, points: tot[p.id] || 0, me: p.id === ME })).sort((a, b) => b.points - a.points) };
  if (phase === 'question' || phase === 'reveal') {
    const q = getQuestion(l.qids[l.current]) || { q: 'Question removed', opts: ['A', 'B', 'C', 'D'], ans: 0 };
    const a = l.answers[l.current] || {};
    out.question = { q: q.q, opts: q.opts };
    out.mine = a[ME] ? a[ME].choice : null;
    out.answered = Object.keys(a).length;
    if (phase === 'reveal') {
      out.ans = q.ans; out.why = q.why;
      out.counts = {}; Object.values(a).forEach((x) => { out.counts[x.choice] = (out.counts[x.choice] || 0) + 1; });
    }
  }
  return out;
}
export async function liveAnswer(id, qIndex, choice) {
  const l = roomsDb().live[id]; if (!l) return { ok: false };
  liveTick(l);
  const now = Date.now();
  if (l.status !== 'running' || l.current !== qIndex || now < l.qStart || now >= l.qStart + LIVE_SECS * 1000) return { ok: false, reason: 'Time\'s up for that question.' };
  const a = l.answers[qIndex] = l.answers[qIndex] || {};
  if (a[ME]) return { ok: true };
  if (!l.players.some((p) => p.id === ME)) l.players.push({ id: ME, name: student.user.name });
  const q = getQuestion(l.qids[qIndex]);
  const took = (now - l.qStart) / 1000;
  a[ME] = { choice, points: q && choice === q.ans ? 500 + Math.round(500 * Math.max(0, 1 - took / LIVE_SECS)) : 0 };
  persist();
  return { ok: true };
}

// ---------- "Want to try too?" links ----------
export async function challengeCreate(resultId, show) {
  const R = roomsDb(), r = student.results.find((x) => x.id === resultId);
  if (!r) throw new Error('Finish the quiz first.');
  let code = Object.keys(R.challenges).find((k) => R.challenges[k].resultId === resultId);
  if (!code) {
    code = Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
    R.challenges[code] = { resultId, owner: student.user.name, courseId: r.courseId, topic: r.topic, mode: r.mode, qids: r.qids.slice(), created: Date.now() };
  }
  R.challenges[code].show = show !== false;
  persist(); return code;
}
export async function challengeInfo(code) {
  const ch = roomsDb().challenges[String(code || '').toUpperCase()];
  if (!ch) return null;
  const owner = student.results.find((x) => x.id === ch.resultId);
  const s = owner ? scoreOf(owner) : null;
  const c = findCourse(ch.courseId);
  const mineDone = student.results.filter((x) => x.challenge === code).pop();
  const prog = student.attempts['ch#' + code];
  return { code, owner: ch.owner.split(' ')[0], mine: false, courseId: ch.courseId, courseName: c ? c.name : 'Course', courseCode: c ? c.code || null : null,
    topic: ch.topic, mode: ch.mode, topicName: getTopics(ch.courseId)[ch.topic - 1] || null, count: ch.qids.length,
    ownerPct: ch.show && s ? s.pct : null, ownerRight: ch.show && s ? s.right : null, ownerTotal: ch.show && s ? s.total : null,
    expired: Date.now() - ch.created > 14 * 86400e3, done: mineDone ? mineDone.id : null, inProgress: prog ? prog.key : null, demo: true };
}
export async function challengeStart(code) {
  const ch = roomsDb().challenges[String(code || '').toUpperCase()];
  if (!ch) throw new Error('That link doesn\'t work. Ask your friend to send it again.');
  const key = 'ch#' + code;
  if (student.attempts[key]) return { ...withQuestions(student.attempts[key], false), challenge: code };
  const qids = ch.qids.filter((id) => { const q = getQuestion(id); return q && q.state !== 'removed'; });
  const a = { key, courseId: ch.courseId, topic: ch.topic, mode: ch.mode, qids, answers: Array(qids.length).fill(null), q: 0, set: 1, startedAt: Date.now(), challenge: code };
  student.attempts[key] = a; persistStudent();
  return { ...withQuestions(a, true), challenge: code };
}
export async function challengeCompare(code) {
  const ch = roomsDb().challenges[code]; if (!ch) return null;
  const me = student.results.filter((x) => x.challenge === code).pop();
  const o = student.results.find((x) => x.id === ch.resultId);
  if (!me) return null;
  let both = 0, onlyMe = 0, onlyO = 0;
  me.qids.forEach((id, i) => { const j = o ? o.qids.indexOf(id) : -1; if (j < 0) return; const a = me.correct[i], b = o.correct[j]; if (a && b) both++; else if (a) onlyMe++; else if (b) onlyO++; });
  return { owner: ch.owner.split(' ')[0], mePct: scoreOf(me).pct, shared: !!me.share, ownerPct: ch.show && o ? scoreOf(o).pct : null,
    both: ch.show ? both : null, onlyMe: ch.show ? onlyMe : null, onlyOwner: ch.show ? onlyO : null };
}
export async function challengeShare(code, on) { student.results.filter((x) => x.challenge === code).forEach((x) => { x.share = !!on; }); persistStudent(); }
export async function myChallenges() {
  const R = roomsDb();
  return Object.keys(R.challenges).map((code) => {
    const tries = student.results.filter((x) => x.challenge === code);
    const ch = R.challenges[code]; const co = findCourse(ch.courseId) || {};
    return { code, attemptId: ch.resultId, course: co.code || co.name, topic: ch.topic, mode: ch.mode, tried: tries.length, shared: tries.filter((x) => x.share).map((x) => ({ name: 'You (demo)', pct: scoreOf(x).pct })) };
  });
}

// ---------- Admin: room reports ----------
export async function roomReports() {
  const R = roomsDb();
  const byMsg = {};
  R.reports.forEach((rp) => {
    let msg = null, room = null;
    for (const k of Object.keys(R.messages)) { const m = R.messages[k].find((x) => x.id === rp.msgId); if (m) { msg = m; room = R.list.find((r) => r.id === k); break; } }
    if (!msg) return;
    const e = byMsg[rp.msgId] || (byMsg[rp.msgId] = { id: rp.msgId, body: msg.body, deleted: !!msg.deleted, author: msg.name, authorId: msg.userId, room: room ? room.name : '', programme: room ? room.programme : '', at: new Date(rp.at).toISOString(), sentAt: new Date(msg.at).toISOString(), count: 0, reasons: [] });
    e.count++; if (!e.reasons.includes(rp.reason)) e.reasons.push(rp.reason);
  });
  const bans = student.ban && (!student.ban.until || student.ban.until > Date.now()) ? [{ userId: ME, name: student.user ? student.user.name : 'Student', until: student.ban.until ? new Date(student.ban.until).toISOString() : null, reason: student.ban.reason }] : [];
  return { reports: Object.values(byMsg), bans };
}
export async function moderateMessage(msgId, action, days) {
  const R = roomsDb();
  for (const k of Object.keys(R.messages)) {
    const m = R.messages[k].find((x) => x.id === msgId);
    if (!m) continue;
    if (action === 'delete' || action === 'ban') { m.deleted = true; m.body = ''; m.link = null; }
    if (action === 'ban' && m.userId === ME) { student.ban = { until: days ? Date.now() + days * 86400e3 : null, reason: 'Reported message' }; persistStudent(); }
  }
  R.reports = R.reports.filter((x) => x.msgId !== msgId);
  persist();
}
export async function unbanUser() { student.ban = null; persistStudent(); }

// ---------------------------------------------------------------------------
// Reminders (student)
// ---------------------------------------------------------------------------
export async function addReminder(r) { student.reminders = student.reminders.concat([Object.assign({ id: uid('m') }, r)]); persistStudent(); }
export async function removeReminder(id) { student.reminders = student.reminders.filter((r) => r.id !== id); persistStudent(); }

// ===========================================================================
//  SIMULATED SERVICES  - replace these with real ones
// ===========================================================================

/** AI: question writing, file reading (OCR), calendar reading. */
export const AI = {
  // SIMULATED. Real version: send the ticked files' text to the AI model and
  // get back questions with answer, explanation and source page.
  async generateDrafts({ courseId, topic, topicName, files, count, style, difficulty }) {
    await wait(1600);
    return Array.from({ length: count }, (_, k) => ({
      id: uid('g'), courseId, topic, state: 'pending', live: false, reports: 0, openReports: 0, reasons: {}, reportOpen: false, createdAt: Date.now() + k,
      q: '[AI draft ' + (k + 1) + ' of ' + count + '] A ' + difficulty.toLowerCase() + ' question on “' + topicName + '” appears here (' + style.toLowerCase() + ').',
      opts: ['[Option A]', '[Option B]', '[Option C]', '[Option D]'], ans: k % 4,
      why: '[One-line explanation taken from the source]', src: files[k % files.length] + ', page ' + (k + 2),
      correctedAt: null, removedAt: null
    }));
  },

  // SIMULATED. Real version: write new questions on the spot when a student
  // has used up the approved pool for a topic.
  async liveQuestions({ courseId, topic, topicName, count }) {
    await wait(300);
    return Array.from({ length: count }, (_, k) => ({
      id: uid('l'), courseId, topic, state: 'live', live: true, reports: 0, openReports: 0, reasons: {}, reportOpen: false, createdAt: Date.now() + k,
      q: '[Sample question] ' + topicName + ': real questions are written from this topic’s slides and past questions once the AI service is connected.',
      opts: ['Option A', 'Option B', 'Option C', 'Option D'], ans: Math.floor(Math.random() * 4),
      why: 'Explanations come from the source files once the AI service is connected.', src: 'Live question (simulated)',
      correctedAt: null, removedAt: null
    }));
  },

  // SIMULATED text extraction / OCR. Returns the file's new status.
  async processUpload(upload, scanned) {
    await wait(scanned ? 2600 : 1400);
    return scanned ? 'check' : 'ready';
  },

  // SIMULATED. Real version: read dates out of the uploaded calendar PDF.
  async readCalendar(file) {
    await wait(1200);
    return [
      { date: '2027-03-15', title: 'Last day to register courses', type: 'Deadline', aud: 'All students', draft: true },
      { date: '2027-04-02', title: 'Good Friday (no lectures)', type: 'Holiday', aud: 'All students', draft: true }
    ];
  }
};

/** Email: verification codes. */
export const Email = {
  // SIMULATED. Real version: send `code` to `email` through an email service.
  // Until then the app shows the code on screen so sign-up can be tested.
  async sendCode(email, code) {
    await wait(500);
    console.info('[QuoRoom] Email service not connected. Code for ' + email + ': ' + code);
    return { sent: false, devCode: code };
  }
};

/** Phone notifications for announcements. */
export const Notify = {
  // SIMULATED. Real version: web push to every student in the audience.
  async push(announcement) {
    console.info('[QuoRoom] Push service not connected. Would notify: ' + announcement.aud + ' - ' + announcement.title);
    return { sent: false };
  }
};
