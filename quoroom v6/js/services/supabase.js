// ===========================================================================
//  QuoRoom REAL BACKEND (Supabase)
// ===========================================================================
//  Used when js/config.js has your Supabase address and publishable key.
//  Exports the same functions as js/services/local.js (the demo), so the
//  student app and admin side work with either.
//
//  Pattern: init() loads what this person may see into a local cache; reads
//  are synchronous from the cache; writes go to Supabase, refresh the cache
//  and then call the onChange listeners so the screen redraws.
//
//  What protects the data is the database's Row Level Security, not this
//  file: a student's browser can't read answers, other students' data or
//  admin-only files, whatever code runs in it.
// ===========================================================================

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY, AI_ENABLED, EMAIL_CODES } from '../config.js';

export const mode = 'live';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
});

const DEVICE_KEY = 'quoroom.device.v1';
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------
let session = null;
let role = null;          // 'owner' | 'editor' | 'reviewer' | null
let adminScope = 'Everything'; // what this admin may manage: Everything, a college or a programme name
let profile = null;       // row from profiles
const c = {
  colleges: [], programmes: [], courses: [], topics: {}, materials: [], questions: [],
  events: [], announcements: [], timetables: {}, settings: { autoTopUp: true, autoHide: true, hideAfterReports: 3, poolTarget: 60 },
  team: [], quiz: { attempts: [], results: [], reported: new Set() }
};

// What the student app reads through getStudent(). Device preferences
// (reminder toggle, install popup seen) stay on this device.
const S = { user: null, pending: null, reminders: [], remindOn: true, notified: {}, installSeen: false };

function loadDevice() {
  try { Object.assign(S, JSON.parse(localStorage.getItem(DEVICE_KEY)) || {}); } catch (e) { /* ignore */ }
  S.user = null;
}
function saveDevice() {
  const { pending, remindOn, notified, installSeen, timerPer, lite } = S;
  try { localStorage.setItem(DEVICE_KEY, JSON.stringify({ pending, remindOn, notified, installSeen, timerPer, lite })); } catch (e) { /* ignore */ }
}

const uidNow = () => (session ? session.user.id : null);
const progById = (id) => c.programmes.find((p) => p.id === id) || null;
const progByName = (name) => c.programmes.find((p) => p.name === name) || null;
const isUuid = (s) => /^[0-9a-f-]{36}$/i.test(String(s || ''));

function check({ data, error }) {
  if (error) throw friendly(error);
  return data;
}
function friendly(error) {
  const m = (error && error.message) || String(error);
  const e = new Error(m);
  if (/JWT|not signed in|Sign in first/i.test(m)) e.message = 'You were signed out. Sign in again.';
  if (/programmes you manage/.test(m)) e.message = m;
  else if (/row-level security|42501|permission denied|Only admins/i.test(m + (error.code || ''))) e.message = 'You don\'t have permission to do that.';
  if (/Failed to fetch|NetworkError|network/i.test(m)) e.message = 'No connection. Check your internet and try again.';
  return e;
}
async function rpc(fn, args) { return check(await sb.rpc(fn, args || {})); }

/** Fetch every row of a query, 1000 at a time. make() must build a fresh query each call. */
async function fetchAll(make) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = check(await make().range(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

/** Call a server function. Errors carry .code (e.g. 'no_material', 'daily_limit'). */
async function callFn(name, body) {
  const { data, error } = await sb.functions.invoke(name, { body });
  if (error) {
    let msg = error.message, code = '';
    try { const j = await error.context.json(); msg = j.error || j.message || msg; code = j.error || ''; } catch (e) { /* not JSON */ }
    const err = new Error(msg === 'no_material' ? 'No readable files for this topic yet.' : msg === 'daily_limit' ? 'Daily limit for new questions reached. Try again tomorrow.' : msg);
    err.code = code;
    throw err;
  }
  return data;
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------
const mapCourse = (r) => ({ id: r.id, programmeId: r.programme_id, year: r.year, name: r.name, code: r.code, cr: +r.credit_hours, sem: r.semester });
const mapMaterial = (r) => ({ id: r.id, courseId: r.course_id, kind: r.kind, name: r.name, path: r.storage_path, type: r.mime, size: r.size, status: r.status, notes: r.notes, hasFile: !!r.storage_path, topicIds: (r.material_topics || []).map((t) => t.topic_id) });
const mapQuestion = (r) => ({
  id: r.id, courseId: r.course_id, topicId: r.topic_id, kind: r.kind || 'mcq', q: r.question, opts: r.options, ans: r.answer, why: r.explanation, src: r.source,
  blanks: r.blanks || null, parts: r.parts || null,
  state: r.state, live: r.is_live, reports: r.reports, openReports: r.open_reports, reasons: r.reasons || {}, reportOpen: r.report_open,
  createdAt: Date.parse(r.created_at), correctedAt: r.corrected_at ? Date.parse(r.corrected_at) : null, removedAt: r.removed_at ? Date.parse(r.removed_at) : null
});
const mapEvent = (r) => ({ id: r.id, date: r.date, title: r.title, type: r.type, aud: r.aud, draft: r.draft });
const mapAnn = (r) => ({ id: r.id, title: r.title, body: r.body, aud: r.aud, push: r.push, at: Date.parse(r.created_at) });

/** Topic index (0-based) of a topic id, from the current topic order. */
function topicIndex(courseId, topicId) {
  const list = c.topics[courseId] || [];
  return list.findIndex((t) => t.id === topicId);
}

async function loadPublic() {
  const [cols, progs] = await Promise.all([
    sb.from('colleges').select('*').order('position'),
    sb.from('programmes').select('*').order('name')
  ]);
  c.programmes = check(progs);
  c.colleges = check(cols).map((col) => ({ id: col.id, name: col.name, progs: c.programmes.filter((p) => p.college_id === col.id).map((p) => p.name) }));
}

/** Students load only their own programme; admins load everything. */
const scope = () => (role ? null : profile ? profile.programme_id : '00000000-0000-0000-0000-000000000000');

async function loadCourses() {
  const pid = scope();
  c.courses = (await fetchAll(() => { const q = sb.from('courses').select('*').order('name'); return pid ? q.eq('programme_id', pid) : q; })).map(mapCourse);
}
async function loadTopics() {
  const pid = scope();
  const rows = await fetchAll(() => { const q = sb.from('topics').select('id, course_id, position, name, courses!inner(programme_id)').order('position'); return pid ? q.eq('courses.programme_id', pid) : q; });
  c.topics = {};
  rows.forEach((t) => { (c.topics[t.course_id] = c.topics[t.course_id] || []).push({ id: t.id, name: t.name, position: t.position }); });
}
async function loadMaterials() {
  const pid = scope();
  c.materials = (await fetchAll(() => { const q = sb.from('materials').select('*, material_topics(topic_id), courses!inner(programme_id)').order('created_at'); return pid ? q.eq('courses.programme_id', pid) : q; })).map(mapMaterial);
}
async function loadQuestions(courseId) {
  if (!role) return;
  const rows = (await fetchAll(() => { const q = sb.from('questions').select('*').order('created_at', { ascending: false }); return courseId ? q.eq('course_id', courseId) : q; })).map(mapQuestion);
  c.questions = courseId ? c.questions.filter((q) => q.courseId !== courseId).concat(rows) : rows;
}
async function loadEvents() { c.events = check(await sb.from('events').select('*').order('date')).map(mapEvent); }
async function loadAnnouncements() { c.announcements = check(await sb.from('announcements').select('*').order('created_at', { ascending: false }).limit(100)).map(mapAnn); }
async function loadTimetables() {
  c.timetables = {};
  check(await sb.from('timetables').select('*')).forEach((t) => { c.timetables[t.programme_id + '|' + t.year] = t.slots; });
}
async function loadSettings() {
  const s = check(await sb.from('settings').select('*').eq('id', 1).maybeSingle());
  if (s) c.settings = { autoTopUp: s.auto_top_up, autoHide: s.auto_hide, hideAfterReports: s.hide_after, poolTarget: s.pool_target };
}
async function loadQuizState() {
  const q = await rpc('my_quiz_state');
  c.quiz = { attempts: q.attempts || [], results: q.results || [], reported: new Set(q.reported || []) };
}
async function loadReminders() { S.reminders = check(await sb.from('reminders').select('*').order('date')).map((r) => ({ id: r.id, title: r.title, date: r.date })); }
const ROLE_LABEL = { owner: 'Owner', editor: 'Content editor', reviewer: 'Question reviewer' };
const ROLE_CODE = { 'Owner': 'owner', 'Content editor': 'editor', 'Question reviewer': 'reviewer' };
async function loadTeam() {
  if (!role) { c.team = []; return; }
  const admins = check(await sb.from('admins').select('*').order('created_at'));
  const invites = role === 'owner' ? check(await sb.from('admin_invites').select('*').order('created_at')) : [];
  c.team = admins.map((a) => ({ key: 'a:' + a.user_id, name: a.name || a.email, email: a.email, role: ROLE_LABEL[a.role], scope: a.scope, self: a.user_id === uidNow() }))
    .concat(invites.map((i) => ({ key: 'i:' + i.email, name: i.email + ' (invited)', email: i.email, role: ROLE_LABEL[i.role], scope: i.scope, invited: true })));
}

function setUserFromProfile() {
  const p = profile && progById(profile.programme_id);
  S.user = profile ? { name: profile.full_name, email: profile.email, phone: profile.phone, college: profile.college_id, programme: p ? p.name : '', year: profile.year } : null;
}

async function loadSignedIn() {
  role = await rpc('my_admin_role').catch(() => null);
  // Before supabase/v5-fill-in.sql is run, every admin manages everything (as before).
  adminScope = role ? (await rpc('my_admin_scope').catch(() => 'Everything')) || 'Everything' : 'Everything';
  profile = check(await sb.from('profiles').select('*').eq('id', uidNow()).maybeSingle());
  setUserFromProfile();
  const jobs = [loadCourses(), loadTopics(), loadMaterials(), loadEvents(), loadAnnouncements(), loadTimetables(), loadSettings()];
  if (profile) jobs.push(loadQuizState(), loadReminders(), loadProgress().catch(() => {}), loadMistakes().catch(() => {}));
  if (role) jobs.push(loadQuestions(), loadTeam());
  await Promise.all(jobs);
}

function clearPrivate() {
  role = null; adminScope = 'Everything'; profile = null; S.user = null; S.reminders = []; v6.progress = null; v6.mistakes = [];
  Object.assign(c, { courses: [], topics: {}, materials: [], questions: [], events: [], announcements: [], timetables: {}, team: [], quiz: { attempts: [], results: [], reported: new Set() } });
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------
export async function init() {
  loadDevice();
  session = (await sb.auth.getSession()).data.session;
  sb.auth.onAuthStateChange((event, s) => {
    const was = session;
    session = s;
    if (event === 'SIGNED_OUT' && was) { clearPrivate(); emit(); }
  });
  try { await loadPublic(); }
  catch (e) {
    // No connection: open from the copy saved last time (offline mode).
    if (session && restoreSnapshot()) { offlineStart = true; return; }
    throw new Error('Could not reach your Supabase database (' + e.message + '). Check SUPABASE_URL and SUPABASE_KEY in js/config.js, and that migration + seed.sql ran.');
  }
  if (session) {
    try { await loadSignedIn(); saveSnapshot(); } catch (e) { console.error('QuoRoom: could not load your data', e); }
  }
}

// ---------------------------------------------------------------------------
// Offline start: a copy of what this student last loaded, kept on the phone.
// (No quiz answers are in it: students never receive them before finishing.)
// ---------------------------------------------------------------------------
let offlineStart = false;
export const startedOffline = () => offlineStart;
const SNAP_KEY = 'quoroom.snapshot.v1';
function saveSnapshot() {
  if (!profile || role) return;
  const snap = { uid: uidNow(), profile, colleges: c.colleges, programmes: c.programmes, courses: c.courses, topics: c.topics, materials: c.materials,
    events: c.events, announcements: c.announcements, timetables: c.timetables, settings: c.settings,
    quiz: { attempts: c.quiz.attempts, results: c.quiz.results, reported: Array.from(c.quiz.reported) }, reminders: S.reminders };
  try { localStorage.setItem(SNAP_KEY, JSON.stringify(snap)); } catch (e) { /* storage full: skip */ }
}
function restoreSnapshot() {
  let snap = null;
  try { snap = JSON.parse(localStorage.getItem(SNAP_KEY)); } catch (e) { return false; }
  if (!snap || snap.uid !== uidNow()) return false;
  profile = snap.profile;
  Object.assign(c, { colleges: snap.colleges, programmes: snap.programmes, courses: snap.courses, topics: snap.topics, materials: snap.materials,
    events: snap.events, announcements: snap.announcements, timetables: snap.timetables, settings: snap.settings,
    quiz: { attempts: snap.quiz.attempts, results: snap.quiz.results, reported: new Set(snap.quiz.reported) } });
  S.reminders = snap.reminders || [];
  setUserFromProfile();
  v6.progress = kept('progress'); v6.mistakes = kept('mistakes') || [];
  return true;
}
/** Back online after an offline start: load everything fresh. */
export async function reconnect() {
  if (!offlineStart) return;
  try { await loadPublic(); await loadSignedIn(); saveSnapshot(); offlineStart = false; emit(); } catch (e) { /* still offline */ }
}

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export async function resetAll() { /* demo only */ }

// ---------------------------------------------------------------------------
// Colleges, programmes, courses, topics
// ---------------------------------------------------------------------------
export const getColleges = () => c.colleges;
export const getCollege = (id) => c.colleges.find((x) => x.id === id) || null;
export const collegeOfProgramme = (prog) => c.colleges.find((x) => x.progs.includes(prog)) || null;

export async function addProgramme(collegeId, name) {
  check(await sb.from('programmes').insert({ college_id: collegeId, name }));
  await loadPublic(); emit();
}
export function programmeLength(prog) { const p = progByName(prog); return p ? p.years : 4; }
export async function setProgrammeLength(prog, years) {
  const p = progByName(prog); if (!p) return;
  p.years = years; emit();
  check(await sb.from('programmes').update({ years }).eq('id', p.id));
}

/** Courses for a programme/year, highest credit hours first. */
export function getCourses(prog, year) {
  const p = progByName(prog);
  if (!p) return [];
  return c.courses.filter((x) => x.programmeId === p.id && x.year === +year).sort((a, b) => b.cr - a.cr || a.name.localeCompare(b.name));
}
export const isSampleCourses = () => false;

/** Save the whole course list for a programme/year. New courses may have any temporary id. */
export async function setCourses(prog, year, list) {
  const p = progByName(prog); if (!p) return;
  // Show the change straight away, then save.
  c.courses = c.courses.filter((x) => !(x.programmeId === p.id && x.year === +year))
    .concat(list.map((x) => ({ ...x, programmeId: p.id, year: +year })));
  emit();
  try {
    await rpc('save_courses', { p_programme: p.id, p_year: +year, p_courses: list.map((x) => ({ id: isUuid(x.id) ? x.id : null, name: x.name, cr: x.cr, sem: x.sem, code: x.code || null })) });
  } finally {
    await Promise.all([loadCourses(), loadTopics()]); emit();
  }
}
export const findCourse = (id) => c.courses.find((x) => x.id === id) || null;

export const getTopics = (courseId) => (c.topics[courseId] || []).map((t) => t.name);

/** Save a course's topic list (names, in teaching order). */
export async function setTopics(courseId, names) {
  const old = (c.topics[courseId] || []).slice();
  const used = new Set();
  const items = names.map((name) => {
    const t = old.find((o) => o.name === name && !used.has(o.id));
    if (t) used.add(t.id);
    return { id: t ? t.id : null, name };
  });
  c.topics[courseId] = items.map((t, i) => ({ id: t.id || 'new' + i, name: t.name, position: i + 1 }));
  emit();
  try { await rpc('save_topics', { p_course: courseId, p_topics: items }); }
  finally { await loadTopics(); if (role) await loadQuestions(courseId); emit(); }
}

// ---------------------------------------------------------------------------
// Files (slides, reference material, past questions)
// ---------------------------------------------------------------------------
function asUpload(m) {
  const topics = m.topicIds.map((id) => topicIndex(m.courseId, id)).filter((i) => i >= 0).sort((a, b) => a - b);
  return { ...m, topics };
}
export const getUploads = (courseId) => c.materials.filter((m) => !courseId || m.courseId === courseId).map(asUpload);
export const slidesForTopic = (courseId, topicIdx) => getUploads(courseId).filter((u) => u.kind === 'Slides' && u.topics.includes(topicIdx));

const safeName = (n) => n.normalize('NFKD').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '_').slice(-80) || 'file';

/** Upload a file, then read its text in the background (Claude reads PDFs and photos). */
export async function addUpload({ courseId, kind, name, topics, file }) {
  if (!file) throw new Error('Choose a file to upload.');
  if (file.size > 50 * 1024 * 1024) throw new Error('That file is over 50 MB. Split it or compress it first.');
  const row = check(await sb.from('materials').insert({ course_id: courseId, kind, name, mime: file.type || guessType(file.name), size: file.size, status: 'reading' }).select().single());
  const ids = (c.topics[courseId] || []).filter((_, i) => topics.includes(i)).map((t) => t.id);
  if (ids.length) check(await sb.from('material_topics').insert(ids.map((topic_id) => ({ material_id: row.id, topic_id }))));
  const path = courseId + '/' + row.id + '/' + safeName(file.name);
  const up = await sb.storage.from('materials').upload(path, file, { contentType: file.type || guessType(file.name), upsert: true });
  if (up.error) {
    await sb.from('materials').delete().eq('id', row.id);
    throw friendly(up.error);
  }
  check(await sb.from('materials').update({ storage_path: path }).eq('id', row.id));
  const m = mapMaterial({ ...row, storage_path: path, material_topics: ids.map((topic_id) => ({ topic_id })) });
  c.materials.push(m); emit();
  if (AI_ENABLED) readFile(m, file); // runs in the background; status updates as it goes
  else await setMaterial(m.id, { status: 'ready', notes: 'Saved. AI reading is off, so students can open it but no questions are written from it.' });
  return asUpload(m);
}

function guessType(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  return { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }[ext] || 'application/octet-stream';
}

async function setMaterial(id, patch) {
  const m = c.materials.find((x) => x.id === id);
  if (m) Object.assign(m, patch);
  emit();
  const row = {};
  if ('status' in patch) row.status = patch.status;
  if ('notes' in patch) row.notes = patch.notes;
  await sb.from('materials').update(row).eq('id', id);
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Make a big photo small enough for the AI (it accepts up to about 5 MB). */
async function shrinkImage(file) {
  if (file.size < 3.5 * 1024 * 1024) return { type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) };
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.85));
  return { type: 'image/jpeg', bytes: new Uint8Array(await blob.arrayBuffer()) };
}

const PAGES_PER_CHUNK = 8;

async function readFile(m, file) {
  const type = m.type || guessType(file.name);
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  try {
    let unclear = [];
    if (type === 'application/pdf') {
      const { PDFDocument } = await import('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm');
      const src = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
      const n = src.getPageCount();
      for (let start = 0; start < n; start += PAGES_PER_CHUNK) {
        const end = Math.min(n, start + PAGES_PER_CHUNK);
        await setMaterial(m.id, { status: 'reading', notes: 'Reading pages ' + (start + 1) + ' to ' + end + ' of ' + n });
        const part = await PDFDocument.create();
        const pages = await part.copyPages(src, Array.from({ length: end - start }, (_, i) => start + i));
        pages.forEach((p) => part.addPage(p));
        const bytes = await part.save();
        const r = await callFn('process-material', { material_id: m.id, start_page: start + 1, end_page: end, media_type: 'application/pdf', data: toBase64(bytes) });
        unclear = unclear.concat(r.unclear || []);
      }
    } else if (type.startsWith('image/')) {
      const img = await shrinkImage(file);
      const r = await callFn('process-material', { material_id: m.id, start_page: 1, end_page: 1, media_type: img.type, data: toBase64(img.bytes) });
      unclear = r.unclear || [];
    } else if (ext === 'pptx' || ext === 'docx') {
      const text = await officeText(file, ext);
      check(await sb.from('material_chunks').upsert({ material_id: m.id, start_page: 1, end_page: 1, text, unclear: [] }));
      if (text.replace(/\s/g, '').length < 200) {
        return setMaterial(m.id, { status: 'check', notes: 'Very little text found. If the slides are pictures, export them as PDF and upload that so they can be read.' });
      }
    } else {
      return setMaterial(m.id, { status: 'failed', notes: 'This file type can\'t be read. Save it as PDF and upload again.' });
    }
    await setMaterial(m.id, unclear.length
      ? { status: 'check', notes: (unclear.length === 1 ? 'Page ' : 'Pages ') + unclear.join(', ') + ' were hard to read.' }
      : { status: 'ready', notes: null });
  } catch (e) {
    console.error(e);
    await setMaterial(m.id, { status: 'failed', notes: 'Couldn\'t read it: ' + e.message });
  }
}

/** Text from a .pptx (slide by slide) or .docx (paragraph by paragraph). */
async function officeText(file, ext) {
  const { default: JSZip } = await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm');
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  if (ext === 'pptx') {
    const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
    const out = [];
    for (let i = 0; i < names.length; i++) {
      const xml = await zip.file(names[i]).async('string');
      const paras = xml.split('</a:p>').map((p) => (p.match(/<a:t>([^<]*)<\/a:t>/g) || []).map((t) => decode(t.replace(/<\/?a:t>/g, ''))).join('')).filter((t) => t.trim());
      out.push('--- Slide ' + (i + 1) + ' ---\n' + paras.join('\n'));
    }
    return out.join('\n\n');
  }
  const xml = await zip.file('word/document.xml').async('string');
  return xml.split('</w:p>').map((p) => (p.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || []).map((t) => decode(t.replace(/<[^>]+>/g, ''))).join('')).filter((t) => t.trim()).join('\n');
}

export async function updateUpload(id, patch) { await setMaterial(id, patch); }

export async function removeUpload(id) {
  const m = c.materials.find((x) => x.id === id);
  if (m && m.path) await sb.storage.from('materials').remove([m.path]);
  check(await sb.from('materials').delete().eq('id', id));
  c.materials = c.materials.filter((x) => x.id !== id); emit();
}

/** A link to open an uploaded file (valid for one hour). */
export async function fileUrl(id) {
  const m = c.materials.find((x) => x.id === id);
  if (!m || !m.path) return null;
  const { data, error } = await sb.storage.from('materials').createSignedUrl(m.path, 3600);
  return error ? null : data.signedUrl;
}

// ---------------------------------------------------------------------------
// Questions and review queue (admins)
// ---------------------------------------------------------------------------
export const getSettings = () => c.settings;
export async function setSettings(patch) {
  c.settings = { ...c.settings, ...patch }; emit();
  const s = c.settings;
  check(await sb.from('settings').update({ auto_top_up: s.autoTopUp, auto_hide: s.autoHide, hide_after: s.hideAfterReports, pool_target: s.poolTarget }).eq('id', 1));
}

const withIndex = (q) => ({ ...q, topic: topicIndex(q.courseId, q.topicId) });
export const getQuestion = (id) => { const q = c.questions.find((x) => x.id === id); return q ? withIndex(q) : null; };
export const questionsFor = (courseId) => c.questions.filter((q) => q.courseId === courseId).map(withIndex);

export function poolCounts(courseId) {
  const topics = c.topics[courseId] || [];
  const out = Array(topics.length).fill(0);
  c.questions.forEach((q) => { if (q.courseId === courseId && q.state === 'approved') { const i = topicIndex(courseId, q.topicId); if (i >= 0) out[i]++; } });
  return out;
}

export function reviewList(tab) {
  const f = {
    pending: (q) => q.state === 'pending' && !q.reportOpen,
    reported: (q) => q.reportOpen,
    approved: (q) => q.state === 'approved' && !q.reportOpen,
    removed: (q) => q.state === 'removed'
  }[tab];
  return c.questions.filter(f).sort((a, b) => b.createdAt - a.createdAt).map(withIndex);
}

async function refreshQuestion(id) {
  const row = check(await sb.from('questions').select('*').eq('id', id).maybeSingle());
  c.questions = c.questions.filter((q) => q.id !== id).concat(row ? [mapQuestion(row)] : []);
}

export async function review(id, action, edits) {
  const r = await rpc('review_question', { p_id: id, p_action: action, p_edits: edits || null });
  await refreshQuestion(id); emit();
  return r;
}

export async function approveAllPending() {
  await rpc('approve_all_pending');
  await loadQuestions(); emit();
}

/** Admin: Claude drafts new questions for one topic (0-based). They go to the review queue. */
export async function generateQuestions({ courseId, topic, fileIds, count, style, difficulty, onProgress }) {
  const t = (c.topics[courseId] || [])[topic];
  if (!t) throw new Error('Pick a topic first.');
  let done = 0;
  if (onProgress) onProgress(0, count);
  try {
    while (done < count) {
      const n = Math.min(10, count - done);
      const r = await callFn('generate-questions', { topic_id: t.id, count: n, style, difficulty, material_ids: fileIds });
      done += r.inserted || n;
      if (onProgress) onProgress(Math.min(done, count), count);
      if (!r.inserted) break;
    }
  } finally {
    await loadQuestions(courseId); emit();
  }
  return { inserted: done };
}

/** Admin: add questions from an imported file. rows from parseQuestionFile (mcq, fill or case; topic is 1-based). */
export async function importQuestions(courseId, rows, { review } = {}) {
  const topics = c.topics[courseId] || [];
  const bad = rows.filter((r) => !topics[r.topic - 1]);
  if (bad.length) throw new Error('This course has ' + topics.length + ' topics, but the file uses topic ' + bad[0].topic + '. Add the topics first in Slides & materials.');
  const probe = await sb.from('questions').select('kind').limit(1);
  if (probe.error && rows.some((r) => r.kind && r.kind !== 'mcq')) throw new Error('Fill-in and case study questions need the v5 database update. Run supabase/v5-fill-in.sql in the Supabase SQL Editor first (see SETUP.md).');
  for (let i = 0; i < rows.length; i += 200) {
    check(await sb.from('questions').insert(rows.slice(i, i + 200).map((r) => {
      const row = {
        course_id: courseId, topic_id: topics[r.topic - 1].id, question: r.q,
        explanation: r.why || '', source: r.src || 'Imported', state: review ? 'pending' : 'approved', created_by: uidNow()
      };
      if (!r.kind || r.kind === 'mcq') return { ...row, options: r.opts, answer: r.ans };
      // Typed-answer questions keep placeholder options (the old column rules still apply).
      return { ...row, kind: r.kind, options: ['(typed answer)', '(typed answer)'], answer: 0, blanks: r.kind === 'fill' ? r.blanks : null, parts: r.kind === 'case' ? r.parts : null };
    })));
  }
  await loadQuestions(courseId); emit();
  return { inserted: rows.length };
}

/** Admin: wrong typed answers students gave for a fill-in or case question, most common first. */
export async function typedAnswers(id) {
  try { return await rpc('typed_answers', { p_id: id }); } catch (e) { return []; }
}

/** A student reports a question. */
export async function reportQuestion(id, reason) {
  if (c.quiz.reported.has(id)) return;
  await rpc('report_question', { p_question: id, p_reason: reason });
  c.quiz.reported.add(id);
}

// ---------------------------------------------------------------------------
// Calendar, timetable, announcements, team
// ---------------------------------------------------------------------------
export const getEvents = () => c.events.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
export async function addEvent(ev) {
  check(await sb.from('events').insert({ date: ev.date, title: ev.title, type: ev.type, aud: ev.aud || 'All students', draft: !!ev.draft }));
  await loadEvents(); emit();
}
export async function updateEvent(id, patch) {
  const row = {};
  ['date', 'title', 'type', 'aud', 'draft'].forEach((k) => { if (k in patch) row[k] = patch[k]; });
  check(await sb.from('events').update(row).eq('id', id));
  await loadEvents(); emit();
}
export async function removeEvent(id) {
  check(await sb.from('events').delete().eq('id', id));
  c.events = c.events.filter((e) => e.id !== id); emit();
}

/** Admin: Claude reads an academic calendar (PDF or photo) into draft events. */
export async function readCalendar(file) {
  let type = file.type || guessType(file.name), bytes;
  if (type.startsWith('image/')) { const img = await shrinkImage(file); type = img.type; bytes = img.bytes; }
  else if (type === 'application/pdf') bytes = new Uint8Array(await file.arrayBuffer());
  else throw new Error('Upload the calendar as a PDF or a photo.');
  const r = await callFn('read-calendar', { media_type: type, data: toBase64(bytes) });
  await loadEvents(); emit();
  return (r.events || []).length;
}

export function getTimetable(prog, year) {
  const p = progByName(prog);
  return p ? c.timetables[p.id + '|' + year] || null : null;
}
export async function setTimetable(prog, year, slots) {
  const p = progByName(prog); if (!p) return;
  c.timetables[p.id + '|' + year] = slots; emit();
  check(await sb.from('timetables').upsert({ programme_id: p.id, year: +year, slots }));
}

export const getAnnouncements = () => c.announcements;
export async function sendAnnouncement(a) {
  const row = check(await sb.from('announcements').insert({ title: a.title, body: a.body, aud: a.aud, push: !!a.push }).select().single());
  c.announcements = [mapAnn(row)].concat(c.announcements); emit();
  return mapAnn(row);
}

export const getTeam = () => c.team;
export async function inviteAdmin({ email, role: r, scope }) {
  check(await sb.from('admin_invites').upsert({ email: email.trim().toLowerCase(), role: ROLE_CODE[r] || 'editor', scope: scope || 'Everything' }));
  await loadTeam(); emit();
}
export async function removeTeamMember(key) {
  if (key.startsWith('a:')) check(await sb.from('admins').delete().eq('user_id', key.slice(2)));
  else check(await sb.from('admin_invites').delete().eq('email', key.slice(2)));
  await loadTeam(); emit();
}

// ---------------------------------------------------------------------------
// Student account (email code, no passwords)
// ---------------------------------------------------------------------------
export const getStudent = () => S;
export function saveStudent() { saveDevice(); }

function otpError(error) {
  const m = error.message || '';
  if (/signups not allowed|user not found/i.test(m)) return 'No account uses that email yet. Sign up instead.';
  if (/rate limit|seconds|security purposes/i.test(m)) return 'Please wait a minute before asking for another code.';
  if (/invalid.*email|email.*invalid/i.test(m)) return 'That email doesn\'t look right.';
  return friendly(error).message;
}

function passwordError(error) {
  const m = error.message || '';
  if (/already registered|already exists/i.test(m)) return 'An account with this email already exists. Sign in instead.';
  if (/invalid login credentials/i.test(m)) return 'Email or password is wrong.';
  if (/password should be|password.*characters/i.test(m)) return 'Use a password of at least 6 characters.';
  if (/email not confirmed/i.test(m)) return 'This account is waiting for email confirmation. In Supabase, turn off "Confirm email" (see SETUP.md).';
  return friendly(error).message;
}

/** Step 1 of sign-up. With EMAIL_CODES off: create the account with a password and sign in straight away. */
export async function startSignup(profileIn) {
  if (!EMAIL_CODES) {
    const { data, error } = await sb.auth.signUp({ email: profileIn.email, password: profileIn.password });
    if (error) return { sent: false, error: passwordError(error) };
    if (!data.session) return { sent: false, error: 'Account created, but Supabase is asking for email confirmation. In Supabase turn off "Confirm email" (Authentication > Sign In / Providers > Email), then sign in.' };
    session = data.session;
    const { password, ...rest } = profileIn;
    const r = await completeProfile(rest);
    return r.ok ? { sent: false, signedIn: true } : { sent: false, error: r.error };
  }
  S.pending = { kind: 'signup', email: profileIn.email, profile: profileIn };
  saveDevice();
  const { error } = await sb.auth.signInWithOtp({ email: profileIn.email, options: { shouldCreateUser: true } });
  if (error) { S.pending = null; saveDevice(); return { sent: false, error: otpError(error) }; }
  return { sent: true };
}

/** Returning student (new phone, laptop, or after signing out). */
export async function startSignIn(email, password) {
  if (!EMAIL_CODES) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) return { sent: false, error: passwordError(error) };
    session = data.session;
    await loadSignedIn(); emit();
    return { sent: false, signedIn: true };
  }
  const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  if (error) return { sent: false, error: otpError(error) };
  S.pending = { kind: 'signin', email };
  saveDevice();
  return { sent: true };
}

export async function verifyCode(code) {
  const p = S.pending;
  if (!p) return { ok: false, error: 'Start again from the sign-up form.' };
  const { data, error } = await sb.auth.verifyOtp({ email: p.email, token: code, type: 'email' });
  if (error) return { ok: false, error: /expired/i.test(error.message) ? 'That code has expired. Tap Resend code.' : 'That code doesn\'t match. Check the latest email.' };
  session = data.session;
  S.pending = null; saveDevice();
  await loadSignedIn();
  if (!profile && p.kind === 'signup') {
    const r = await completeProfile(p.profile);
    if (!r.ok) return { ok: false, error: r.error, needsProfile: true };
  }
  emit();
  return { ok: true, needsProfile: !profile };
}

export async function resendCode() {
  const p = S.pending;
  if (!p) return { sent: false };
  return p.kind === 'signup' ? startSignup(p.profile) : startSignIn(p.email);
}

export function cancelPending() { const p = S.pending; S.pending = null; saveDevice(); return p; }

/** Signed in (e.g. an admin, or sign-up interrupted) but no student profile yet. */
export const needsProfile = () => !!session && !profile;

export async function completeProfile(pIn) {
  const prog = progByName(pIn.programme);
  if (!prog) return { ok: false, error: 'Choose your programme again.' };
  const { error } = await sb.from('profiles').upsert({ id: uidNow(), full_name: pIn.name, phone: pIn.phone, college_id: pIn.college, programme_id: prog.id, year: +pIn.year });
  if (error) return { ok: false, error: friendly(error).message };
  await loadSignedIn(); emit();
  return { ok: true };
}

export async function updateUser(patch) {
  if (!profile) return;
  const row = {};
  if ('year' in patch) row.year = +patch.year;
  if ('phone' in patch) row.phone = patch.phone;
  if ('name' in patch) row.full_name = patch.name;
  check(await sb.from('profiles').update(row).eq('id', uidNow()));
  Object.assign(profile, row); setUserFromProfile(); emit();
}

export async function signOut() {
  await sb.auth.signOut();
  session = null; clearPrivate(); S.pending = null; saveDevice(); emit();
}

// ---------------------------------------------------------------------------
// Admin sign-in: email code, then the database checks the invite
// ---------------------------------------------------------------------------
let adminEmail = '';
export const adminState = () => ({ signedIn: !!session, role, scope: role === 'owner' ? 'Everything' : adminScope, name: session ? session.user.email : '', email: session ? session.user.email : '', demo: false });

export async function adminStartSignIn(email, password) {
  adminEmail = email.trim().toLowerCase();
  if (!EMAIL_CODES) {
    let { data, error } = await sb.auth.signInWithPassword({ email: adminEmail, password });
    // First time: an invited admin has no account yet, so create one with this password.
    if (error && /invalid login credentials/i.test(error.message)) {
      const { data: inv } = await sb.rpc('is_invited', { p_email: adminEmail });
      if (inv) ({ data, error } = await sb.auth.signUp({ email: adminEmail, password }));
    }
    if (error) return { sent: false, error: passwordError(error) };
    if (!data.session) return { sent: false, error: 'Supabase is asking for email confirmation. Turn off "Confirm email" in Supabase (see SETUP.md), then try again.' };
    session = data.session;
    const r = await adminClaim();
    return r.ok ? { sent: false, signedIn: true } : { sent: false, error: r.error };
  }
  const { error } = await sb.auth.signInWithOtp({ email: adminEmail, options: { shouldCreateUser: true } });
  return error ? { sent: false, error: otpError(error) } : { sent: true };
}

export async function adminVerify(code) {
  const { data, error } = await sb.auth.verifyOtp({ email: adminEmail, token: code, type: 'email' });
  if (error) return { ok: false, error: /expired/i.test(error.message) ? 'That code has expired. Send a new one.' : 'That code doesn\'t match. Check the latest email.' };
  session = data.session;
  return adminClaim();
}

/** Already signed in (e.g. from the student app): check for an admin role or an invite. */
export async function adminClaim() {
  const r = await rpc('claim_admin').catch(() => null);
  if (!r) return { ok: false, error: 'This email isn\'t an admin. Ask the owner to invite it in Admins & roles.' };
  await loadSignedIn(); emit();
  return { ok: true, role: r };
}

export async function adminSignOut() { await signOut(); }

export async function adminStats() { return role ? rpc('admin_stats') : null; }

// ---------------------------------------------------------------------------
// Practice quizzes (questions come from the database without answers)
// ---------------------------------------------------------------------------
export function getAttempt(courseId, topic, mode) {
  const a = c.quiz.attempts.find((x) => x.courseId === courseId && x.topic === topic && x.mode === mode);
  return a ? { id: a.id, q: a.q, total: a.total } : null;
}

/** Run jobs with at most `limit` at once. */
async function pool(jobs, limit) {
  const results = [];
  let i = 0;
  const worker = async () => { while (i < jobs.length) { const k = i++; results[k] = await jobs[k]().then((v) => ({ ok: true, v }), (e) => ({ ok: false, e })); } };
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
  return results;
}

/**
 * Build a fresh question set: unseen approved questions first. When a topic
 * runs out, Claude writes new ones for this student (live, unreviewed).
 * topic is 1-based. opts.onStatus(text) shows progress while questions are written.
 */
export async function startQuiz(courseId, topic, mode, opts = {}) {
  const args = { p_course: courseId, p_topic: topic, p_mode: mode, p_allow_short: false };
  let r = await rpc('start_quiz', args);
  let note = '';
  if (r.status === 'short' && !AI_ENABLED) {
    // AI off: reuse questions seen before, then accept a shorter set.
    r = await rpc('start_quiz', { ...args, p_allow_short: true });
    if (r.status === 'ok') note = 'You\'ve seen most of this topic\'s questions, so some repeat. New ones are added regularly.';
  } else if (r.status === 'short') {
    const jobs = [];
    r.needs.forEach((need) => { for (let left = need.count; left > 0; left -= 10) { const n = Math.min(10, left); jobs.push(() => callFn('live-questions', { topic_id: need.topic_id, count: n })); } });
    let done = 0;
    if (opts.onStatus) opts.onStatus('Writing new questions for you… this can take a minute.');
    const res = await pool(jobs.map((j) => () => j().finally(() => { done++; if (opts.onStatus) opts.onStatus('Writing new questions for you… ' + Math.round(done / jobs.length * 100) + '%'); })), 4);
    const failed = res.filter((x) => !x.ok);
    if (failed.length) {
      console.warn('QuoRoom: some live questions could not be written', failed.map((f) => f.e.message));
      note = 'Not enough new questions for every topic yet, so this set may repeat some you\'ve seen or be shorter.';
    }
    r = await rpc('start_quiz', args);
    if (r.status === 'short') r = await rpc('start_quiz', { ...args, p_allow_short: true });
  }
  if (r.status === 'empty') throw new Error('No questions for this topic yet. Check back once the slides are up.');
  mergeAnswers(r);
  c.quiz.attempts = c.quiz.attempts.filter((x) => !(x.courseId === courseId && x.topic === topic && x.mode === mode))
    .concat([{ id: r.id, courseId, topic, mode, q: 0, total: r.questions.length }]);
  return { ...r, note };
}

export async function resumeQuiz(courseId, topic, mode) {
  const a = getAttempt(courseId, topic, mode);
  if (!a) return null;
  const r = await rpc('get_attempt', { p_id: a.id });
  if (!r) { await loadQuizState(); return null; }
  mergeAnswers(r);
  return { ...r, courseId, topic, mode };
}

/**
 * The database keeps multiple-choice picks (answers, numbers) and typed answers
 * (responses) apart. The app uses one list: a number for multiple choice, a list
 * of texts for fill-in, and a list per part for a case study.
 */
function mergeAnswers(r) {
  r.deadline = r.deadline ? Date.parse(r.deadline) : null;
  const picks = r.answers || [], typed = Array.isArray(r.responses) ? r.responses : [];
  r.questions.forEach((q) => { if (!q.kind) q.kind = 'mcq'; });
  r.answers = r.questions.map((q, i) => (q.kind === 'mcq' ? (picks[i] == null ? null : picks[i]) : typed[i] == null ? null : typed[i]));
}
const splitAnswers = (answers) => ({
  picks: answers.map((a) => (typeof a === 'number' ? a : null)),
  typed: answers.map((a) => (Array.isArray(a) ? a : null))
});
let hasV5 = true; // false until supabase/v5-fill-in.sql has been run
const missingFn = (e) => /Could not find the function|PGRST202|does not exist/i.test((e && (e.message + ' ' + (e.code || ''))) || '');

/** Start the countdown for a fresh attempt. The database keeps the end time, so it survives leaving or switching phones. */
export async function setDeadline(attempt, seconds) {
  const local = Date.now() + seconds * 1000;
  try { const t = await rpc('set_attempt_deadline', { p_id: attempt.id, p_seconds: Math.round(seconds) }); return t ? Date.parse(t) : local; }
  catch (e) { return local; }
}

let saveTimer = null;
let saveArgs = null;
async function flushSave() {
  clearTimeout(saveTimer); saveTimer = null;
  const a = saveArgs; saveArgs = null;
  if (!a) return;
  const { picks, typed } = splitAnswers(a.answers);
  if (hasV5) {
    const { error } = await sb.rpc('save_progress_v5', { p_id: a.id, p_answers: picks, p_responses: typed, p_current: a.current });
    if (!error) return;
    if (!missingFn(error)) return;
    hasV5 = false;
  }
  await sb.rpc('save_progress', { p_id: a.id, p_answers: picks, p_current: a.current });
}

/** Save answers and position (batched, so tapping fast doesn't flood the network). */
export function saveAttempt(attempt) {
  const s = c.quiz.attempts.find((x) => x.id === attempt.id);
  if (s) s.q = attempt.q;
  saveArgs = { id: attempt.id, answers: attempt.answers.map((x) => (Array.isArray(x) ? JSON.parse(JSON.stringify(x)) : x)), current: attempt.q };
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 600);
}
window.addEventListener('pagehide', () => { if (saveArgs) flushSave(); });

/** Mark an attempt. opts.answeredAt (ms): when it was answered offline. */
export async function finishAttempt(attempt, opts = {}) {
  clearTimeout(saveTimer); saveTimer = null; saveArgs = null;
  const { picks, typed } = splitAnswers(attempt.answers);
  let r;
  try { r = await rpc('finish_attempt_v6', { p_id: attempt.id, p_answers: picks, p_responses: typed, p_answered_at: opts.answeredAt ? new Date(opts.answeredAt).toISOString() : null }); }
  catch (e) {
    if (!missingFn(e)) throw e;
    try { r = await rpc('finish_attempt_v5', { p_id: attempt.id, p_answers: picks, p_responses: typed }); }
    catch (e2) { if (!missingFn(e2)) throw e2; r = await rpc('finish_attempt', { p_id: attempt.id, p_answers: picks }); }
  }
  await Promise.all([loadQuizState(), loadProgress().catch(() => {}), loadMistakes().catch(() => {})]);
  saveSnapshot();
  return { ...r, id: attempt.id, courseId: attempt.courseId, topic: attempt.topic, mode: attempt.mode, challenge: attempt.challenge || null, pct: r.total ? Math.round(r.right / r.total * 100) : null };
}

function scores(filter) {
  const s = c.quiz.results.filter(filter).map((r) => r.pct).filter((p) => p != null);
  return s.length ? Math.max(...s) : null;
}
export const bestScore = (courseId, topic, mode) => scores((r) => r.courseId === courseId && r.topic === topic && r.mode === mode);
export const courseScore = (courseId) => scores((r) => r.courseId === courseId);
export const quizzesFinished = () => c.quiz.results.length;
export const hasReported = (qid) => c.quiz.reported.has(qid);

// ---------------------------------------------------------------------------
// Reminders (student)
// ---------------------------------------------------------------------------
export async function addReminder(r) {
  const row = check(await sb.from('reminders').insert({ title: r.title, date: r.date }).select().single());
  S.reminders = S.reminders.concat([{ id: row.id, title: row.title, date: row.date }]); emit();
}
export async function removeReminder(id) {
  S.reminders = S.reminders.filter((r) => r.id !== id); emit();
  check(await sb.from('reminders').delete().eq('id', id));
}

// ===========================================================================
//  v6: Mistake Notebook, badges and streaks, CWA plan, Study Rooms, live
//  quizzes, "Want to try too?" links, room reports.
//  Needs supabase/v6-features.sql. Until it has run, these features show as
//  empty instead of breaking the app.
// ===========================================================================
const v6 = { progress: null, mistakes: [] };
const cacheKey = (k) => 'quoroom.' + k + '.' + (uidNow() || 'x');
function keep(k, v) { try { localStorage.setItem(cacheKey(k), JSON.stringify(v)); } catch (e) { /* full */ } }
function kept(k) { try { return JSON.parse(localStorage.getItem(cacheKey(k))); } catch (e) { return null; } }

// ---------- Badges and streak ----------
async function loadProgress() {
  try { v6.progress = await rpc('my_progress'); keep('progress', v6.progress); }
  catch (e) { v6.progress = kept('progress'); if (!missingFn(e) && !/connection/i.test(e.message)) throw e; }
}
export const getProgress = () => v6.progress || kept('progress') || { streak: { current: 0, best: 0, rest: 0, today: false }, badges: [], days: [] };
export async function refreshProgress() { await loadProgress(); emit(); return getProgress(); }

// ---------- Mistake Notebook (kept on the phone too, for offline review) ----------
async function loadMistakes() {
  try {
    v6.mistakes = (await rpc('my_mistakes')).map((m) => ({ ...m, at: Date.parse(m.at) }));
    keep('mistakes', v6.mistakes);
  } catch (e) { v6.mistakes = kept('mistakes') || []; if (!missingFn(e) && !/connection/i.test(e.message)) throw e; }
}
export const getMistakes = () => v6.mistakes.length ? v6.mistakes : kept('mistakes') || [];
export async function refreshMistakes() { await loadMistakes(); emit(); return getMistakes(); }
export async function setMistake(id, tag, note) {
  const m = v6.mistakes.find((x) => x.id === id);
  if (m) { m.tag = tag || null; m.note = (note || '').trim() || null; keep('mistakes', v6.mistakes); }
  await rpc('set_mistake', { p_question: id, p_tag: tag || null, p_note: note || '' });
}
export async function drillFinish(results) {
  const r = await rpc('drill_finish', { p_results: results });
  await Promise.all([loadMistakes(), loadProgress()]); emit();
  return r;
}

// ---------- CWA Planner (saved on the account) ----------
export const getPlan = () => (profile && profile.cwa_plan) || null;
export async function savePlan(plan) {
  if (!profile) return;
  profile.cwa_plan = plan;
  const { error } = await sb.from('profiles').update({ cwa_plan: plan }).eq('id', uidNow());
  if (error && !/cwa_plan/.test(error.message)) throw friendly(error);
}

// ---------- Study Rooms ----------
export const myUserId = () => uidNow();
export const roomsHome = () => rpc('rooms_home');
export const acceptRoomRules = () => rpc('rooms_accept_rules');
export const createRoom = ({ name, open, about, courseId }) => rpc('room_create', { p_name: name, p_open: open !== false, p_about: about || null, p_course: courseId || null });
export const joinRoom = ({ id, code }) => rpc('room_join', { p_room: id || null, p_code: code || null });
export const leaveRoom = (id) => rpc('room_leave', { p_room: id });
export const removeFromRoom = (id, userId) => rpc('room_remove', { p_room: id, p_user: userId });
export const roomMembers = (id) => rpc('room_members_list', { p_room: id });
const mapMsg = (r) => ({ id: r.id, userId: r.user_id, name: r.name, body: r.deleted ? '' : r.body, link: r.link || null, kind: r.kind, deleted: !!r.deleted, at: r.created_at, mine: !!r.user_id && r.user_id === uidNow() });
export async function roomMessages(id, before) {
  let q = sb.from('room_messages').select('*').eq('room_id', id).order('created_at', { ascending: false }).limit(30);
  if (before) q = q.lt('created_at', before);
  return check(await q).reverse().map(mapMsg);
}
export const sendMessage = async (id, body, link) => mapMsg(await rpc('room_send', { p_room: id, p_body: body, p_link: link || null }));
export const markRoomRead = (id) => rpc('room_read', { p_room: id });
export const reportMessage = (msgId, reason) => rpc('room_report', { p_message: msgId, p_reason: reason });
export async function setMute(userId, on) {
  if (on) check(await sb.from('room_mutes').upsert({ user_id: uidNow(), muted: userId }));
  else check(await sb.from('room_mutes').delete().eq('user_id', uidNow()).eq('muted', userId));
}
/**
 * New and changed messages in an open room, through Supabase Realtime.
 * Only connected while the room is open; the app also refreshes on a timer
 * in data-light mode or if the live connection drops.
 */
export function subscribeRoom(id, onMessage, onStatus) {
  const ch = sb.channel('room-' + id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'room_messages', filter: 'room_id=eq.' + id }, (p) => { if (p.new && p.new.id) onMessage(mapMsg(p.new)); })
    .subscribe((status) => { if (onStatus) onStatus(status); });
  return () => { sb.removeChannel(ch); };
}

// ---------- Live quiz ----------
export const liveCreate = (roomId, courseId, topics, count) => rpc('live_create', { p_room: roomId, p_course: courseId, p_topics: topics, p_count: count });
export const liveJoin = (id) => rpc('live_join', { p_quiz: id });
export const liveStart = (id) => rpc('live_start', { p_quiz: id });
export const liveEnd = (id) => rpc('live_end', { p_quiz: id });
export const liveState = (id) => rpc('live_state', { p_quiz: id });
export const liveAnswer = (id, q, choice) => rpc('live_answer', { p_quiz: id, p_q: q, p_choice: choice });

// ---------- "Want to try too?" links ----------
export const challengeCreate = (attemptId, show) => rpc('challenge_create', { p_attempt: attemptId, p_show: show !== false });
export const challengeInfo = (code) => rpc('challenge_info', { p_code: code });
export async function challengeStart(code) {
  const r = await rpc('challenge_start', { p_code: code });
  mergeAnswers(r);
  return { ...r, challenge: code };
}
export const challengeCompare = (code) => rpc('challenge_compare', { p_code: code });
export const challengeShare = (code, on) => rpc('challenge_share', { p_code: code, p_on: !!on });
export const myChallenges = () => rpc('my_challenges').catch(() => []);

// ---------- Admin: room reports ----------
export const roomReports = () => rpc('admin_room_reports');
export const moderateMessage = (msgId, action, days) => rpc('admin_moderate', { p_message: msgId, p_action: action, p_days: days == null ? null : days });
export const unbanUser = (userId) => rpc('admin_unban', { p_user: userId });
