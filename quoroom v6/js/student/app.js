// QuoRoom student app
import B from '../services/backend.js';
import { html, raw, icon, delegate, sel, when } from '../core/html.js';
import { showSpecs, markQuestion, numberBoxes } from '../core/marking.js';
import { quizTotal, quizMix, quizLabel, cwaClass, weightedAverage, signupErrors, currentSemester, todayISO, fmtDate, relativeDay, weekOf, daysBetween } from '../core/rules.js';
import { medalSvg, BADGES, BADGE_ORDER, shelf } from '../core/medals.js';
import { TARGETS, neededAverage, bestReachable, splitTargets, classFor } from '../core/planner.js';
import * as OFF from './offline.js';

const root = document.getElementById('app');

// UI-only state. Saved data lives in the backend module.
const ui = {
  tab: 'home', submitted: false, code: '', codeErr: '', resent: false, devCode: '', sending: false,
  resYear: null, resCourse: null, quiz: null, quizLoading: false, quizStatus: '', resume: null, rep: null, result: null, finishing: false,
  signin: false, sendErr: '', s_email: '',
  installOpen: false, platform: null, toast: '', rTitle: '', rDate: '',
  f_name: '', f_email: '', f_phone: '', f_college: '', f_programme: '', f_year: '', f_pw: '', s_pw: '',
  // v6
  cwaView: 'hub', nbCourse: null, nbTopic: null, nbYear: null, drill: null, noteDraft: {},
  rooms: { data: null, loading: false, err: '', open: null, msgs: [], more: false, members: null, liveId: null, live: null, draft: '' },
  sheet: null, badgeOpen: null, share: null, challenge: null, compare: null, saving: {}, usage: null, myCh: null
};
const CHAT_DELETE_NOTE = 'Messages are deleted after 30 days.';

// ---------- PWA: service worker + install prompt ----------
let deferredPrompt = null;
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; if (ui.installOpen) render(); });
window.addEventListener('appinstalled', () => { deferredPrompt = null; ui.installed = true; render(); });
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service worker not registered:', e.message)));
}

function detectPlatform() {
  const ua = navigator.userAgent || '';
  const touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/.test(ua) || touchMac) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'computer';
}

// ---------- Helpers ----------
const st = () => B.getStudent();
const user = () => st().user;
const screen = () => (user() ? 'home' : B.needsProfile() ? 'signup' : st().pending ? 'verify' : ui.signin ? 'signin' : 'signup');
const collegeShort = (c) => (c ? c.name.replace(/^.*\((.*)\)$/, '$1') : '');
let toastTimer = null;
function toast(msg) { ui.toast = msg; render(); clearTimeout(toastTimer); toastTimer = setTimeout(() => { ui.toast = ''; render(); }, 3200); }

function context() {
  const u = user();
  const progLen = B.programmeLength(u.programme);
  const curYear = Math.min(+u.year || 1, progLen);
  const events = B.getEvents();
  const sem = currentSemester(events);
  return { u, progLen, curYear, events, sem, college: B.getCollege(u.college) };
}

function audienceMatch(aud, u) {
  const col = B.getCollege(u.college);
  return aud === 'All students' || (col && aud === col.name) || aud === u.programme + ' (all years)' || aud === u.programme + ' · Year ' + u.year;
}

/** Courses that count towards the CWA Predictor: this year's courses in the current semester. */
function cwaCourses(c) {
  const all = B.getCourses(c.u.programme, c.curYear);
  const thisSem = all.filter((x) => x.sem === c.sem.n);
  return (thisSem.length ? thisSem : all).map((x) => ({ ...x, score: B.courseScore(x.id) }));
}

// ---------- Views ----------
function viewSignup() {
  const e = ui.submitted ? signupErrors(formValues()) : {};
  const cols = B.getColleges();
  const col = B.getCollege(ui.f_college);
  const len = ui.f_programme ? B.programmeLength(ui.f_programme) : 0;
  const finishing = B.needsProfile();
  if (finishing) delete e.email;
  if (!finishing && !B.emailCodes && ui.submitted && (ui.f_pw || '').length < 6) e.pw = 'Use at least 6 characters.';
  const bad = (k) => (e[k] ? ' bad' : '');
  const err = (k) => when(e[k], () => html`<span class="err" id="err-${k}">${e[k]}</span>`);
  return html`
  <div class="scroll">
    <header class="hero">
      <div class="brandrow"><div class="logo-tile">Q</div><span class="brand">Quo<span>Room</span></span></div>
      <h1>${finishing ? 'Finish your profile' : 'Create your account'}</h1>
      <p>${finishing ? 'You\'re signed in. Tell us your programme so we can show the right courses.' : 'Slides, topic quizzes and your CWA, all in one place. Every field is required.'}</p>
    </header>
    <form class="form" data-submit="signup" novalidate>
      ${pendingChallengeNote()}
      <div class="field"><label for="f-name">Full name</label>
        <input class="input${bad('name')}" id="f-name" autocomplete="name" placeholder="e.g. Ama Mensah" value="${ui.f_name}" data-bind="f_name">${err('name')}</div>
      ${when(!finishing, () => html`<div class="field"><label for="f-email">Email</label>
        <input class="input${bad('email')}" id="f-email" type="email" autocomplete="email" inputmode="email" placeholder="you@gmail.com" value="${ui.f_email}" data-bind="f_email">${err('email')}</div>`)}
      <div class="field"><label for="f-phone">Contact number</label>
        <input class="input${bad('phone')}" id="f-phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="024 123 4567" value="${ui.f_phone}" data-bind="f_phone">${err('phone')}</div>
      <div class="field"><label for="f-college">College</label>
        <select class="input${bad('college')}" id="f-college" data-bind="f_college" data-change="pickCollege">
          <option value="">Select your college</option>
          ${cols.map((c) => html`<option value="${c.id}"${raw(sel(ui.f_college, c.id))}>${c.name}</option>`)}
        </select>${err('college')}</div>
      <div class="field"><label for="f-prog">Programme</label>
        <select class="input${bad('programme')}" id="f-prog" data-bind="f_programme" data-change="pickProgramme" ${col ? '' : 'disabled'}>
          <option value="">${col ? 'Select your programme' : 'Choose a college first'}</option>
          ${(col ? col.progs : []).map((p) => html`<option value="${p}"${raw(sel(ui.f_programme, p))}>${p}</option>`)}
        </select>${err('programme')}</div>
      <div class="field"><label for="f-year">Current year</label>
        <select class="input${bad('year')}" id="f-year" data-bind="f_year" ${ui.f_programme ? '' : 'disabled'}>
          <option value="">${ui.f_programme ? 'Select your year' : 'Choose a programme first'}</option>
          ${Array.from({ length: len }, (_, i) => html`<option value="${i + 1}"${raw(sel(ui.f_year, i + 1))}>Year ${i + 1}</option>`)}
        </select>${err('year')}</div>
      ${when(!finishing && !B.emailCodes, () => html`<div class="field"><label for="f-pw">Password</label>
        <input class="input${bad('pw')}" id="f-pw" type="password" autocomplete="new-password" placeholder="At least 6 characters" value="${ui.f_pw}" data-bind="f_pw">${err('pw')}</div>`)}
      ${when(ui.sendErr, () => html`<span class="err" role="alert">${ui.sendErr}</span>`)}
      <button type="submit" class="btn" style="margin-top:6px" ${ui.sending ? 'disabled' : ''}>${ui.sending ? (finishing ? 'Saving…' : B.emailCodes ? 'Sending code…' : 'Creating account…') : finishing ? 'Save and continue' : 'Sign up'}</button>
      ${finishing ? html`<button type="button" class="btn-text" data-click="signOut">Use a different email</button>`
        : html`${when(B.emailCodes, () => html`<p class="hint">We'll send a 6-digit code to your email to confirm it's you.</p>`)}
      <div class="resend-row"><span>Already have an account?</span><button type="button" class="btn-text" data-click="showSignin">Sign in</button></div>`}
    </form>
  </div>`;
}

function viewSignin() {
  return html`
  <div class="scroll">
    <header class="hero">
      <div class="brandrow"><div class="logo-tile">Q</div><span class="brand">Quo<span>Room</span></span></div>
      <h1>Welcome back</h1>
      <p>${B.emailCodes ? 'Sign in with the email you used to sign up. We\'ll send you a 6-digit code. No password needed.' : 'Sign in with the email and password you used to sign up.'}</p>
    </header>
    <form class="form" data-submit="signin" novalidate>
      ${pendingChallengeNote()}
      <div class="field"><label for="s-email">Email</label>
        <input class="input${ui.sendErr ? ' bad' : ''}" id="s-email" type="email" autocomplete="email" inputmode="email" placeholder="you@gmail.com" value="${ui.s_email}" data-bind="s_email">
        </div>
      ${when(!B.emailCodes, () => html`<div class="field"><label for="s-pw">Password</label>
        <input class="input${ui.sendErr ? ' bad' : ''}" id="s-pw" type="password" autocomplete="current-password" value="${ui.s_pw}" data-bind="s_pw"></div>`)}
      ${when(ui.sendErr, () => html`<span class="err" role="alert">${ui.sendErr}</span>`)}
      <button type="submit" class="btn" ${ui.sending ? 'disabled' : ''}>${B.emailCodes ? (ui.sending ? 'Sending code…' : 'Send me a code') : ui.sending ? 'Signing in…' : 'Sign in'}</button>
      <div class="resend-row"><span>New to QuoRoom?</span><button type="button" class="btn-text" data-click="showSignup">Create an account</button></div>
    </form>
  </div>`;
}

function formValues() {
  return { name: ui.f_name, email: ui.f_email, phone: ui.f_phone, college: ui.f_college, programme: ui.f_programme, year: ui.f_year };
}

function viewVerify() {
  const p = st().pending;
  return html`
  <div class="scroll">
    <header class="hero hero-sm">
      <button type="button" class="back-dark" data-click="backToSignup">${icon('back', 18)}${p.kind === 'signin' ? 'Change email' : 'Change details'}</button>
      <div class="inner">
        <div class="mail-badge">${icon('mail', 26)}</div>
        <h1>Check your email</h1>
        <p>Enter the 6-digit code we sent to <strong style="color:#fff">${p.email}</strong></p>
      </div>
    </header>
    <form class="form" data-submit="verify" novalidate style="padding:28px 24px;gap:14px">
      <label class="lbl" for="f-code">Verification code</label>
      <input class="input code-input${ui.codeErr ? ' bad' : ''}" id="f-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" value="${ui.code}" data-bind="code">
      ${when(ui.codeErr, () => html`<span class="err">${ui.codeErr}</span>`)}
      <button type="submit" class="btn" ${ui.sending ? 'disabled' : ''}>${ui.sending ? 'Checking…' : 'Verify and continue'}</button>
      <div class="resend-row"><span>Didn't get it?</span><button type="button" class="btn-text" data-click="resend">Resend code</button></div>
      ${when(ui.resent, () => html`<p class="ok-text">A new code is on its way. Check spam too.</p>`)}
      ${when(ui.devCode, () => html`<p class="note-dev">Email isn't connected yet, so here is your code:<br><strong>${ui.devCode}</strong></p>`)}
    </form>
  </div>`;
}

const TITLES = { home: 'Your programme', res: 'Slides & Resources', quiz: 'Practice Quizzes', note: 'Mistake Notebook', rooms: 'Study Rooms', cwa: 'CWA Tools', prog: 'Progress & Badges', cal: 'Academic Calendar' };
// [tab, phone label, laptop label, icon, laptop-only]
const NAV = [['home', 'Home', 'Home', 'home'], ['res', 'Slides', 'Slides & Resources', 'slides'], ['quiz', 'Quizzes', 'Practice Quizzes', 'quiz'],
  ['note', 'Notebook', 'Mistake Notebook', 'book'], ['rooms', 'Rooms', 'Study Rooms', 'users'],
  ['cwa', 'CWA', 'CWA Tools', 'chart', true], ['prog', 'Progress', 'Progress & Badges', 'medal', true], ['cal', 'Calendar', 'Academic Calendar', 'cal', true]];

// ---------- Data-light mode ----------
/** On when the student turns it on, or (Auto) when the phone's Data Saver is on or the network is 2G. */
function liteOn() {
  const v = st().lite || 'auto';
  if (v === 'on') return true;
  if (v === 'off') return false;
  const c = navigator.connection;
  return !!(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || '')));
}
function rememberLite() { try { localStorage.setItem('quoroom.lite', liteOn() ? '1' : '0'); } catch (e) { /* ignore */ } }

// ---------- Notebook helpers ----------
const today = () => todayISO();
const isDue = (m) => m.status !== 'mastered' && m.due && m.due <= today();
const dueMistakes = () => B.getMistakes().filter(isDue);

function viewHome() {
  const c = context();
  const body = { home: tabHome, res: tabBrowse, quiz: tabBrowse, note: tabNotebook, rooms: tabRooms, cwa: tabCwaTools, prog: tabProgress, cal: tabCalendar }[ui.tab](c);
  const extraTab = NAV.find((n) => n[0] === ui.tab && n[4]);
  const offline = !OFF.online();
  return html`
  <header class="topbar">
    <div class="row"><span class="brand">Quo<span>Room</span></span>
      <span class="row-r">${when(offline, () => html`<span class="pill-dark pill-off">${icon('wifi', 14)}Offline</span>`)}${when(liteOn() && !offline, () => html`<span class="pill-dark pill-lite">${icon('leaf', 14)}Data-light</span>`)}<span class="pill-dark">Year ${c.curYear} · Semester ${c.sem.n}</span></span></div>
    ${when(extraTab, () => html`<button type="button" class="hdr-back" data-click="go" data-tab="home">${icon('back', 16)}Home</button>`)}
    <h1>${TITLES[ui.tab]}</h1>
    <p>${c.u.programme} · ${collegeShort(c.college)}</p>
  </header>
  ${when(offline, () => html`<div class="offline-bar" role="status">You're offline. Showing what's saved on this phone.</div>`)}
  <main class="scroll" id="main"><div class="content">${pendingBanner()}${body}</div></main>
  <nav class="tabbar" aria-label="Sections">
    <div class="side-brand"><div class="logo-tile">Q</div><span class="brand">Quo<span>Room</span></span></div>
    ${NAV.map(([k, label, long, ic, extra]) => html`<button type="button" class="${extra ? 'nav-extra' : ''}" data-click="go" data-tab="${k}" ${ui.tab === k ? raw('aria-current="page"') : ''}>${icon(ic, 20)}<span class="lbl-s">${label}</span><span class="lbl-l">${long}</span>${when(k === 'note' && dueMistakes().length, () => html`<span class="nav-dot" aria-label="${dueMistakes().length} due"></span>`)}</button>`)}
    <button type="button" class="nav-extra nav-lite" data-click="cycleLite">${icon('leaf', 20)}<span class="lbl-l">Data-light: ${(st().lite || 'auto') === 'auto' ? 'Auto (' + (liteOn() ? 'on' : 'off') + ')' : liteOn() ? 'On' : 'Off'}</span></button>
    <div class="side-foot"><strong>${c.u.name}</strong><span>${c.u.programme} · Year ${c.curYear}</span></div>
  </nav>
  ${when(ui.installOpen, viewInstall)}
  ${when(ui.sheet, viewSheet)}`;
}

/** "1 quiz waiting to be marked" while offline answers wait for a connection. */
function pendingBanner() {
  const n = OFF.pending().length;
  if (!n) return '';
  return html`<div class="wait-card"><strong>${n} quiz${n > 1 ? 'zes' : ''} waiting to be marked</strong><span>${OFF.online() ? 'Marking now…' : 'Your answers are saved. They\'ll be marked as soon as you\'re back online, and your score, badges and mistakes appear then.'}</span></div>`;
}

function tabHome(c) {
  const courses = cwaCourses(c);
  const done = courses.filter((x) => x.score != null).length;
  const locked = !courses.length || done < courses.length;
  const cwa = weightedAverage(courses.filter((x) => x.score != null));
  const todayS = todayISO();
  const next = c.events.find((e) => !e.draft && e.date >= todayS && audienceMatch(e.aud, c.u));
  const weekLine = (c.sem.week ? 'Week ' + c.sem.week + ' now' : 'Semester starts ' + relativeDay(c.sem.start)) + (next ? ' · ' + next.title + ' ' + relativeDay(next.date) : '');
  const ann = B.getAnnouncements().find((a) => audienceMatch(a.aud, c.u));
  const prog = B.getProgress();
  const s = prog.streak || { current: 0 };
  const nBadges = Object.values(shelf(prog.badges)).reduce((n, b) => n + b.count, 0);
  const mistakes = B.getMistakes();
  const due = mistakes.filter(isDue);
  const dueCourses = Array.from(new Set(due.map((m) => (B.findCourse(m.courseId) || {}).code || (B.findCourse(m.courseId) || {}).name).filter(Boolean))).slice(0, 3);
  const rd = ui.rooms.data;
  const unread = rd ? [rd.lounge].concat(rd.mine || []).reduce((n, r) => n + (r ? r.unread : 0), 0) : 0;
  const liveNow = rd && OFF.online() ? [rd.lounge].concat(rd.mine || []).find((r) => r && r.live) : null;
  maybeLoadRooms();
  return html`
    ${challengeCard()}
    <span class="chip chip-green" style="align-self:flex-start;padding:4px 10px">${icon('check', 14)}Akwaaba, ${c.u.name.trim().split(/\s+/)[0]}</span>
    ${when(ann, () => html`<div class="ann">${icon('bell', 20)}<div><strong>${ann.title}</strong><p>${ann.body}</p><small>${new Date(ann.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</small></div></div>`)}
    <div class="streak-row">
      <button type="button" class="streak-card" data-click="go" data-tab="prog">${icon('flame', 24)}<span><strong>${s.current ? s.current + '-day streak' : 'Start a streak'}</strong><small>${s.today ? 'Done for today. See you tomorrow!' : s.current ? 'One quiz today keeps it going' : 'Finish one quiz a day to build it'}</small></span></button>
      <button type="button" class="badge-count" data-click="go" data-tab="prog" aria-label="${nBadges} badges">${raw(medalSvg('gold', 26))}<strong>${nBadges}</strong></button>
    </div>
    ${when(due.length, () => html`<button type="button" class="due-card" data-click="startDrill">${icon('repeat', 22)}<span><strong>${due.length} mistake${due.length > 1 ? 's' : ''} due for review</strong><small>${dueCourses.join(' · ')}${dueCourses.length ? ' · ' : ''}about ${Math.max(1, Math.round(Math.min(due.length, 15) * 0.4))} min</small></span><span class="chip chip-solid">Drill</span></button>`)}
    ${when(liveNow, () => html`<button type="button" class="live-card" data-click="openLive" data-id="${liveNow.live.id}" data-room="${liveNow.id}"><span class="live-dot"></span><span><strong>Live quiz ${liveNow.live.status === 'lobby' ? 'starting' : 'on now'}</strong><small>${liveNow.live.label} · ${liveNow.name}</small></span><span class="chip chip-go">Join</span></button>`)}
    <div class="tiles">
      <button type="button" class="tile" data-click="go" data-tab="res">${icon('slides', 26)}<strong>Slides &amp; Resources</strong><span>${OFF.savedFiles().length ? OFF.savedFiles().length + ' saved offline' : 'Lecture slides for every course'}</span></button>
      <button type="button" class="tile" data-click="go" data-tab="quiz">${icon('quiz', 26)}<strong>Practice Quizzes</strong><span>From slides and past questions</span></button>
      <button type="button" class="tile" data-click="go" data-tab="note">${icon('book', 26)}<strong>Mistake Notebook</strong><span>${mistakes.length ? mistakes.length + ' saved · ' + (due.length ? due.length + ' due' : 'none due') : 'Wrong answers land here'}</span></button>
      <button type="button" class="tile" data-click="go" data-tab="rooms">${icon('users', 26)}<strong>Study Rooms</strong><span class="${unread ? 'good' : ''}">${unread ? unread + ' new message' + (unread > 1 ? 's' : '') : 'Chat and quiz with your class'}</span></button>
      <button type="button" class="tile" data-click="go" data-tab="cwa">${icon('chart', 26)}<strong>CWA Tools</strong><span class="${locked ? '' : 'good'}">${locked ? 'Predictor · Planner' : 'Predicted ' + cwa.toFixed(1)}</span></button>
      <button type="button" class="tile" data-click="go" data-tab="prog">${icon('medal', 26)}<strong>Progress &amp; Badges</strong><span>Year ${c.curYear} of ${c.progLen} · ${nBadges} badge${nBadges === 1 ? '' : 's'}</span></button>
    </div>
    <button type="button" class="tile-wide" data-click="go" data-tab="cal">${icon('cal', 26)}<span><strong>Academic Calendar</strong><small>${weekLine}</small></span></button>
    ${when(!isStandalone(), () => html`<button type="button" class="btn-outline" data-click="openInstall">Install QuoRoom on this device</button>`)}`;
}

function kindPills(kinds, kind) {
  return html`<div class="pills" role="tablist" aria-label="Show">${kinds.map(([k, l]) => html`<button type="button" class="pill" role="tab" aria-selected="${kind === k}" data-click="resKind" data-k="${k}">${l}</button>`)}</div>`;
}
function yearPills(c) {
  const year = ui.resYear || c.curYear;
  return html`
    <div class="pills" role="tablist" aria-label="Year">
      ${Array.from({ length: c.progLen }, (_, i) => html`<button type="button" class="pill" role="tab" aria-selected="${i + 1 === year}" data-click="pickYear" data-year="${i + 1}">Year ${i + 1}</button>`)}
    </div>`;
}

function tabBrowse(c) {
  if (ui.tab === 'quiz' && (ui.quiz || ui.quizLoading)) return viewQuiz();
  if (ui.tab === 'quiz' && ui.result) return viewResult();
  const year = ui.resYear || c.curYear;
  const courses = B.getCourses(c.u.programme, year);
  const course = ui.resCourse ? courses.find((x) => x.id === ui.resCourse) : null;
  if (!course) {
    const sample = B.isSampleCourses(c.u.programme, year);
    if (!courses.length) return html`${yearPills(c)}<div class="empty-card">${icon('file', 28)}<strong>No Year ${year} courses yet</strong><span>Courses appear here once they're added for ${c.u.programme}.</span></div>`;
    return html`
      ${yearPills(c)}
      <span class="caption">Year ${year} courses, highest credit hours first</span>
      <div class="course-grid">${courses.map((x) => {
        const nt = B.getTopics(x.id).length;
        const ups = B.getUploads(x.id); const nRef = ups.filter((u) => u.kind === 'Reference material').length, nPast = ups.filter((u) => u.kind === 'Past questions').length;
        const sub = ui.tab === 'quiz' ? nt + ' topic tests' : ups.filter((u) => u.kind === 'Slides').length + ' slide files' + (nRef ? ' · ' + nRef + ' reference' : '') + (nPast ? ' · ' + nPast + ' past questions' : '') + (nRef || nPast ? '' : ' · ' + nt + ' topics');
        return html`<button type="button" class="course" data-click="openCourse" data-id="${x.id}">
          <span class="crbox"><strong>${x.cr}</strong><span>credits</span></span>
          <span class="txt"><strong>${x.name}</strong><span>${sub}</span></span>${icon('chevron', 18)}</button>`;
      })}</div>
      ${when(sample, () => html`<p class="small-note">Sample courses. Real course names and credit hours appear once they're uploaded.</p>`)}`;
  }
  const topics = B.getTopics(course.id);
  const head = html`
    <button type="button" class="linkback" data-click="backToCourses">${icon('back', 16)}Year ${year} courses</button>
    <div class="course-head"><strong>${course.name}</strong><span>${course.cr} credit hours</span></div>`;
  if (!topics.length) return html`${head}<div class="empty-card">${icon('quiz', 28)}<strong>Topics not added yet</strong><span>Slides and quizzes for this course appear once its topics are set up.</span></div>`;
  if (ui.tab === 'res') {
    const fileBtn = (f) => {
      const saved = OFF.fileSaved(f.id), busy = ui.saving[f.id];
      return html`<div class="slide-file-row"><button type="button" class="slide-file" data-click="openSlide" data-id="${f.id}">${icon('file', 22)}
            <span class="txt"><strong>${f.name}</strong><span>${(f.name.split('.').pop() || 'file').toUpperCase()}${f.size ? ' · ' + OFF.mb(f.size) : ''}${f.kind === 'Reference material' ? ' · reference' : f.kind === 'Past questions' ? ' · past questions' : ''}${f.topics.length > 1 && f.topics.length < topics.length ? ' · covers topics ' + f.topics.map((n) => n + 1).join(', ') : ''}</span></span><span class="open">Open</span></button>
            <button type="button" class="save-off${saved ? ' on' : ''}" data-click="${saved ? 'unsaveFile' : 'saveFile'}" data-id="${f.id}" ${busy || (!saved && !OFF.online()) ? 'disabled' : ''} aria-label="${saved ? 'Saved offline. Tap to remove' : 'Save for offline'}" title="${saved ? 'Saved offline' : 'Save for offline'}">${icon(saved ? 'check' : 'download', 18)}<span>${busy ? '…' : saved ? 'Saved' : 'Save'}</span></button></div>`;
    };
    const all = B.getUploads(course.id);
    const kinds = [['all', 'All'], ['Slides', 'Slides'], ['Reference material', 'Reference'], ['Past questions', 'Past questions']].filter(([k]) => k === 'all' || all.some((u) => u.kind === k));
    const kind = kinds.some(([k]) => k === ui.resKind) ? ui.resKind : 'all';
    const pick = (u) => kind === 'all' || u.kind === kind;
    const refs = all.filter((u) => u.kind !== 'Slides' && pick(u));
    const wide = refs.filter((u) => !u.topics.length || u.topics.length >= topics.length);
    if (kind !== 'all' && kind !== 'Slides') {
      return html`${head}${when(kinds.length > 2, () => kindPills(kinds, kind))}<div class="slide-topic"><strong>${kind === 'Past questions' ? 'Past questions' : 'Reference material'} (${refs.length})</strong>${refs.map(fileBtn)}</div>`;
    }
    return html`${head}${when(kinds.length > 2, () => kindPills(kinds, kind))}${when(wide.length && kind === 'all', () => html`<div class="slide-topic" style="margin-bottom:12px"><strong>Reference material and past questions (whole course)</strong>${wide.map(fileBtn)}</div>`)}<div class="topic-grid">
      ${topics.map((t, i) => {
        const files = B.slidesForTopic(course.id, i).concat(kind === 'all' ? refs.filter((u) => !wide.includes(u) && u.topics.includes(i)) : []);
        return html`<div class="slide-topic"><strong>Topic ${i + 1}: ${t}</strong>
          ${files.length ? files.map(fileBtn)
          : html`<span>Slides not uploaded yet</span>`}</div>`;
      })}</div>`;
  }
  // Practice Quizzes course page
  const resumeA = ui.resume ? B.getAttempt(course.id, ui.resume.topic, ui.resume.mode) : null;
  return html`${head}
    ${when(!OFF.online(), () => html`<div class="wait-card"><strong>You're offline</strong><span>${OFF.setCount(course.id) ? 'Quizzes marked "Offline" work now. Your answers are marked when you reconnect (untimed, no speed badges).' : 'No quizzes saved for this course. Next time you\'re online, tap "Save … for offline" under a topic.'}</span></div>`)}
    <p class="note">Test one topic on its own (20 questions), or with every topic before it (20, 30, 40, 50, then 60 max; most questions come from the topic you picked). Every new attempt gets a fresh question set from the slides, reference materials and past questions.</p>
    ${when(resumeA, () => html`<div class="resume" role="dialog" aria-label="Unfinished attempt">
      <strong>Pick up where you left off?</strong>
      <span>${quizLabel(ui.resume.topic, ui.resume.mode)}: you stopped at question ${resumeA.q + 1} of ${resumeA.total}. Restart gives you a new set of questions.</span>
      <div class="two"><button type="button" class="btn-go" data-click="continueAttempt">Continue</button><button type="button" class="btn-ghost-dark" data-click="restartAttempt">Restart</button></div>
    </div>`)}
    <div class="timer-row"><label for="q-timer">Timer</label>
      <select id="q-timer" data-change="setTimerPer">${TIMER_OPTS.map(([v, l]) => html`<option value="${v}"${raw(sel(st().timerPer || 0, v))}>${l}</option>`)}</select>
      <span>${st().timerPer ? 'The test ends and is marked when time runs out, even if you leave it.' : 'Practise without a time limit, or pick one to train for exams.'}</span></div>
    <div class="topic-grid">${topics.map((t, i) => {
      const n = i + 1;
      const modes = n === 1 ? ['only'] : ['only', 'cum'];
      return html`<div class="topic-card"><strong>Topic ${n}</strong><span>${t}</span>
        ${modes.map((m) => {
          const a = B.getAttempt(course.id, n, m), best = B.bestScore(course.id, n, m);
          const label = m === 'only' ? (n === 1 ? 'Topic 1' : 'This topic only') : 'Topics 1 to ' + n;
          const detail = quizTotal(n, m) + ' questions' + (m === 'cum' ? ', ' + quizMix(n, m)[n - 1].c + ' from Topic ' + n : '');
          const chip = a ? html`<span class="chip chip-amber">Paused ${a.q + 1}/${a.total}</span>` : best != null ? html`<span class="chip chip-green">Best ${best}%</span>` : '';
          const off = m === 'only' && OFF.getSet(course.id, n);
          const offChip = off ? html`<span class="chip chip-grey">${icon('saved', 12)}Offline</span>` : '';
          const dim = !OFF.online() && !off;
          return html`<button type="button" class="mode${dim ? ' dim' : ''}" data-click="pickMode" data-topic="${n}" data-mode="${m}"><span class="txt"><strong>${label}</strong><span>${detail}</span></span>${offChip}${chip}</button>`;
        })}
        ${when(OFF.online() && !OFF.getSet(course.id, n), () => html`<button type="button" class="btn-text save-set" data-click="saveSet" data-topic="${n}" ${ui.saving['set' + n] ? 'disabled' : ''}>${icon('download', 14)}${ui.saving['set' + n] ? 'Saving…' : 'Save Topic ' + n + ' quiz for offline'}</button>`)}</div>`;
    })}</div>`;
}

// ---------- Timer and moving between questions ----------
const TIMER_OPTS = [[0, 'No timer'], [30, '30 seconds a question'], [60, '1 minute a question'], [90, '1½ minutes a question'], [120, '2 minutes a question']];
function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(r).padStart(2, '0');
}
/** Has the student given any answer to this question? */
function answered(q, a) {
  if (a == null) return false;
  if (typeof a === 'number') return true;
  const flat = (x) => (Array.isArray(x) ? x.flatMap(flat) : [x]);
  return flat(a).some((v) => v != null && String(v).trim() !== '');
}
/** Timer length: per-question seconds x question slots (each case study part counts). */
const timerSeconds = (z, per) => per * z.questions.reduce((n, q) => n + (q.kind === 'case' ? Math.max(1, (q.parts || []).length) : 1), 0);

// ---------- Fill-in and case study questions ----------
const BLANKS = /_{3,}/;
function kindChip(q) {
  if (q.kind === 'fill') { const n = (q.nums || []).length; return html`<span class="chip chip-dark kind-chip">Fill in ${n > 1 ? 'the blanks' : 'the blank'} · ${n} mark${n === 1 ? '' : 's'}</span>`; }
  if (q.kind === 'case') return html`<span class="chip chip-dark kind-chip">Case study · ${q.parts.length} parts</span>`;
  return '';
}
/** Answer boxes for one blank list. part: case part number, or null for a plain fill-in. */
function boxInput(nums, vals, part, b) {
  const v = Array.isArray(vals) ? vals[b] || '' : '';
  return html`<input class="blank${nums[b] ? ' num' : ''}" type="text" ${raw(nums[b] ? 'inputmode="decimal"' : '')} autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
    aria-label="${nums.length > 1 ? 'Blank ' + (b + 1) : 'Your answer'}" placeholder="${nums[b] ? 'number' : nums.length > 1 ? 'blank ' + (b + 1) : 'your answer'}" value="${v}" data-box="${b}" data-part="${part == null ? '' : part}">`;
}
function fillBody(q, vals, part) {
  const nums = q.nums || [];
  const bits = String(q.q).split(BLANKS);
  const inline = bits.length - 1 === nums.length && nums.length > 0;
  const text = inline
    ? html`<p class="qtext fill-text">${bits.map((t, i) => html`${t}${i < nums.length ? boxInput(nums, vals, part, i) : ''}`)}</p>`
    : html`<p class="qtext">${q.q}</p><div class="boxes">${nums.map((_, i) => boxInput(nums, vals, part, i))}</div>`;
  return html`${text}${when(part == null, () => html`<p class="hint">Type a word, short phrase or number. Capitals, spaces and punctuation don't matter, but spelling does.</p>`)}`;
}
function caseBody(q, vals) {
  const open = !ui.caseHidden;
  return html`<div class="case-box">
      <div class="between"><span class="case-label">Case study</span><button type="button" class="case-toggle" data-click="toggleCase">${open ? 'Hide case' : 'Show case'}</button></div>
      ${when(open, () => html`<p>${q.q}</p>`)}
    </div>
    ${q.parts.map((p, i) => {
      const v = Array.isArray(vals) ? vals[i] : null;
      return html`<div class="part"><span class="part-no">Part ${i + 1}</span>
        ${p.kind === 'fill' ? fillBody(p, v, i)
          : html`<p class="qtext">${p.q}</p>${p.opts.map((o, k) => html`<button type="button" class="opt" aria-pressed="${v === k}" data-click="pickPart" data-p="${i}" data-i="${k}"><b>${'ABCDEF'[k]}</b><span>${o}</span></button>`)}`}
      </div>`;
    })}
    <p class="hint">Each part is a mark. Spelling counts; capitals, spaces and punctuation don't.</p>`;
}
/** Results lines for typed answers: one line per box. */
function boxLines(blanks, yours, detail) {
  const shown = showSpecs(blanks || []);
  const ys = Array.isArray(yours) ? yours : [];
  const ok = Array.isArray(detail) ? detail : [];
  const many = shown.length > 1;
  return shown.map((acc, b) => {
    const y = String(ys[b] == null ? '' : ys[b]).trim();
    const label = many ? 'Blank ' + (b + 1) + ': ' : 'Your answer: ';
    return ok[b]
      ? html`<span class="right">${label}${y ? '“' + y + '”' : ''} · correct</span>`
      : html`<span class="wrong">${label}${y ? '“' + y + '” · not accepted' : 'left empty'}</span><span>Accepted: ${acc}</span>`;
  });
}
function reviewTyped(q, i) {
  const canReport = q.id && !q.dropped && !q.correct;
  const sent = q.id && (B.hasReported(q.id) || (ui.repDone || {})[q.id]);
  const report = canReport ? (sent ? html`<span class="report-done">Sent for checking. If an admin accepts your answer, your score is updated.</span>`
    : html`<button type="button" class="report-btn" data-click="reportResult" data-id="${q.id}">${icon('flag', 16)}My answer should be accepted</button>`) : '';
  if (q.kind === 'fill') {
    return html`<div class="review-item"><strong>${i + 1}. ${q.q}</strong>
      ${q.dropped ? html`<span class="why">Dropped from your score after checking.</span>`
      : html`${boxLines(q.blanks, q.yours, q.detail)}<span class="why">${q.got} of ${q.out} mark${q.out === 1 ? '' : 's'}.${q.why ? ' ' + q.why : ''}</span>${report}`}</div>`;
  }
  const parts = q.parts || [];
  const ys = Array.isArray(q.yours) ? q.yours : [];
  const det = Array.isArray(q.detail) ? q.detail : [];
  return html`<div class="review-item">
    <span class="chip chip-dark" style="align-self:flex-start;font-size:11px;font-weight:700">${i + 1}. Case study${q.dropped ? '' : ' · ' + q.got + ' of ' + q.out + ' marks'}</span>
    <span class="why">${q.q}</span>
    ${q.dropped ? html`<span class="why">Dropped from your score after checking.</span>` : parts.map((p, k) => html`
      <strong>${k + 1}. ${p.q}</strong>
      ${p.kind === 'fill' ? boxLines(p.blanks, ys[k], det[k])
        : det[k] ? html`<span class="right">${'ABCDEF'[ys[k]]}. ${p.opts[ys[k]]} · correct</span>`
        : html`<span class="wrong">Your answer: ${ys[k] == null ? 'none' : 'ABCDEF'[ys[k]] + '. ' + p.opts[ys[k]]}</span><span>Answer: ${'ABCDEF'[p.ans]}. ${p.opts[p.ans]}</span>`}
      ${when(p.why, () => html`<span class="why">${p.why}</span>`)}`)}
    ${q.dropped ? '' : report}</div>`;
}

function viewQuiz() {
  if (ui.quizLoading || !ui.quiz) return html`<div class="loading">${ui.quizStatus || 'Getting your questions ready…'}</div>`;
  const z = ui.quiz;
  const course = B.findCourse(z.courseId) || { name: 'Course' };
  const total = z.questions.length;
  const q = z.questions[z.q];
  const topics = B.getTopics(z.courseId);
  const reported = B.hasReported(q.id);
  const rep = ui.rep && ui.rep.qid === q.id ? ui.rep : null;
  const mix = quizMix(z.topic, z.mode);
  return html`
    <div class="qmeta"><span>${course.name} · ${quizLabel(z.topic, z.mode)}</span><span>${when(z.deadline, () => html`<span class="timer${z.deadline - Date.now() < 60000 ? ' low' : ''}" id="qtimer" role="timer" aria-label="Time left">${clock(z.deadline - Date.now())}</span> `)}${z.q + 1} / ${total}</span></div>
    <div class="bar"><div style="width:${Math.round(z.q / total * 100)}%"></div></div>
    <span class="chip chip-green" style="align-self:flex-start;font-size:11px;font-weight:700;padding:4px 10px">Question set #${z.set} · ${z.fresh ? 'new questions' : 'continued'}</span>
    ${when(z.note, () => html`<p class="note">${z.note}</p>`)}
    <div class="qcard">
      <div class="chips"><span class="chip chip-blue" style="font-size:11px;font-weight:700">From Topic ${q.topic + 1}${topics[q.topic] ? ': ' + topics[q.topic] : ''}</span>${kindChip(q)}</div>
      ${q.kind === 'case' ? caseBody(q, z.answers[z.q]) : q.kind === 'fill' ? fillBody(q, z.answers[z.q], null) : html`<p class="qtext">${q.q}</p>
      ${q.opts.map((o, i) => html`<button type="button" class="opt" aria-pressed="${z.answers[z.q] === i}" data-click="pickOpt" data-i="${i}"><b>${'ABCDEF'[i]}</b><span>${o}</span></button>`)}`}
      ${reported || (rep && rep.sent)
        ? html`<span class="report-done">Thanks. It's been sent for checking. If it's wrong, it will be dropped and your score recalculated.</span>`
        : rep ? html`<div class="report-box"><span>What's wrong with it?</span>
            <div class="reasons">${['Answer looks wrong', 'Unclear wording', 'Not in our lectures', 'Something else'].map((r) => html`<button type="button" class="reason" data-click="sendReport" data-reason="${r}">${r}</button>`)}</div>
            <button type="button" class="btn-plain" style="align-self:flex-start;height:36px;font-size:12px" data-click="cancelReport">Cancel</button></div>`
        : html`<button type="button" class="report-btn" data-click="openReport">${icon('flag', 16)}Report this ${q.kind === 'case' ? 'case' : 'question'}</button>`}
    </div>
    <span class="caption">This test: ${mix.map((x) => 'T' + x.t + ': ' + x.c).join(' · ')}</span>
    <div class="qnav">
      <button type="button" class="btn btn-back" data-click="prevQ" ${z.q === 0 || ui.finishing ? 'disabled' : ''}>${icon('back', 18)}Previous</button>
      <button type="button" class="btn" data-click="nextQ" ${ui.finishing ? 'disabled' : ''}>${ui.finishing ? 'Marking…' : z.q + 1 === total ? 'Finish test' : 'Next question'}</button>
    </div>
    ${when(total > 1, () => html`<div class="qdots" aria-label="Jump to a question">${z.questions.map((qq, i) => html`<button type="button" class="qdot${i === z.q ? ' on' : ''}${answered(qq, z.answers[i]) ? ' done' : ''}" data-click="jumpQ" data-i="${i}" aria-label="Question ${i + 1}${answered(qq, z.answers[i]) ? ', answered' : ''}" ${i === z.q ? raw('aria-current="step"') : ''}>${i + 1}</button>`)}</div>`)}
    <button type="button" class="leave" data-click="leaveQuiz">Save and leave</button>`;
}

// ---------- CWA Tools: hub, Predictor, Planner ----------
function tabCwaTools(c) {
  if (ui.cwaView === 'predict') return html`<button type="button" class="linkback" data-click="cwaView" data-v="hub">${icon('back', 16)}CWA Tools</button>${tabPredictor(c)}`;
  if (ui.cwaView === 'plan') return html`<button type="button" class="linkback" data-click="cwaView" data-v="hub">${icon('back', 16)}CWA Tools</button>${tabPlanner(c)}`;
  const courses = cwaCourses(c);
  const done = courses.filter((x) => x.score != null);
  const cwa = done.length ? weightedAverage(done) : null;
  const plan = B.getPlan();
  const tgt = plan ? planTarget(plan) : null;
  const cr = courses.reduce((n, x) => n + x.cr, 0);
  return html`
    <div class="hub-card">
      <div class="hub-title">${icon('chart', 24)}<strong>CWA Predictor</strong></div>
      <span class="muted-s">From your practice quiz scores, weighted by credit hours.</span>
      ${cwa != null ? html`<div class="hub-big"><span>${cwa.toFixed(1)}</span><span class="chip chip-green">${cwaClass(cwa)}</span></div>` : ''}
      <span class="muted-s">${courses.length ? done.length + ' of ' + courses.length + ' courses tested' + (done.length < courses.length ? ' · unlocks when all are tested' : '') : 'No courses for this semester yet'}</span>
      <button type="button" class="btn btn-sm btn-dark" data-click="cwaView" data-v="predict">Open Predictor</button>
    </div>
    <div class="hub-card">
      <div class="hub-title">${icon('target', 24)}<strong>CWA Planner</strong></div>
      <span class="muted-s">Pick the class you're aiming for. See the score you need in each course to get there.</span>
      ${when(tgt, () => html`<div class="chips-row"><span class="chip chip-blue">Goal: ${tgt.name}</span>${when(cwa != null && plan.scope !== 'degree', () => html`<span class="chip ${cwa >= tgt.min ? 'chip-green' : 'chip-amber'}">${cwa >= tgt.min ? 'On track' : 'Need +' + (tgt.min - cwa).toFixed(1) + ' avg'}</span>`)}</div>`)}
      <button type="button" class="btn btn-sm" data-click="cwaView" data-v="plan">${plan ? 'Open my plan' : 'Plan my target'}</button>
    </div>
    <p class="small-note">${cr ? 'This semester: ' + cr + ' credit hours. ' : ''}Predictions and plans are practice estimates, not your official results.</p>`;
}

function planTarget(plan) {
  if (plan.target === 'custom') return { name: 'CWA ' + (+plan.custom || 0).toFixed(2), min: +plan.custom || 0 };
  return TARGETS.find((t) => t.id === plan.target) || TARGETS[0];
}
/** Credits already done: every course in earlier semesters of this programme (from the credit-hour sheets). */
function priorCredits(c) {
  let n = 0;
  for (let y = 1; y <= c.curYear; y++) B.getCourses(c.u.programme, y).forEach((x) => { if (y < c.curYear || (x.sem && x.sem < c.sem.n)) n += +x.cr || 0; });
  return n;
}
/** Credits still to come after this semester, from the sheets; missing years are estimated from this semester. */
function laterCredits(c, semCr) {
  let n = 0;
  for (let y = c.curYear; y <= c.progLen; y++) {
    const list = B.getCourses(c.u.programme, y);
    const sems = y === c.curYear ? [2].filter((k) => k > c.sem.n) : [1, 2];
    sems.forEach((k) => {
      const these = list.filter((x) => x.sem === k);
      n += these.length ? these.reduce((t, x) => t + (+x.cr || 0), 0) : semCr;
    });
  }
  return n;
}
function currentPlan(c) {
  const p = Object.assign({ target: 'first', custom: '', prior: '', priorCr: null, scope: 'sem', locks: {} }, B.getPlan() || {});
  if (p.priorCr == null || p.priorCr === '') p.priorCr = priorCredits(c);
  return p;
}
function tabPlanner(c) {
  const p = currentPlan(c);
  const tgt = planTarget(p);
  const courses = cwaCourses(c);
  const semCr = courses.reduce((n, x) => n + x.cr, 0);
  const prior = p.prior === '' || p.prior == null ? null : +p.prior;
  const priorCr = prior == null ? 0 : +p.priorCr || 0;
  const nextCr = p.scope === 'degree' ? semCr + laterCredits(c, semCr) : semCr;
  const need = neededAverage(tgt.min, prior, priorCr, nextCr);
  const split = p.scope === 'sem' && need != null ? splitTargets(courses, need, p.locks) : null;
  const best = bestReachable(prior, priorCr, nextCr);
  const reachable = need != null && need <= 100;
  const scores = courses.filter((x) => x.score != null);
  const quizAvg = scores.length ? weightedAverage(scores) : null;
  const gaps = split ? courses.filter((x) => x.score != null && split.targets[x.id] - x.score > 0).sort((a, b) => (split.targets[b.id] - b.score) * b.cr - (split.targets[a.id] - a.score) * a.cr).slice(0, 2) : [];
  return html`
    <span class="caption">Target class</span>
    <div class="target-grid" role="group" aria-label="Target class">
      ${TARGETS.map((t) => html`<button type="button" class="target" aria-pressed="${p.target === t.id}" data-click="planTarget" data-t="${t.id}"><strong>${t.name}</strong><span>${t.range}</span></button>`)}
      <button type="button" class="target" aria-pressed="${p.target === 'custom'}" data-click="planTarget" data-t="custom"><strong>Custom</strong><span>${p.target === 'custom' && p.custom ? (+p.custom).toFixed(2) : 'e.g. 75.00'}</span></button>
    </div>
    ${when(p.target === 'custom', () => html`<div class="field"><label for="pl-custom">Your target CWA</label><input class="input" id="pl-custom" type="number" inputmode="decimal" min="40" max="100" step="0.01" value="${p.custom}" data-change="planField" data-k="custom"></div>`)}
    <span class="caption">Where you are now</span>
    <div class="card form-card">
      <div class="field"><label for="pl-prior">Your CWA so far</label><input class="input" id="pl-prior" type="number" inputmode="decimal" min="0" max="100" step="0.01" placeholder="Leave empty in your first semester" value="${p.prior == null ? '' : p.prior}" data-change="planField" data-k="prior"></div>
      <div class="field"><label for="pl-cr">Credits already counted in it</label><input class="input" id="pl-cr" type="number" inputmode="numeric" min="0" max="400" value="${p.priorCr}" data-change="planField" data-k="priorCr"></div>
      <span class="muted-s">Filled from your programme's credit-hour sheets. Change it if yours is different.</span>
    </div>
    <span class="caption">Plan for</span>
    <div class="seg-switch" role="group" aria-label="Plan for">
      <button type="button" aria-pressed="${p.scope === 'sem'}" data-click="planScope" data-s="sem">This semester</button>
      <button type="button" aria-pressed="${p.scope === 'degree'}" data-click="planScope" data-s="degree">Rest of my degree</button>
    </div>
    ${!nextCr ? html`<div class="empty-card">${icon('chart', 28)}<strong>No courses for this semester yet</strong><span>The Planner needs your courses and credit hours. They appear once your programme's credit-hour sheet is uploaded.</span></div>`
    : html`
    <div class="plan-hero ${reachable ? '' : 'bad'}">
      <span>To reach ${tgt.name.startsWith('CWA') ? tgt.name : tgt.name + ' (' + tgt.min + '+)'} ${p.scope === 'degree' ? 'by the end of your degree' : 'this semester'}</span>
      <strong>${reachable ? (Math.max(0, need)).toFixed(1) : 'Out of reach'}</strong>
      <small>${reachable ? 'average needed over ' + nextCr + ' credit hours' : 'Even 100 in every course gives ' + best.toFixed(2) + ' (' + classFor(best) + '). Try a lower target.'}</small>
    </div>
    ${when(reachable && p.scope === 'degree', () => html`<p class="small-note">Your remaining ${nextCr} credit hours ${laterCredits(c, semCr) ? 'include later years estimated from this semester where their sheets are not uploaded yet' : ''}. Switch to "This semester" for course-by-course targets.</p>`)}
    ${when(split && reachable, () => html`
      ${when(quizAvg != null && gaps.length, () => html`<div class="tip-card">${icon('trend', 18)}<span>Your quizzes average <strong>${quizAvg.toFixed(1)}</strong>. Lift ${gaps.map((x) => x.code || x.name).join(' and ')} first: ${gaps.length > 1 ? 'they are' : 'it is'} your biggest gap${gaps.length > 1 ? 's' : ''}.</span></div>`)}
      <div class="card plan-list">
        ${courses.slice().sort((a, b) => b.cr - a.cr).map((x) => html`<div class="plan-row">
          <span class="txt"><strong>${x.code || x.name}</strong><small>${x.cr} cr · ${x.score != null ? 'quiz best ' + x.score : 'not tested yet'}</small></span>
          ${when(p.locks[x.id] != null, () => html`<button type="button" class="icon-btn lock-on" data-click="planUnlock" data-id="${x.id}" aria-label="Unlock ${x.name}">${icon('lock', 16)}</button>`)}
          <input class="plan-score${split.targets[x.id] > 100 ? ' over' : ''}" type="number" inputmode="numeric" min="0" max="100" aria-label="Target score for ${x.name}" value="${split.targets[x.id]}" data-change="planLock" data-id="${x.id}">
        </div>`)}
      </div>
      <div class="between plan-foot"><span>Planned CWA <strong>${split.planned.toFixed(2)}</strong></span><span class="chip ${split.ok ? 'chip-green' : 'chip-amber'}">${split.ok ? classFor(split.planned) : 'Over 100 somewhere'}</span></div>
      <p class="small-note">Type a score you expect to lock it; the other courses rebalance. Targets lean on your quiz scores, and the credit-weighted total still reaches your goal.</p>`)}`}`;
}

function tabPredictor(c) {
  const courses = cwaCourses(c);
  const done = courses.filter((x) => x.score != null).length;
  if (!courses.length) return html`<div class="empty-card">${icon('chart', 28)}<strong>No courses for this semester yet</strong><span>Your CWA prediction appears once your Year ${c.curYear} courses are added and you've taken a practice test in each.</span></div>`;
  if (done < courses.length) {
    return html`
      <div class="lock-card">${icon('lock', 36)}<strong>Locked: ${done} of ${courses.length} courses tested</strong>
        <span>Finish a practice test in every course this semester. Your scores go in automatically.</span>
        <div class="bar bar-lg"><div style="width:${Math.round(done / courses.length * 100)}%"></div></div></div>
      <button type="button" class="btn btn-sm" data-click="go" data-tab="quiz">Go to Practice Quizzes</button>
      ${courses.map((x) => html`<div class="row-card"><span>${x.name}<small>${x.cr} credit hours</small></span>${x.score != null ? html`<strong>${x.score}%</strong>` : html`<span class="muted">Not tested</span>`}</div>`)}`;
  }
  const cwa = weightedAverage(courses);
  return html`
    <div class="score-hero"><span>Predicted semester CWA</span><span class="big">${cwa.toFixed(2)}</span><span class="chip">${cwaClass(cwa)}</span></div>
    ${courses.map((x) => html`<div class="row-card"><span>${x.name}<small>${x.cr} credit hours</small></span><strong>${x.score}%</strong></div>`)}
    <p class="small-note">Each course uses your best practice-test score, weighted by credit hours.</p>`;
}

// ---------- Mistake Notebook ----------
const TAGS = [['unknown', 'Didn\'t know'], ['careless', 'Careless'], ['misread', 'Misread']];
const L = 'ABCDEF';
function statusChip(m) {
  if (m.status === 'mastered') return html`<span class="chip chip-green">${icon('check', 12)}Mastered</span>`;
  if (isDue(m)) return html`<span class="chip chip-red">Due today</span>`;
  if (m.status === 'learning' && m.rights) return html`<span class="chip chip-blue">Learning · ${m.rights} of 2</span>`;
  return html`<span class="chip chip-grey">${m.status === 'new' ? 'New' : 'Learning'} · due ${relativeDay(m.due)}</span>`;
}
/** "You said / Answer" lines for a saved mistake. */
function answerLines(m) {
  if (m.kind === 'fill') return boxLines(m.blanks, m.yours, (markQuestion(m, m.yours) || {}).detail);
  if (m.kind === 'case') {
    const det = markQuestion(m, m.yours).detail || [];
    const ys = Array.isArray(m.yours) ? m.yours : [];
    return (m.parts || []).map((p, k) => html`<span class="part-q">${k + 1}. ${p.q}</span>${p.kind === 'fill' ? boxLines(p.blanks, ys[k], det[k])
      : det[k] ? html`<span class="right">${L[ys[k]]}. ${p.opts[ys[k]]} · correct</span>` : html`<span class="wrong">${icon('x', 14)}You said: ${ys[k] == null ? 'nothing' : L[ys[k]] + '. ' + p.opts[ys[k]]}</span><span class="right">${icon('check', 14)}Answer: ${L[p.ans]}. ${p.opts[p.ans]}</span>`}`);
  }
  return html`<span class="wrong">${icon('x', 14)}You said: ${m.yours == null ? 'nothing' : L[m.yours] + '. ' + (m.opts || [])[m.yours]}</span>
    <span class="right">${icon('check', 14)}Answer: ${L[m.ans]}. ${(m.opts || [])[m.ans]}</span>`;
}
function nbCourses(c) {
  const all = B.getMistakes();
  const known = new Map();
  for (let y = 1; y <= c.progLen; y++) B.getCourses(c.u.programme, y).forEach((x) => known.set(x.id, { ...x, year: y }));
  const ids = Array.from(new Set(all.map((m) => m.courseId)));
  return ids.map((id) => {
    const x = known.get(id) || { id, name: (B.findCourse(id) || {}).name || 'Other course', cr: 0, year: 0 };
    const list = all.filter((m) => m.courseId === id);
    return { ...x, list, due: list.filter(isDue).length, mastered: list.filter((m) => m.status === 'mastered').length };
  }).sort((a, b) => b.due - a.due || b.cr - a.cr || a.name.localeCompare(b.name));
}
function tabNotebook(c) {
  if (ui.drill) return viewDrill();
  const all = B.getMistakes();
  const due = all.filter(isDue);
  if (ui.nbCourse) return viewNotebookCourse(c);
  const courses = nbCourses(c);
  const mastered = all.filter((m) => m.status === 'mastered').length;
  return html`
    <div class="drill-card">
      <div class="row-i">${icon('repeat', 22)}<strong>${due.length ? due.length + ' due today' : all.length ? 'Nothing due today' : 'Your notebook is empty'}</strong></div>
      <span>${all.length ? 'Mistakes come back 1 day after you miss them, then 3 days after you get them right. Get one right twice, on different days, to master it.' : 'Every question you get wrong in a practice quiz is saved here automatically, with the right answer and explanation.'}</span>
      ${when(due.length, () => html`<button type="button" class="btn btn-sm" data-click="startDrill">Drill my mistakes · ${Math.min(due.length, 15)} Qs</button>`)}
      ${when(!due.length && all.length - mastered > 0, () => html`<button type="button" class="btn btn-sm btn-ghost-light" data-click="startDrill" data-all="1">Drill anyway · ${Math.min(all.length - mastered, 15)} Qs</button>`)}
      ${when(OFF.pendingDrills(), () => html`<span class="small-note" style="color:var(--on-dark)">${OFF.pendingDrills()} drill answers will sync when you're online.</span>`)}
    </div>
    ${when(all.length, () => html`<span class="caption">${all.length} saved · ${mastered} mastered</span>`)}
    ${courses.map((x) => html`<button type="button" class="course" data-click="nbOpen" data-id="${x.id}">
      <span class="crbox ${x.due ? 'crbox-red' : ''}"><strong>${x.list.length}</strong><span>saved</span></span>
      <span class="txt"><strong>${x.name}</strong><span>${x.cr ? x.cr + ' credits · ' : ''}${x.mastered === x.list.length ? 'all mastered' : x.due ? x.due + ' due' : 'none due'}${x.mastered && x.mastered < x.list.length ? ' · ' + x.mastered + ' mastered' : ''}</span></span>${x.mastered === x.list.length ? html`<span class="ok-ic">${icon('check', 18)}</span>` : icon('chevron', 18)}</button>`)}
    ${when(!all.length, () => html`<button type="button" class="btn btn-sm" data-click="go" data-tab="quiz">Take a practice quiz</button>`)}`;
}
function viewNotebookCourse(c) {
  const list = B.getMistakes().filter((m) => m.courseId === ui.nbCourse);
  const course = B.findCourse(ui.nbCourse) || { name: 'Course' };
  const topics = B.getTopics(ui.nbCourse);
  const tps = Array.from(new Set(list.map((m) => m.topic))).sort((a, b) => a - b);
  const shown = list.filter((m) => ui.nbTopic == null || m.topic === ui.nbTopic);
  const tagCount = {}; list.forEach((m) => { if (m.tag) tagCount[m.tag] = (tagCount[m.tag] || 0) + 1; });
  const topTag = Object.keys(tagCount).sort((a, b) => tagCount[b] - tagCount[a])[0];
  const open = list.filter((m) => m.status !== 'mastered').length;
  return html`
    <button type="button" class="linkback" data-click="nbBack">${icon('back', 16)}Notebook</button>
    <div class="between"><div class="course-head"><strong>${course.name}</strong><span>${list.length} saved · ${list.filter(isDue).length} due</span></div>
      ${when(open, () => html`<button type="button" class="btn-chip" data-click="startDrill" data-course="${ui.nbCourse}">${icon('repeat', 16)}Drill</button>`)}</div>
    ${when(tps.length > 1, () => html`<div class="pills"><button type="button" class="pill" aria-selected="${ui.nbTopic == null}" data-click="nbTopic" data-t="">All ${list.length}</button>${tps.map((t) => html`<button type="button" class="pill" aria-selected="${ui.nbTopic === t}" data-click="nbTopic" data-t="${t}">Topic ${t + 1}</button>`)}</div>`)}
    ${when(topTag && tagCount[topTag] >= 3, () => html`<div class="tip-card">${icon('target', 18)}<span>Mostly <strong>${TAGS.find((t) => t[0] === topTag)[1].toLowerCase()}</strong> here. ${topTag === 'careless' ? 'Slow down and re-read your choice before moving on.' : topTag === 'misread' ? 'Read the whole question twice, especially words like NOT and EXCEPT.' : 'Go back over the slides for these topics before drilling.'}</span></div>`)}
    ${shown.map((m) => html`<div class="mistake">
      <div class="chips">${statusChip(m)}${when(m.wrong > 1, () => html`<span class="chip chip-grey">Wrong ${m.wrong}×</span>`)}<span class="spacer"></span><span class="muted-s">Topic ${m.topic + 1}${topics[m.topic] ? ' · ' + topics[m.topic] : ''}${m.kind === 'fill' ? ' · fill-in' : m.kind === 'case' ? ' · case' : ''}</span></div>
      <strong class="mq">${m.q}</strong>
      ${answerLines(m)}
      ${when(m.why, () => html`<span class="why">${m.why}</span>`)}
      <div class="tags" role="group" aria-label="Why did you miss it?">${TAGS.map(([k, l]) => html`<button type="button" class="tag" aria-pressed="${m.tag === k}" data-click="nbTag" data-id="${m.id}" data-tag="${k}">${l}</button>`)}</div>
      ${ui.noteDraft[m.id] != null
        ? html`<div class="note-edit"><textarea class="input" rows="2" maxlength="500" aria-label="Your note" data-note="${m.id}">${ui.noteDraft[m.id]}</textarea><div class="two"><button type="button" class="btn-chip" data-click="nbSaveNote" data-id="${m.id}">Save note</button><button type="button" class="btn-plain" data-click="nbCancelNote" data-id="${m.id}">Cancel</button></div></div>`
        : m.note ? html`<button type="button" class="my-note" data-click="nbEditNote" data-id="${m.id}"><strong>My note:</strong> ${m.note}</button>`
        : html`<button type="button" class="btn-text" style="align-self:flex-start;height:36px" data-click="nbEditNote" data-id="${m.id}">+ Add a note</button>`}
    </div>`)}`;
}

// Drill: instant feedback, since these answers were already shown after the quiz.
function drillPublic(m) {
  if (m.kind === 'fill') return { id: m.id, kind: 'fill', q: m.q, nums: numberBoxes(m.blanks) };
  if (m.kind === 'case') return { id: m.id, kind: 'case', q: m.q, parts: (m.parts || []).map((p) => (p.kind === 'fill' ? { kind: 'fill', q: p.q, nums: numberBoxes(p.blanks) } : { kind: 'mcq', q: p.q, opts: p.opts })) };
  return { id: m.id, kind: 'mcq', q: m.q, opts: m.opts };
}
function viewDrill() {
  const d = ui.drill;
  if (d.done) {
    const right = d.results.filter((r) => r.right).length;
    return html`
      <div class="score-hero"><span>Mistake drill</span><span class="big">${right}/${d.results.length}</span><small>${d.outcome ? (d.outcome.mastered ? d.outcome.mastered + ' mastered for good · ' : '') + 'progress saved' : d.queued ? 'Saved on this phone. It syncs when you\'re online.' : 'Saving…'}</small></div>
      ${when(d.outcome && d.outcome.badges && d.outcome.badges.length, () => newBadges(d.outcome.badges))}
      <button type="button" class="btn" data-click="endDrill">Back to Notebook</button>`;
  }
  const m = d.list[d.i];
  const z = d.z;
  const q = z.questions[0];
  const course = B.findCourse(m.courseId) || {};
  const ch = d.checked;
  return html`
    <div class="qmeta"><span>Mistake drill · ${course.code || course.name || ''} · Topic ${m.topic + 1}</span><span>${d.i + 1} / ${d.list.length}</span></div>
    <div class="bar"><div style="width:${Math.round(d.i / d.list.length * 100)}%"></div></div>
    <div class="qcard">
      ${q.kind === 'case' ? caseBody(q, z.answers[0]) : q.kind === 'fill' ? fillBody(q, z.answers[0], null)
        : html`<p class="qtext">${q.q}</p>${q.opts.map((o, i) => html`<button type="button" class="opt${ch ? (i === m.ans ? ' opt-right' : z.answers[0] === i ? ' opt-wrong' : '') : ''}" aria-pressed="${z.answers[0] === i}" data-click="drillPick" data-i="${i}" ${ch ? 'disabled' : ''}><b>${L[i]}</b><span>${o}</span></button>`)}`}
    </div>
    ${ch ? html`<div class="feedback ${ch.right ? 'good' : 'bad'}"><strong>${ch.right ? (m.rights >= 1 && m.status !== 'mastered' ? 'Right! That\'s 2 of 2: mastered.' : 'Right! 1 of 2 done') : 'Not quite'}</strong>
        <span>${ch.right ? (m.rights >= 1 ? 'It leaves your due list.' : 'It comes back in 3 days. Get it right once more to master it.') : 'It comes back tomorrow.'}</span>
        ${when(!ch.right && q.kind !== 'mcq', () => html`<div class="review-item" style="padding:8px 0 0;background:none">${answerLines({ ...m, yours: z.answers[0] })}</div>`)}
        ${when(m.why, () => html`<span class="why">${m.why}</span>`)}</div>
      <button type="button" class="btn" data-click="drillNext">${d.i + 1 === d.list.length ? 'Finish drill' : 'Next question'}</button>`
    : q.kind !== 'mcq' ? html`<button type="button" class="btn" data-click="drillCheck">Check answer</button>` : ''}
    <button type="button" class="leave" data-click="endDrill">End drill</button>`;
}

// ---------- Study Rooms ----------
const R = () => ui.rooms;
let roomsLoadedAt = 0;
function maybeLoadRooms(force) {
  if (!OFF.online() || R().loading) return;
  if (!force && Date.now() - roomsLoadedAt < (liteOn() ? 300000 : 120000)) return;
  R().loading = true; roomsLoadedAt = Date.now();
  B.roomsHome().then((d) => { R().data = d; R().err = ''; }, (e) => { R().err = e.message || 'Couldn\'t load rooms.'; })
    .finally(() => { R().loading = false; render(); });
}
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const timeShort = (iso) => { const d = new Date(iso); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
function roomCard(r, kind) {
  return html`<button type="button" class="room-card" data-click="${r.member ? 'openRoom' : 'joinOpen'}" data-id="${r.id}">
    <span class="room-av ${kind === 'lounge' ? 'av-dark' : ''}">${kind === 'lounge' ? icon('users', 20) : initials(r.name)}</span>
    <span class="txt"><strong>${r.name}</strong><span>${r.members} member${r.members === 1 ? '' : 's'}${r.live ? ' · live quiz on' : r.last ? ' · ' + r.last.name.split(' ')[0] + ': ' + r.last.body : r.about ? ' · ' + r.about : ''}</span></span>
    ${r.member ? (r.unread ? html`<span class="unread">${r.unread > 99 ? '99+' : r.unread}</span>` : icon('chevron', 18)) : html`<span class="chip chip-outline">Join</span>`}
  </button>`;
}
function tabRooms(c) {
  const r = R();
  if (r.liveId) return viewLive();
  if (r.open) return viewRoom(c);
  if (!OFF.online()) return html`<div class="empty-card">${icon('wifi', 28)}<strong>Rooms need a connection</strong><span>Chat and live quizzes work when you're back online. Your saved slides, quizzes and Mistake Notebook work offline.</span></div>`;
  maybeLoadRooms();
  const d = r.data;
  if (!d) return r.err ? html`<p class="msg-err">${r.err}</p><button type="button" class="btn btn-sm" data-click="reloadRooms">Try again</button>` : html`<div class="loading">Loading your rooms…</div>`;
  const lives = [d.lounge].concat(d.mine).filter((x) => x && x.live);
  return html`
    ${when(d.banned, () => html`<div class="ban-card"><strong>Your chat access is paused</strong><span>An admin paused it after a reported message${d.banned.until ? ', until ' + fmtDate(d.banned.until.slice(0, 10), { day: 'numeric', month: 'short' }) : ''}. You can still read your rooms.</span></div>`)}
    ${lives.map((x) => html`<button type="button" class="live-card" data-click="openLive" data-id="${x.live.id}" data-room="${x.id}"><span class="live-dot"></span><span><strong>Live quiz ${x.live.status === 'lobby' ? 'starting' : 'on now'} · ${x.live.label}</strong><small>${x.name}</small></span><span class="chip chip-go">Join</span></button>`)}
    <span class="caption">Your lounge</span>
    ${roomCard(d.lounge, 'lounge')}
    <span class="caption">My study groups</span>
    ${d.mine.length ? d.mine.map((x) => roomCard(x, 'group')) : html`<p class="small-note">No groups yet. Start one, or join with a code from a classmate.</p>`}
    ${when(d.open.length, () => html`<span class="caption">Open groups in your programme</span>${d.open.map((x) => roomCard(x, 'group'))}`)}
    <div class="two"><button type="button" class="btn btn-sm" data-click="sheet" data-s="create">New group</button><button type="button" class="btn btn-sm btn-white" data-click="sheet" data-s="join">Join with code</button></div>
    <p class="small-note">${CHAT_DELETE_NOTE} Be kind: rooms are for studying together.</p>`;
}
function viewRoom(c) {
  const r = R();
  const room = r.open;
  const mutes = new Set((r.data && r.data.mutes) || []);
  const hidden = r.msgs.filter((m) => m.userId && mutes.has(m.userId)).length;
  const live = room.live;
  return html`
    <div class="room-head">
      <button type="button" class="linkback" data-click="closeRoom">${icon('back', 16)}Rooms</button>
      <button type="button" class="icon-btn" data-click="sheet" data-s="roomMenu" aria-label="Room options">${icon('more', 20)}</button>
    </div>
    <div class="course-head"><strong>${room.name}</strong><span>${room.members} member${room.members === 1 ? '' : 's'}${room.kind === 'lounge' ? ' · everyone in your programme and year' : room.open ? ' · open group' : ' · private group'}</span></div>
    <div class="delete-note">${icon('clock', 14)}${CHAT_DELETE_NOTE}</div>
    ${when(live, () => html`<button type="button" class="live-card" data-click="openLive" data-id="${live.id}" data-room="${room.id}"><span class="live-dot"></span><span><strong>Live quiz ${live.status === 'lobby' ? 'starting' : 'on now'}</strong><small>${live.label}</small></span><span class="chip chip-go">Join</span></button>`)}
    ${when(r.more, () => html`<button type="button" class="btn-text" style="align-self:center" data-click="olderMsgs">Load earlier messages</button>`)}
    <div class="chat" id="chatlist" aria-live="polite">${r.msgs.filter((m) => !(m.userId && mutes.has(m.userId))).map(msgHtml)}</div>
    ${when(hidden, () => html`<p class="small-note">${hidden} message${hidden > 1 ? 's' : ''} from people you muted hidden.</p>`)}
    ${when(!r.msgs.length, () => html`<p class="small-note" style="text-align:center">No messages in the last 30 days. Say hello!</p>`)}
    <form class="composer" data-submit="sendMsg">
      <button type="button" class="icon-btn comp-live" data-click="sheet" data-s="liveSetup" aria-label="Start a live quiz" title="Start a live quiz">${icon('bolt', 20)}</button>
      <input class="input" id="chat-input" maxlength="1000" autocomplete="off" placeholder="${r.data && r.data.banned ? 'Chat paused by an admin' : 'Message'}" value="${ui.roomDraft || ''}" data-bind="roomDraft" ${r.data && r.data.banned ? 'disabled' : ''}>
      <button type="submit" class="send-btn" aria-label="Send" ${r.data && r.data.banned ? 'disabled' : ''}>${icon('send', 18)}</button>
    </form>`;
}
function msgHtml(m) {
  if (m.kind === 'system') {
    return html`<div class="msg-sys" data-mid="${m.id}"><span>${m.body}</span>${when(m.link && m.link.type === 'live', () => html`<button type="button" class="btn-chip" data-click="openLive" data-id="${m.link.id}">${icon('bolt', 14)}Join live quiz</button>`)}</div>`;
  }
  return html`<div class="msg ${m.mine ? 'mine' : ''}" data-mid="${m.id}">
    <button type="button" class="bubble" data-click="msgMenu" data-id="${m.id}" aria-label="Message from ${m.mine ? 'you' : m.name}. Options">
      ${when(!m.mine, () => html`<strong>${m.name.split(' ')[0]}</strong>`)}
      ${m.deleted ? html`<em class="muted-s">Message removed by an admin</em>` : html`<span class="body">${m.body}</span>`}
      <small>${timeShort(m.at)}</small>
    </button></div>`;
}
/** A new or changed message arrived while the room is open: add it without redrawing the page. */
function onRoomMessage(m) {
  const r = R();
  if (!r.open) return;
  const i = r.msgs.findIndex((x) => x.id === m.id);
  if (i >= 0) { if (JSON.stringify(r.msgs[i]) !== JSON.stringify(m)) { r.msgs[i] = m; render(); } return; }
  r.msgs.push(m);
  if (m.link && m.link.type === 'live') r.open.live = { id: m.link.id, label: 'Live quiz', status: 'lobby' };
  const list = document.getElementById('chatlist');
  const mutes = new Set((r.data && r.data.mutes) || []);
  if (list && ui.tab === 'rooms' && !r.liveId) {
    if (!(m.userId && mutes.has(m.userId))) {
      const sc = root.querySelector('.scroll');
      const near = sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 160;
      list.insertAdjacentHTML('beforeend', msgHtml(m).toString());
      if (sc && (near || m.mine)) sc.scrollTop = sc.scrollHeight;
    }
    readSoon();
  } else render();
}
let readTimer = null;
function readSoon() { clearTimeout(readTimer); readTimer = setTimeout(() => { if (R().open) B.markRoomRead(R().open.id).catch(() => {}); }, 1500); }
let unsub = null, pollTimer = null;
function stopRoomLive() { if (unsub) { unsub(); unsub = null; } clearInterval(pollTimer); pollTimer = null; }
function startRoomLive(id) {
  stopRoomLive();
  const lite = liteOn();
  if (!lite) unsub = B.subscribeRoom(id, onRoomMessage);
  // Data-light: refresh every 20 s instead of a live connection. Otherwise a slow safety refresh.
  pollTimer = setInterval(() => pollRoom(id), lite ? 20000 : 45000);
}
async function pollRoom(id) {
  const r = R();
  if (!r.open || r.open.id !== id || !OFF.online() || document.hidden) return;
  const last = r.msgs[r.msgs.length - 1];
  const fresh = await B.roomMessages(id).catch(() => null);
  if (!fresh) return;
  fresh.filter((m) => !last || m.at > last.at || !r.msgs.some((x) => x.id === m.id)).forEach(onRoomMessage);
}
// Close the live connection after 5 minutes in the background (keeps within the free plan).
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); setTimeout(() => { if (document.hidden && Date.now() - hiddenAt >= 300000) stopRoomLive(); }, 300500); }
  else if (R().open && !unsub && !pollTimer) { startRoomLive(R().open.id); pollRoom(R().open.id); }
});

// ---------- Live quiz ----------
let livePoll = null, liveTick = null, liveFetchedAt = 0;
function stopLive() { clearInterval(livePoll); clearInterval(liveTick); livePoll = liveTick = null; }
async function refreshLive() {
  const r = R();
  if (!r.liveId) return stopLive();
  try {
    const s = await B.liveState(r.liveId);
    const old = r.live;
    r.live = s; liveFetchedAt = Date.now();
    const key = (x) => x ? [x.phase, x.current, x.answered, x.mine, x.players.length, JSON.stringify(x.board)].join('|') : '';
    if (key(old) !== key(s)) render();
    if (s.status === 'done') { clearInterval(livePoll); livePoll = null; B.refreshProgress().catch(() => {}); }
  } catch (e) { r.live = { error: e.message }; render(); stopLive(); }
}
function startLive(id) {
  stopLive();
  R().liveId = id; R().live = null;
  refreshLive();
  livePoll = setInterval(refreshLive, 1500);
  liveTick = setInterval(() => {
    const s = R().live; const el = document.getElementById('livetimer');
    if (!s || !el) return;
    const left = Math.max(0, s.left - (Date.now() - liveFetchedAt));
    el.textContent = Math.ceil(left / 1000) + 's';
    const bar = document.getElementById('livebar');
    if (bar && s.phase === 'question') bar.style.width = Math.max(0, Math.min(100, left / (s.secs * 10))) + '%';
  }, 200);
}
function viewLive() {
  const s = R().live;
  const back = html`<button type="button" class="linkback" data-click="closeLive">${icon('back', 16)}${R().open ? 'Back to chat' : 'Rooms'}</button>`;
  if (!s) return html`${back}<div class="loading">Joining the live quiz…</div>`;
  if (s.error) return html`${back}<div class="empty-card">${icon('bolt', 28)}<strong>Live quiz not available</strong><span>${s.error}</span></div>`;
  const left = Math.ceil(Math.max(0, s.left - (Date.now() - liveFetchedAt)) / 1000);
  const board = (n) => html`<div class="card board">${s.board.slice(0, n).map((p, i) => html`<div class="board-row ${p.me ? 'me' : ''}"><strong>${i + 1}</strong><span>${p.me ? 'You' : p.name}</span><strong>${p.points.toLocaleString('en-GB')}</strong></div>`)}</div>`;
  if (s.phase === 'lobby') {
    return html`${back}
      <div class="live-hero"><span class="chip chip-go">LIVE QUIZ</span><strong>${s.label}</strong><span>${s.total} questions · ${s.secs} seconds each · answers show after each question</span></div>
      <span class="caption">${s.players.length} player${s.players.length === 1 ? '' : 's'} ready</span>
      <div class="player-chips">${s.players.map((p) => html`<span class="chip chip-grey">${p}</span>`)}</div>
      ${!s.joined ? html`<button type="button" class="btn" data-click="liveJoin">Join this quiz</button>`
      : s.host ? html`<button type="button" class="btn" data-click="liveStart">Start now</button><p class="small-note">Wait for classmates to join, then start. Everyone gets the same question at the same time.</p>`
      : html`<p class="small-note" style="text-align:center">Waiting for the host to start…</p>`}`;
  }
  if (s.phase === 'done') {
    const me = s.board.findIndex((p) => p.me);
    return html`${back}
      <div class="score-hero"><span>${s.label} · final</span><span class="big">${me >= 0 ? '#' + (me + 1) : '–'}</span><small>${me >= 0 ? s.board[me].points.toLocaleString('en-GB') + ' points' : 'You watched this one'}${me === 0 && s.players.length >= 4 ? ' · Room champ!' : ''}</small></div>
      ${when(me === 0 && s.players.length >= 4, () => newBadges(['champ']))}
      ${board(10)}
      <button type="button" class="btn" data-click="closeLive">Back to chat</button>`;
  }
  if (s.phase === 'countdown') return html`${back}<div class="live-hero"><span>Get ready</span><strong id="livetimer" class="countdown">${left}s</strong><span>${s.label}</span></div>`;
  const q = s.question;
  const reveal = s.phase === 'reveal';
  return html`${back}
    <div class="live-top"><span class="chip ${reveal ? 'chip-grey' : 'chip-go'}">${reveal ? 'ANSWER' : 'LIVE'}</span><span>Question ${s.current + 1} of ${s.total}</span><strong id="livetimer" class="live-timer">${left}s</strong></div>
    ${when(!reveal, () => html`<div class="bar"><div id="livebar" style="width:${Math.min(100, left / s.secs * 100)}%"></div></div>`)}
    <div class="qcard">
      <p class="qtext">${q.q}</p>
      ${q.opts.map((o, i) => html`<button type="button" class="opt${reveal ? (i === s.ans ? ' opt-right' : s.mine === i ? ' opt-wrong' : '') : ''}" aria-pressed="${s.mine === i}" data-click="liveAnswer" data-i="${i}" ${reveal || s.mine != null ? 'disabled' : ''}><b>${L[i]}</b><span>${o}</span>${when(reveal && s.counts, () => html`<em class="count">${(s.counts || {})[i] || 0}</em>`)}</button>`)}
      <span class="muted-s">${reveal ? (s.mine == null ? 'You didn\'t answer this one.' : s.mine === s.ans ? 'Correct!' : 'Not this time.') : s.mine != null ? 'Locked in. The answer shows when time runs out.' : s.answered + ' of ' + s.players.length + ' answered'}</span>
      ${when(reveal && s.why, () => html`<span class="why">${s.why}</span>`)}
    </div>
    <span class="caption">Leaderboard</span>
    ${board(5)}`;
}

// ---------- Sheets (bottom panels) ----------
function viewSheet() {
  const k = ui.sheet;
  const r = R();
  let body = '';
  if (k === 'rules') {
    body = html`<h2>Room rules</h2>
      <ul class="rules"><li>Rooms are for studying together. Be kind and respectful.</li><li>No insults, bullying, hate or adult content.</li><li>Don't share phone numbers or private details. Numbers are hidden automatically.</li><li>No exam leaks or cheating.</li><li><strong>${CHAT_DELETE_NOTE}</strong> Save anything you want to keep.</li><li>You can report or mute anyone. Admins can remove messages and pause chat access.</li></ul>
      <button type="button" class="btn" data-click="acceptRules">I agree</button>`;
  } else if (k === 'create') {
    const c = context();
    const courses = B.getCourses(c.u.programme, c.curYear);
    body = html`<h2>New study group</h2>
      <form class="stack" data-submit="createGroup">
        <div class="field"><label for="g-name">Group name</label><input class="input" id="g-name" maxlength="40" placeholder="e.g. Biochem night crew" data-bind="gName" value="${ui.gName || ''}"></div>
        <div class="field"><label for="g-about">What's it for? (optional)</label><input class="input" id="g-about" maxlength="140" placeholder="e.g. Past questions every Thursday" data-bind="gAbout" value="${ui.gAbout || ''}"></div>
        <div class="field"><label for="g-course">Course (optional)</label><select class="input" id="g-course" data-bind="gCourse"><option value="">Any course</option>${courses.map((x) => html`<option value="${x.id}"${raw(sel(ui.gCourse, x.id))}>${x.name}</option>`)}</select></div>
        <div class="seg-switch" role="group" aria-label="Who can join"><button type="button" aria-pressed="${ui.gOpen !== false}" data-click="gOpen" data-v="1">Open to my programme</button><button type="button" aria-pressed="${ui.gOpen === false}" data-click="gOpen" data-v="0">Private (code)</button></div>
        <p class="small-note">Up to 30 people. ${CHAT_DELETE_NOTE}</p>
        <button type="submit" class="btn">Create group</button>
      </form>`;
  } else if (k === 'join') {
    body = html`<h2>Join with a code</h2>
      <form class="stack" data-submit="joinCode">
        <div class="field"><label for="g-code">6-letter group code</label><input class="input code-input" id="g-code" maxlength="6" autocapitalize="characters" autocomplete="off" placeholder="ABC234" data-bind="gCode" value="${ui.gCode || ''}"></div>
        <button type="submit" class="btn">Join group</button>
      </form>`;
  } else if (k === 'roomMenu' && r.open) {
    const room = r.open;
    body = html`<h2>${room.name}</h2>
      ${when(room.code, () => html`<div class="code-box"><span>Invite code</span><strong>${room.code}</strong><button type="button" class="btn-chip" data-click="copyCode" data-code="${room.code}">${icon('copy', 14)}Copy</button></div>`)}
      <button type="button" class="sheet-item" data-click="showMembers">${icon('users', 20)}Members (${room.members})</button>
      <button type="button" class="sheet-item" data-click="sheet" data-s="liveSetup">${icon('bolt', 20)}Start a live quiz</button>
      ${when(room.kind === 'group', () => html`<button type="button" class="sheet-item danger" data-click="leaveRoom">${icon('logout', 20)}Leave group</button>`)}
      <p class="small-note">${CHAT_DELETE_NOTE}</p>`;
  } else if (k === 'members' && r.open) {
    const owner = r.open.owner;
    body = html`<h2>Members</h2>${!r.members ? html`<div class="loading">Loading…</div>` : html`<div class="member-list">${r.members.map((m) => html`<div class="member"><span class="room-av sm">${initials(m.name)}</span><span class="txt"><strong>${m.me ? 'You' : m.name}</strong>${when(m.role === 'owner', () => html`<small>Group owner</small>`)}</span>
      ${when(owner && !m.me && m.role !== 'owner', () => html`<button type="button" class="btn-chip danger" data-click="removeMember" data-id="${m.id}" data-name="${m.name}">Remove</button>`)}</div>`)}</div>`}`;
  } else if (k === 'msg' && r.open) {
    const m = r.msgs.find((x) => x.id === ui.msgSel);
    if (m) {
      const muted = ((r.data && r.data.mutes) || []).includes(m.userId);
      body = html`<span class="muted-s">Message from ${m.mine ? 'you' : m.name}</span>
        ${when(!m.mine && !m.deleted, () => html`<div class="reasons">${['Rude or bullying', 'Spam', 'Cheating or exam leak', 'Something else'].map((x) => html`<button type="button" class="reason" data-click="reportMsg" data-reason="${x}">${icon('flag', 14)}Report: ${x}</button>`)}</div>`)}
        ${when(!m.mine && m.userId, () => html`<button type="button" class="sheet-item" data-click="muteUser" data-id="${m.userId}" data-on="${muted ? '0' : '1'}">${icon('mute', 20)}${muted ? 'Unmute' : 'Mute'} ${m.name.split(' ')[0]}</button>`)}
        ${when(r.open.owner && !m.mine && m.userId && r.open.kind === 'group', () => html`<button type="button" class="sheet-item danger" data-click="removeMember" data-id="${m.userId}" data-name="${m.name}">${icon('x', 20)}Remove from group</button>`)}
        ${when(m.mine, () => html`<p class="small-note">Your message. ${CHAT_DELETE_NOTE}</p>`)}`;
    }
  } else if (k === 'liveSetup' && r.open) {
    const c = context();
    const courses = B.getCourses(c.u.programme, c.curYear);
    const cid = ui.lvCourse || (r.open.courseId && courses.some((x) => x.id === r.open.courseId) ? r.open.courseId : courses[0] && courses[0].id);
    const topics = cid ? B.getTopics(cid) : [];
    const picked = ui.lvTopics || [];
    body = html`<h2>Start a live quiz</h2>
      <p class="small-note" style="text-align:left">Everyone in ${r.open.name} gets the same question at once, with 20 seconds each. Points for right answers, plus a bit for speed.</p>
      <div class="field"><label for="lv-course">Course</label><select class="input" id="lv-course" data-change="lvCourse">${courses.map((x) => html`<option value="${x.id}"${raw(sel(cid, x.id))}>${x.name}</option>`)}</select></div>
      <span class="lbl">Topics</span>
      <div class="tags">${topics.map((t, i) => html`<button type="button" class="tag" aria-pressed="${picked.includes(i + 1)}" data-click="lvTopic" data-t="${i + 1}">Topic ${i + 1}</button>`)}</div>
      <div class="field"><label for="lv-count">Questions</label><select class="input" id="lv-count" data-bind="lvCount">${[5, 10, 15, 20].map((n) => html`<option value="${n}"${raw(sel(ui.lvCount || 10, n))}>${n} questions</option>`)}</select></div>
      <button type="button" class="btn" data-click="liveCreate" data-course="${cid || ''}" ${picked.length ? '' : 'disabled'}>Start live quiz</button>`;
  } else if (k === 'badge') {
    const b = BADGES[ui.badgeOpen]; const got = shelf(B.getProgress().badges)[ui.badgeOpen];
    body = html`<div class="badge-detail">${raw(medalSvg(ui.badgeOpen, 110, { locked: !got }))}<h2>${b.name}</h2><p>${b.how}</p>
      <span class="chip ${got ? 'chip-green' : 'chip-grey'}">${got ? 'Earned ' + (got.count > 1 ? got.count + ' times' : 'once') + (got.first ? ' · first on ' + new Date(got.first).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '') : 'Not earned yet'}</span></div>`;
  } else if (k === 'share') {
    body = viewShareSheet();
  }
  return html`<div class="overlay" data-click="closeSheetBg"><div class="sheet" role="dialog" aria-modal="true"><div class="grabber"></div>${body}
    ${when(k !== 'rules', () => html`<button type="button" class="btn-plain" data-click="closeSheet">Close</button>`)}</div></div>`;
}

// ---------- Progress & Badges ----------
const GROUPS = ['Scores', 'Speed', 'Improvement', 'Streaks', 'Big goals'];
function weekDots(days) {
  const set = new Set(days || []);
  const t = todayISO();
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(t + 'T12:00:00'); d.setDate(d.getDate() - i);
    const iso = d.toISOString().slice(0, 10);
    out.push({ iso, on: set.has(iso), today: i === 0, label: d.toLocaleDateString('en-GB', { weekday: 'narrow' }) });
  }
  return out;
}
function tabProgress(c) {
  const courses = cwaCourses(c);
  const done = courses.filter((x) => x.score != null).length;
  const semNow = (c.curYear - 1) * 2 + c.sem.n;
  const quizzes = B.quizzesFinished();
  const prog = B.getProgress();
  const s = prog.streak || { current: 0, best: 0, rest: 0 };
  const got = shelf(prog.badges);
  const nGot = Object.keys(got).length;
  const lite = st().lite || 'auto';
  if (ui.usage == null) { ui.usage = 'loading'; OFF.storageUsed().then((n) => { ui.usage = n; render(); }); }
  if (ui.myCh == null && OFF.online()) { ui.myCh = []; B.myChallenges().then((l) => { ui.myCh = l || []; render(); }, () => {}); }
  const files = OFF.savedFiles();
  return html`
    <div class="card">
      <div class="between"><strong style="font-size:15px">${c.progLen}-year programme</strong><span>Semester ${semNow} of ${c.progLen * 2}</span></div>
      <div class="segs">${Array.from({ length: c.progLen * 2 }, (_, i) => html`<div class="${i < semNow - 1 ? 'done' : i === semNow - 1 ? 'now' : ''}"></div>`)}</div>
      <div class="yearlabels">${Array.from({ length: c.progLen }, (_, i) => html`<span class="${i + 1 === c.curYear ? 'cur' : ''}">Year ${i + 1}</span>`)}</div>
    </div>
    <div class="streak-big">
      <div class="between"><div class="row-i">${icon('flame', 26)}<strong>${s.current ? s.current + '-day streak' : 'No streak yet'}</strong></div><span>Best ${s.best || 0}</span></div>
      <div class="dots7">${weekDots(prog.days).map((d) => html`<span class="${d.on ? 'on' : ''}${d.today ? ' today' : ''}"><i></i>${d.label}</span>`)}</div>
      <small>${s.today ? 'Today counts. Come back tomorrow to keep it going.' : 'Finish a quiz (10+ questions), a drill or a live quiz today to keep it.'} ${s.rest ? 'You used ' + s.rest + ' rest day' + (s.rest > 1 ? 's' : '') + ': one missed day per 7-day run is forgiven.' : 'One missed day per 7-day run is forgiven.'}</small>
    </div>
    <div class="between"><strong class="section-title">Badges</strong><span class="muted-s">${nGot} of ${BADGE_ORDER.length} earned</span></div>
    ${GROUPS.map((g) => html`<span class="caption">${g}</span>
      <div class="shelf">${BADGE_ORDER.filter((id) => BADGES[id].group === g).map((id) => html`<button type="button" class="medal-btn${got[id] ? '' : ' locked'}" data-click="openBadge" data-id="${id}">
        ${raw(medalSvg(id, 64, { locked: !got[id] }))}<span>${BADGES[id].name}</span>${when(got[id] && got[id].count > 1, () => html`<em>×${got[id].count}</em>`)}</button>`)}</div>`)}
    <div class="tiles">
      <div class="card-sm"><span>Current year</span><strong>Year ${c.curYear}</strong></div>
      <div class="card-sm"><span>This semester</span><strong>${done}/${courses.length} tested</strong></div>
      <div class="card-sm"><span>Quizzes finished</span><strong>${quizzes}</strong></div>
      <div class="card-sm"><span>Semester week</span><strong>${c.sem.week ? 'Week ' + c.sem.week : 'Not started'}</strong></div>
    </div>
    ${when(ui.myCh && ui.myCh.length, () => html`<strong class="section-title">Quizzes you sent</strong>
      ${ui.myCh.map((x) => html`<div class="row-card"><span>${x.course || 'Quiz'}${x.topic ? ' · ' + quizLabel(x.topic, x.mode) : ''}<small>${x.tried ? x.tried + ' friend' + (x.tried > 1 ? 's' : '') + ' tried it' : 'No one has tried it yet'}${(x.shared || []).length ? ' · ' + x.shared.map((p) => p.name + ' ' + p.pct + '%').join(', ') : ''}</small></span></div>`)}`)}
    <strong class="section-title">Data and storage</strong>
    <div class="card form-card">
      <span class="lbl">Data-light mode</span>
      <div class="seg-switch" role="group" aria-label="Data-light mode">${[['auto', 'Auto'], ['on', 'On'], ['off', 'Off']].map(([v, l]) => html`<button type="button" aria-pressed="${lite === v}" data-click="setLite" data-v="${v}">${l}</button>`)}</div>
      <span class="muted-s">${liteOn() ? 'On now: ' : 'When on: '}system fonts, no auto-downloads, chat refreshes every 20 seconds instead of staying connected, and slides ask before downloading. Auto turns it on when your phone is in data saver or on a slow network.</span>
      <div class="between"><span>Stored on this ${detectPlatform() === 'computer' ? 'computer' : 'phone'}</span><strong>${ui.usage === 'loading' ? '…' : OFF.mb(ui.usage)}</strong></div>
      <div class="between"><span>Slide files saved offline</span><strong>${files.length}${files.length ? ' · ' + OFF.mb(files.reduce((n, f) => n + (f.size || 0), 0)) : ''}</strong></div>
      <div class="between"><span>Quiz sets saved offline</span><strong>${OFF.setCount()}</strong></div>
      ${when(files.length || OFF.setCount(), () => html`<button type="button" class="btn btn-sm btn-white" data-click="clearSaved">Remove saved files and quiz sets</button>`)}
    </div>
    <div class="field"><label for="p-year">Moved up a year? Change your current year</label>
      <select class="input" id="p-year" data-change="changeYear">${Array.from({ length: c.progLen }, (_, i) => html`<option value="${i + 1}"${raw(sel(c.curYear, i + 1))}>Year ${i + 1}</option>`)}</select></div>
    <button type="button" class="btn-plain signout" data-click="signOut">Sign out of this device</button>`;
}

/** New medals, shown big on the result screen. */
function newBadges(ids) {
  const list = (ids || []).map((id) => (String(id).startsWith('master') ? 'master' : id)).filter((id) => BADGES[id]);
  if (!list.length) return '';
  return html`<div class="medal-reveal">
    <span class="caption" style="color:#FDE68A">New badge${list.length > 1 ? 's' : ''}!</span>
    <div class="medal-row">${list.map((id) => html`<button type="button" class="medal-new" data-click="openBadge" data-id="${id}">${raw(medalSvg(id, list.length > 2 ? 72 : 92))}<strong>${BADGES[id].name}</strong><span>${BADGES[id].how}</span></button>`)}</div>
  </div>`;
}

// ---------- Result screen, "Want to try too?" ----------
function viewResult() {
  const r = ui.result;
  const s = r;
  const course = B.findCourse(r.courseId) || { name: 'Course' };
  const missed = (r.items || []).filter((q) => !q.correct && !q.dropped).length;
  const streak = r.streak && r.streak.current;
  const cmp = ui.compare && ui.compare.code === r.challenge ? ui.compare.data : null;
  if (r.challenge && !ui.compare) { ui.compare = { code: r.challenge, data: null }; B.challengeCompare(r.challenge).then((d) => { if (ui.compare && ui.compare.code === r.challenge) { ui.compare.data = d; render(); } }, () => {}); }
  return html`
    <div class="score-hero">
      <span>${course.name} · ${r.challenge ? 'Friend\'s quiz' : quizLabel(r.topic, r.mode)}</span>
      <span class="big">${s.pct == null ? '–' : s.pct + '%'}</span>
      <small>${s.questions != null && s.questions !== s.total ? s.right + ' of ' + s.total + ' marks · ' + s.questions + ' questions' : s.right + ' of ' + s.total + ' correct'}${s.dropped ? ' · ' + s.dropped + ' question' + (s.dropped > 1 ? 's' : '') + ' dropped after checking' : ''}</small>
    </div>
    ${newBadges(r.badges)}
    ${when(streak || missed, () => html`<div class="result-lines">
      ${when(streak, () => html`<span>${icon('flame', 18)}${streak}-day streak${r.streak.today ? ': today counts' : ''}</span>`)}
      ${when(missed, () => html`<button type="button" class="linkish" data-click="go" data-tab="note">${icon('book', 18)}${missed} mistake${missed > 1 ? 's' : ''} saved to your Notebook</button>`)}
    </div>`)}
    ${when(r.challenge && cmp, () => compareCard(cmp, true))}
    ${when(!r.challenge && r.id && OFF.online(), () => html`<button type="button" class="btn btn-go" data-click="openShare">${icon('users', 18)}Want to try too? Send to a friend</button>`)}
    <button type="button" class="btn ${r.challenge || !r.id ? '' : 'btn-white'}" data-click="closeResult">${r.challenge ? 'Done' : 'Back to topics'}</button>
    <strong class="section-title">Your answers</strong>
    <div class="review-list">${r.items.map((q, i) => {
      if (q.kind === 'fill' || q.kind === 'case') return reviewTyped(q, i);
      const yours = q.yours;
      return html`<div class="review-item"><strong>${i + 1}. ${q.q}</strong>
        ${q.dropped ? html`<span class="why">Dropped from your score after checking.</span>`
        : html`<span class="${q.correct ? 'right' : 'wrong'}">${q.correct ? 'Correct' : 'Your answer: ' + (yours == null ? 'none' : 'ABCDEF'[yours] + '. ' + q.opts[yours])}</span>
          ${when(!q.correct, () => html`<span>Answer: ${'ABCDEF'[q.ans]}. ${q.opts[q.ans]}</span>`)}
          <span class="why">${q.why}</span>`}</div>`;
    })}</div>`;
}
const shareLink = (code) => location.origin + location.pathname.replace(/index\.html$/, '') + '?t=' + code;
function shareText(sh) {
  const r = ui.result || {};
  const course = B.findCourse(sh.courseId || r.courseId) || {};
  const what = (course.code || course.name || 'a course') + ' ' + quizLabel(sh.topic || r.topic, sh.mode || r.mode);
  return (sh.show && sh.pct != null ? 'I got ' + sh.pct + '% on ' + what + ' on QuoRoom.' : 'I just did a ' + what + ' quiz on QuoRoom.') + ' Want to try too? Same questions, no pressure: ' + shareLink(sh.code);
}
function viewShareSheet() {
  const sh = ui.share;
  if (!sh) return '';
  return html`<h2>Want to try too?</h2>
    <p class="small-note" style="text-align:left">Send a friend the same questions. They see their own answers after they finish. The link works for 14 days.</p>
    <label class="toggle">Show my score (${sh.pct}%) to friends<input type="checkbox" ${sh.show ? 'checked' : ''} data-change="shareShow" ${sh.code ? 'disabled' : ''}></label>
    ${!sh.code ? html`<button type="button" class="btn" data-click="makeShare" ${sh.busy ? 'disabled' : ''}>${sh.busy ? 'Making link…' : 'Make my link'}</button>`
    : html`<div class="code-box"><span>Link</span><strong class="link-txt">${shareLink(sh.code)}</strong></div>
      <a class="btn btn-wa" href="https://wa.me/?text=${encodeURIComponent(shareText(sh))}" target="_blank" rel="noopener">Send on WhatsApp</a>
      <div class="two"><button type="button" class="btn btn-sm btn-white" data-click="copyShare">${icon('copy', 16)}Copy link</button>${when(navigator.share, () => html`<button type="button" class="btn btn-sm btn-white" data-click="nativeShare">${icon('share', 16)}More apps</button>`)}</div>`}`;
}

function compareCard(cmp, toggle) {
  return html`<div class="card compare">
    <strong>You and ${cmp.owner}</strong>
    <div class="vs"><div><span>You</span><strong>${cmp.mePct}%</strong></div>${cmp.ownerPct != null ? html`<div><span>${cmp.owner}</span><strong>${cmp.ownerPct}%</strong></div>` : html`<div><span>${cmp.owner}</span><small>kept their score private</small></div>`}</div>
    ${when(cmp.both != null, () => html`<span class="muted-s">Both right: ${cmp.both} · only you: ${cmp.onlyMe} · only ${cmp.owner}: ${cmp.onlyOwner}</span>`)}
    ${when(toggle, () => html`<label class="toggle">Let ${cmp.owner} see my score<input type="checkbox" ${cmp.shared ? 'checked' : ''} data-change="shareBack"></label><span class="muted-s">Off unless you turn it on.</span>`)}
  </div>`;
}
// A friend's link (?t=CODE) opened in the app.
function challengeCard() {
  const ch = ui.challenge;
  if (!ch) return '';
  const i = ch.info;
  if (!i) return ch.err ? html`<div class="ch-card"><strong>Friend's quiz</strong><span>${ch.err}</span><button type="button" class="btn-plain" data-click="dropChallenge">Close</button></div>` : html`<div class="ch-card"><span>Opening your friend's quiz…</span></div>`;
  const label = (i.courseCode || i.courseName) + ' · ' + quizLabel(i.topic, i.mode);
  return html`<div class="ch-card">
    <span class="chip chip-go" style="align-self:flex-start">Want to try too?</span>
    <strong>${i.mine ? 'This is your own quiz link' : i.owner + ' sent you a quiz'}</strong>
    <span>${label}${i.topicName ? ': ' + i.topicName : ''} · ${i.count} questions${i.ownerPct != null ? ' · ' + i.owner + ' got ' + i.ownerPct + '%' : ''}</span>
    ${i.mine ? html`<span class="muted-s">Send it to a friend. You'll see who tried it under Progress &amp; Badges.</span><button type="button" class="btn-plain" data-click="dropChallenge">Close</button>`
    : i.done ? html`<span class="muted-s">You've done this one.</span>${when(ch.cmp, () => compareCard(ch.cmp, false))}<div class="two"><button type="button" class="btn btn-sm" data-click="viewChallengeResult">See how you compare</button><button type="button" class="btn-plain" data-click="dropChallenge">Close</button></div>`
    : i.expired && !i.inProgress ? html`<span class="muted-s">This link has expired (links last 14 days).</span><button type="button" class="btn-plain" data-click="dropChallenge">Close</button>`
    : html`<span class="muted-s">It doesn't count towards your CWA Predictor. No timer.</span><div class="two"><button type="button" class="btn btn-sm btn-go" data-click="startChallenge">${i.inProgress ? 'Continue' : 'Try it'}</button><button type="button" class="btn-plain" data-click="dropChallenge">Not now</button></div>`}
  </div>`;
}
const CH_KEY = 'quoroom.challenge';
function readChallengeParam() {
  const m = /[?&]t=([A-Za-z0-9]{4,12})/.exec(location.search);
  if (m) {
    try { localStorage.setItem(CH_KEY, m[1].toUpperCase()); } catch (e) { /* ignore */ }
    history.replaceState(null, '', location.pathname);
  }
  try { return localStorage.getItem(CH_KEY); } catch (e) { return null; }
}
function loadChallenge() {
  const code = readChallengeParam();
  if (!code || !user() || (ui.challenge && ui.challenge.code === code)) return;
  ui.challenge = { code, info: null, err: '' };
  B.challengeInfo(code).then((i) => { ui.challenge.info = i; if (!i) ui.challenge.err = 'That link doesn\'t work. Ask your friend to send it again.'; render(); },
    (e) => { ui.challenge.err = OFF.isNetworkError(e) ? 'Connect to the internet to open your friend\'s quiz.' : e.message; render(); });
}
function pendingChallengeNote() {
  let code = null; try { code = localStorage.getItem(CH_KEY); } catch (e) { /* ignore */ }
  return code ? html`<div class="ch-note">${icon('users', 18)}<span>A friend sent you a quiz. Sign up or sign in, and it opens straight after.</span></div>` : '';
}

function tabCalendar(c) {
  const today = todayISO();
  const start = c.sem.start;
  const first = Math.max(1, (c.sem.week || 1) - 2);
  const examWeeks = new Set(c.events.filter((e) => !e.draft && e.type === 'Exams' && e.date >= start).map((e) => weekOf(start, e.date)));
  const weeks = Array.from({ length: 6 }, (_, i) => first + i);
  const items = c.events.filter((e) => !e.draft && e.date >= today && audienceMatch(e.aud, c.u)).slice(0, 5)
    .map((e) => ({ title: e.title, date: e.date, when: fmtDate(e.date, { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + relativeDay(e.date), dot: e.type === 'Exams' ? 'green' : e.type === 'Holiday' ? 'orange' : '' }))
    .concat(st().reminders.filter((r) => r.date >= today).map((r) => ({ id: r.id, title: r.title, date: r.date, when: 'Your reminder · ' + fmtDate(r.date, { weekday: 'short', day: 'numeric', month: 'short' }), dot: 'black' })))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  return html`
    <div class="weeks">${weeks.map((n) => html`<div class="week${n === c.sem.week ? ' now' : examWeeks.has(n) ? ' exam' : ''}">Wk<strong>${n}</strong></div>`)}</div>
    <strong class="section-title">Coming up</strong>
    ${items.length ? items.map((ev) => html`<div class="event"><span class="dot ${ev.dot}"></span><span class="txt"><strong>${ev.title}</strong><span>${ev.when}</span></span>
      ${when(ev.id, () => html`<button type="button" class="icon-btn" data-click="removeReminder" data-id="${ev.id}" aria-label="Remove reminder ${ev.title}">${icon('x', 16)}</button>`)}</div>`)
      : html`<p class="small-note">Nothing coming up yet.</p>`}
    <label class="toggle">Remind me about events<input type="checkbox" ${st().remindOn ? 'checked' : ''} data-change="toggleRemind"></label>
    <form class="reminder-form" data-submit="addReminder">
      <label class="lbl" for="r-title">Set a reminder</label>
      <input class="input" id="r-title" placeholder="e.g. Class quiz, Course 3" value="${ui.rTitle}" data-bind="rTitle">
      <div class="line"><input class="input" type="date" aria-label="Reminder date" min="${today}" value="${ui.rDate}" data-bind="rDate"><button type="submit" class="add">Add</button></div>
    </form>`;
}

function viewInstall() {
  const detected = detectPlatform();
  const platform = ui.platform || detected;
  const line = 'Looks like you\'re on ' + ({ ios: 'an iPhone', android: 'Android', computer: 'a computer' })[detected] + '. Not right? Switch below.';
  const step = (n, text, ic, last) => html`<li class="${last ? 'last' : ''}"><span>${n}</span><span>${raw(text)}</span>${ic || ''}</li>`;
  return html`
  <div class="overlay" data-click="dismissBackdrop">
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="inst-title">
      <div class="grabber"></div>
      <div class="sheet-head"><div class="logo-tile">Q</div><div><h2 id="inst-title">Install QuoRoom</h2><span>Opens like an app, from your home screen or desktop.</span></div></div>
      <div class="field" style="gap:6px"><span class="caption">${line}</span>
        <div class="seg-switch" role="group" aria-label="Show steps for">
          <button type="button" aria-pressed="${platform === 'ios'}" data-click="pickPlatform" data-p="ios">iPhone</button>
          <button type="button" aria-pressed="${platform === 'android'}" data-click="pickPlatform" data-p="android">Android</button>
          <button type="button" aria-pressed="${platform === 'computer'}" data-click="pickPlatform" data-p="computer">Computer</button>
        </div></div>
      ${platform === 'ios' ? html`
        <ol class="steps">
          ${step(1, 'Open QuoRoom in <strong>Safari</strong>')}
          ${step(2, 'Tap the <strong>Share</strong> button', icon('share', 24, 'role="img" aria-label="Share icon"'))}
          ${step(3, 'Scroll down, tap <strong>Add to Home Screen</strong>', icon('plusbox', 24, 'role="img" aria-label="Add icon"'))}
          ${step(4, 'Tap <strong>Add</strong> in the top corner. Done!', null, true)}
        </ol>
        <button type="button" class="btn" data-click="dismissInstall">Got it</button>`
      : platform === 'computer' && !ui.installed ? html`
        ${when(deferredPrompt, () => html`<button type="button" class="btn" data-click="installNow">${icon('download', 20)}Install app</button>
          <p class="hint">Or do it from the browser:</p>`)}
        <ol class="steps">
          ${step(1, 'Open QuoRoom in <strong>Chrome</strong> or <strong>Edge</strong>')}
          ${step(2, 'Click the <strong>install icon</strong> at the right end of the address bar', icon('download', 24, 'role="img" aria-label="Install icon"'))}
          ${step(3, 'Click <strong>Install</strong>. QuoRoom opens in its own window. Done!', null, true)}
        </ol>
        <p class="hint">On a Mac with Safari: File menu, then <strong>Add to Dock</strong>.</p>`
      : ui.installed ? html`
        <div class="installed">${icon('check', 22)}QuoRoom is on your home screen</div>
        <button type="button" class="btn btn-dark" data-click="dismissInstall">Continue</button>`
      : html`
        ${when(deferredPrompt, () => html`<button type="button" class="btn" data-click="installNow">${icon('download', 20)}Install app</button>
          <p class="hint">No button prompt? Do it from Chrome instead:</p>`)}
        <ol class="steps">
          ${step(1, 'Tap Chrome\'s <strong>menu</strong> (top right)', raw('<svg class="ic" width="24" height="24" viewBox="0 0 24 24" fill="#2563EB" role="img" aria-label="Three-dot menu icon"><circle cx="12" cy="5" r="2"></circle><circle cx="12" cy="12" r="2"></circle><circle cx="12" cy="19" r="2"></circle></svg>'))}
          ${step(2, 'Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>')}
          ${step(3, 'Confirm with <strong>Install</strong>. Done!', null, true)}
        </ol>`}
      <button type="button" class="btn-plain" data-click="dismissInstall">Maybe later</button>
    </div>
  </div>`;
}

// ---------- Render ----------
let lastKey = '';
function render() {
  const scr = screen();
  const main = root.querySelector('.scroll');
  const key = scr + '|' + ui.tab + '|' + ui.resCourse + '|' + !!ui.quiz + '|' + !!ui.result + '|' + ui.cwaView + '|' + ui.nbCourse + '|' + !!ui.drill + '|' + (R().open && R().open.id) + '|' + R().liveId;
  const ae = document.activeElement;
  const fid = ae && ae.id && root.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName) ? ae.id : null;
  let selA = null, selB = null; try { if (fid) { selA = ae.selectionStart; selB = ae.selectionEnd; } } catch (e) { /* number inputs */ }
  const keep = main && key === lastKey ? main.scrollTop : 0;
  const view = scr === 'home' ? viewHome() : scr === 'verify' ? viewVerify() : scr === 'signin' ? viewSignin() : viewSignup();
  root.classList.toggle('is-home', scr === 'home');
  root.innerHTML = view.toString() + (ui.toast ? `<div class="toast" role="status">${ui.toast.replace(/[<>&]/g, '')}</div>` : '');
  const m2 = root.querySelector('.scroll');
  if (m2) m2.scrollTop = keep;
  lastKey = key;
  if (fid) { const f = document.getElementById(fid); if (f) { f.focus({ preventScroll: true }); try { if (selA != null) f.setSelectionRange(selA, selB); } catch (e) { /* ignore */ } } }
}

// ---------- Actions ----------
const actions = {
  pickCollege() { ui.f_programme = ''; ui.f_year = ''; render(); },
  pickProgramme() { ui.f_year = ''; render(); },
  async signup() {
    ui.submitted = true; ui.sendErr = '';
    const finishing = B.needsProfile();
    const v = formValues();
    const errs = signupErrors(finishing ? { ...v, email: 'signed-in@example.com' } : v);
    if (!finishing && !B.emailCodes && (ui.f_pw || '').length < 6) errs.pw = 1;
    if (Object.keys(errs).length) { render(); const bad = root.querySelector('.bad'); if (bad) bad.focus(); return; }
    ui.sending = true; render();
    const profile = { name: v.name.trim(), email: v.email.trim(), phone: v.phone.replace(/[\s-]/g, ''), college: v.college, programme: v.programme, year: +v.year };
    try {
      if (finishing) {
        const r = await B.completeProfile(profile);
        if (!r.ok) ui.sendErr = r.error; else afterSignIn();
      } else {
        const res = await B.startSignup(B.emailCodes ? profile : { ...profile, password: ui.f_pw });
        if (res.error) ui.sendErr = res.error;
        else if (res.signedIn) { ui.f_pw = ''; afterSignIn(); }
        ui.code = ''; ui.codeErr = ''; ui.resent = false; ui.devCode = res.sent ? '' : res.devCode || '';
      }
    } catch (e) { ui.sendErr = e.message; }
    ui.sending = false; render();
  },
  showSignin() { ui.signin = true; ui.sendErr = ''; ui.s_email = ui.s_email || ui.f_email; render(); },
  showSignup() { ui.signin = false; ui.sendErr = ''; render(); },
  async signin() {
    const email = (ui.s_email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { ui.sendErr = 'Enter the email you signed up with.'; return render(); }
    if (!B.emailCodes && !ui.s_pw) { ui.sendErr = 'Enter your password.'; return render(); }
    ui.sending = true; ui.sendErr = ''; render();
    const r = await B.startSignIn(email, ui.s_pw).catch((e) => ({ error: e.message }));
    ui.sending = false;
    if (r.error) ui.sendErr = r.error; else if (r.signedIn) { ui.s_pw = ''; ui.signin = false; afterSignIn(); } else { ui.code = ''; ui.codeErr = ''; ui.resent = false; ui.devCode = ''; }
    render();
  },
  async verify() {
    const code = (ui.code || '').replace(/\D/g, '');
    if (!/^\d{6}$/.test(code)) { ui.codeErr = 'Enter all 6 digits from the email.'; return render(); }
    ui.sending = true; render();
    const r = await B.verifyCode(code).catch((e) => ({ ok: false, error: e.message }));
    ui.sending = false;
    if (!r.ok) { ui.codeErr = r.error; return render(); }
    ui.codeErr = ''; ui.signin = false;
    afterSignIn();
    render();
  },
  async resend() {
    const r = await B.resendCode();
    ui.resent = !r.error; ui.codeErr = r.error || ''; ui.devCode = r.sent ? '' : r.devCode || '';
    render();
  },
  backToSignup() {
    const p = B.cancelPending();
    if (p && p.profile) Object.assign(ui, { f_name: p.profile.name, f_email: p.profile.email, f_phone: p.profile.phone, f_college: p.profile.college, f_programme: p.profile.programme, f_year: String(p.profile.year) });
    if (p && p.kind === 'signin') { ui.signin = true; ui.s_email = p.email; }
    ui.devCode = ''; render();
  },
  go(el) {
    const to = el.dataset.tab;
    if (to !== 'rooms' || ui.tab === 'rooms') { stopRoomLive(); stopLive(); R().open = null; R().liveId = null; R().live = null; }
    if (to === 'cwa' && ui.tab !== 'cwa') ui.cwaView = 'hub';
    if (to === 'note' && ui.tab !== 'note') { ui.nbCourse = null; if (ui.drill && ui.drill.done) ui.drill = null; }
    ui.tab = to; ui.installOpen = false; ui.sheet = null; ui.resume = null; if (ui.tab !== 'quiz') { ui.result = null; ui.compare = null; }
    render(); const sc = root.querySelector('.scroll'); if (sc) sc.scrollTop = 0;
  },
  pickYear(el) { ui.resYear = +el.dataset.year; ui.resCourse = null; ui.resume = null; render(); },
  openCourse(el) { ui.resCourse = el.dataset.id; ui.resume = null; ui.resKind = 'all'; render(); },
  resKind(el) { ui.resKind = el.dataset.k; render(); },
  backToCourses() { ui.resCourse = null; ui.resume = null; render(); },
  async openSlide(el) {
    const id = el.dataset.id;
    const f = (B.getUploads(ui.resCourse) || []).find((u) => u.id === id);
    if (OFF.fileSaved(id)) {
      const win = window.open('', '_blank');
      const url = await OFF.openSaved(id);
      if (url) { if (win) win.location.href = url; else window.open(url, '_blank'); return; }
      if (win) win.close();
    }
    if (!OFF.online()) return toast('This file isn\'t saved on this phone. Tap Save next to it when you\'re online.');
    if (liteOn() && f && f.size > 2 * 1048576 && !confirm('Data-light is on. This file is ' + OFF.mb(f.size) + '. Open it anyway?')) return;
    const win = window.open('', '_blank'); // open now so phones don't block the pop-up
    const url = await B.fileUrl(id);
    if (url && win) { win.opener = null; win.location.href = url; return; }
    if (win) win.close();
    if (url) window.open(url, '_blank', 'noopener');
    else toast('This sample file isn\'t stored on this device yet. Upload slides from the admin side to open them here.');
  },
  pickMode(el) {
    const topic = +el.dataset.topic, mode = el.dataset.mode;
    if (!OFF.online()) {
      const set = mode === 'only' && OFF.getSet(ui.resCourse, topic);
      if (!set) return toast('You\'re offline and this quiz isn\'t saved. Save it next time you\'re online.');
      ui.quiz = JSON.parse(JSON.stringify(set)); ui.result = null; ui.resume = null; render(); root.querySelector('.scroll').scrollTop = 0; return;
    }
    if (B.getAttempt(ui.resCourse, topic, mode)) { ui.resume = { topic, mode }; render(); root.querySelector('.scroll').scrollTop = 0; return; }
    startQuiz(topic, mode);
  },
  async continueAttempt() {
    const { topic, mode } = ui.resume;
    ui.resume = null; ui.rep = null; ui.result = null; ui.quizLoading = true; ui.quizStatus = ''; render();
    try { ui.quiz = await B.resumeQuiz(ui.resCourse, topic, mode); if (!ui.quiz) toast('That attempt was finished on another device.'); }
    catch (e) { console.error(e); toast(e.message || 'Couldn\'t load your attempt. Try again.'); }
    ui.quizLoading = false; render();
    if (ui.quiz && ui.quiz.deadline && Date.now() >= ui.quiz.deadline) { toast('Time ran out on this test, so it has been marked.'); await finishQuiz(); }
  },
  restartAttempt() { const { topic, mode } = ui.resume; startQuiz(topic, mode); },
  pickOpt(el) { ui.quiz.answers[ui.quiz.q] = +el.dataset.i; saveQ(ui.quiz); render(); },
  pickPart(el) {
    const z = activeZ(), q = z.questions[z.q];
    if (z !== ui.quiz && ui.drill.checked) return;
    const a = Array.isArray(z.answers[z.q]) ? z.answers[z.q] : q.parts.map(() => null);
    a[+el.dataset.p] = +el.dataset.i; z.answers[z.q] = a; if (z === ui.quiz) saveQ(z); render();
  },
  toggleCase() { ui.caseHidden = !ui.caseHidden; render(); },
  async reportResult(el) {
    const id = el.dataset.id;
    try { await B.reportQuestion(id, 'My answer should be accepted'); ui.repDone = { ...(ui.repDone || {}), [id]: true }; }
    catch (e) { toast(e.message || 'Couldn\'t send the report. Try again.'); }
    render();
  },
  setTimerPer(el) { st().timerPer = +el.value || 0; B.saveStudent(); render(); },
  prevQ() { const z = ui.quiz; if (!z || z.q === 0) return; z.q--; ui.rep = null; ui.caseHidden = false; saveQ(z); render(); root.querySelector('.scroll').scrollTop = 0; },
  jumpQ(el) { const z = ui.quiz; if (!z) return; z.q = +el.dataset.i; ui.rep = null; ui.caseHidden = false; saveQ(z); render(); root.querySelector('.scroll').scrollTop = 0; },
  async nextQ() {
    const z = ui.quiz; ui.rep = null;
    if (z.q + 1 < z.questions.length) { z.q++; ui.caseHidden = false; saveQ(z); render(); root.querySelector('.scroll').scrollTop = 0; return; }
    const blank = z.questions.filter((qq, i) => !answered(qq, z.answers[i])).length;
    if (blank && !(z.deadline && Date.now() >= z.deadline) && !confirm(blank + ' question' + (blank === 1 ? ' has' : 's have') + ' no answer yet. Finish anyway?')) return;
    await finishQuiz();
  },
  leaveQuiz() { saveQ(ui.quiz); ui.quiz = null; ui.rep = null; render(); },
  closeResult() { const ch = ui.result && ui.result.challenge; ui.result = null; ui.compare = null; if (ch) { ui.tab = 'home'; } render(); },
  openReport() { ui.rep = { qid: ui.quiz.questions[ui.quiz.q].id }; render(); },
  cancelReport() { ui.rep = null; render(); },
  async sendReport(el) {
    try { await B.reportQuestion(ui.rep.qid, el.dataset.reason); ui.rep = { ...ui.rep, sent: true }; }
    catch (e) { toast(e.message || 'Couldn\'t send the report. Try again.'); }
    render();
  },
  async changeYear(el) { ui.resYear = null; ui.resCourse = null; await B.updateUser({ year: +el.value }).catch((e) => toast(e.message)); render(); },
  async signOut() {
    const msg = B.mode === 'demo' ? 'Sign out? In demo mode your quiz history on this device will be cleared.' : 'Sign out of QuoRoom on this device? Your progress stays saved in your account.';
    if (!confirm(msg)) return;
    await B.signOut();
    Object.assign(ui, { tab: 'home', submitted: false, signin: B.mode !== 'demo', f_name: '', f_email: '', f_phone: '', f_college: '', f_programme: '', f_year: '', resYear: null, resCourse: null, result: null, quiz: null });
    render();
  },
  async toggleRemind(el) {
    st().remindOn = el.checked; B.saveStudent();
    if (el.checked && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
    render(); checkReminders();
  },
  async addReminder() {
    const t = (ui.rTitle || '').trim();
    if (!t || !ui.rDate) return toast('Add a title and a date for the reminder.');
    try { await B.addReminder({ title: t, date: ui.rDate }); ui.rTitle = ''; ui.rDate = ''; } catch (e) { toast(e.message); }
    render();
  },
  async removeReminder(el) { await B.removeReminder(el.dataset.id).catch((e) => toast(e.message)); render(); },
  openInstall() { ui.installOpen = true; render(); },
  pickPlatform(el) { ui.platform = el.dataset.p; render(); },
  async installNow() {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    deferredPrompt = null;
    if (choice.outcome === 'accepted') ui.installed = true;
    render();
  },
  // ---------- v6 actions ----------
  cycleLite() { const order = ['auto', 'on', 'off']; actions.setLite({ dataset: { v: order[(order.indexOf(st().lite || 'auto') + 1) % 3] } }); },
  setLite(el) {
    st().lite = el.dataset.v; B.saveStudent(); rememberLite();
    if (R().open) startRoomLive(R().open.id);
    toast('Data-light ' + (el.dataset.v === 'auto' ? 'on Auto' : el.dataset.v === 'on' ? 'on' : 'off') + (el.dataset.v !== 'auto' ? '. Fonts change next time you open QuoRoom.' : '.'));
  },
  cwaView(el) { ui.cwaView = el.dataset.v; render(); root.querySelector('.scroll').scrollTop = 0; },
  planTarget(el) { patchPlan({ target: el.dataset.t }); },
  planField(el) { patchPlan({ [el.dataset.k]: el.value === '' ? '' : Math.max(0, Math.min(el.dataset.k === 'priorCr' ? 400 : 100, +el.value)) }); },
  planScope(el) { patchPlan({ scope: el.dataset.s }); },
  planLock(el) {
    const p = currentPlan(context()); const locks = { ...p.locks };
    if (el.value === '') delete locks[el.dataset.id]; else locks[el.dataset.id] = Math.max(0, Math.min(100, Math.round(+el.value)));
    patchPlan({ locks });
  },
  planUnlock(el) { const p = currentPlan(context()); const locks = { ...p.locks }; delete locks[el.dataset.id]; patchPlan({ locks }); },
  // Notebook
  nbOpen(el) { ui.nbCourse = el.dataset.id; ui.nbTopic = null; render(); root.querySelector('.scroll').scrollTop = 0; },
  nbBack() { ui.nbCourse = null; ui.nbTopic = null; render(); },
  nbTopic(el) { ui.nbTopic = el.dataset.t === '' ? null : +el.dataset.t; render(); },
  async nbTag(el) {
    const m = B.getMistakes().find((x) => x.id === el.dataset.id); if (!m) return;
    const tag = m.tag === el.dataset.tag ? null : el.dataset.tag;
    m.tag = tag; render();
    await B.setMistake(m.id, tag, m.note).catch((e) => toast(OFF.isNetworkError(e) ? 'Saved on this phone. Reconnect to keep it.' : e.message));
  },
  nbEditNote(el) { const m = B.getMistakes().find((x) => x.id === el.dataset.id); ui.noteDraft[el.dataset.id] = (m && m.note) || ''; render(); const t = root.querySelector('[data-note="' + el.dataset.id + '"]'); if (t) t.focus(); },
  async nbSaveNote(el) {
    const id = el.dataset.id; const m = B.getMistakes().find((x) => x.id === id); if (!m) return;
    m.note = (ui.noteDraft[id] || '').trim() || null; delete ui.noteDraft[id]; render();
    await B.setMistake(id, m.tag, m.note || '').catch((e) => toast(OFF.isNetworkError(e) ? 'Saved on this phone. Reconnect to keep it.' : e.message));
  },
  nbCancelNote(el) { delete ui.noteDraft[el.dataset.id]; render(); },
  startDrill(el) {
    const open = B.getMistakes().filter((m) => m.status !== 'mastered');
    let list = el.dataset.course ? open.filter((m) => m.courseId === el.dataset.course) : el.dataset.all ? open : open.filter(isDue);
    list = list.slice().sort((a, b) => (isDue(b) - isDue(a)) || String(a.due || '').localeCompare(String(b.due || ''))).slice(0, 15);
    if (!list.length) return toast('Nothing to drill right now.');
    ui.drill = { list, i: 0, z: drillZ(list[0]), checked: null, results: [], done: false };
    ui.tab = 'note'; ui.sheet = null; render(); root.querySelector('.scroll').scrollTop = 0;
  },
  drillPick(el) { const d = ui.drill; if (!d || d.checked) return; d.z.answers[0] = +el.dataset.i; actions.drillCheck(); },
  drillCheck() {
    const d = ui.drill; if (!d || d.checked) return;
    const m = d.list[d.i];
    const r = markQuestion(m, d.z.answers[0]);
    d.checked = { right: r.got >= r.out };
    d.results.push({ id: m.id, right: d.checked.right });
    render();
  },
  drillNext() {
    const d = ui.drill; if (!d) return;
    if (d.i + 1 >= d.list.length) return finishDrill();
    d.i++; d.z = drillZ(d.list[d.i]); d.checked = null; render(); root.querySelector('.scroll').scrollTop = 0;
  },
  endDrill() { const d = ui.drill; if (d && !d.done && d.results.length) sendDrill(d.results); ui.drill = null; render(); },
  // Rooms
  reloadRooms() { maybeLoadRooms(true); render(); },
  openRoom(el) {
    const d = R().data; if (!d) return;
    const room = [d.lounge].concat(d.mine).find((x) => x && x.id === el.dataset.id);
    if (room) openRoomObj(room);
  },
  async joinOpen(el) { await joinAndOpen({ id: el.dataset.id }); },
  closeRoom() { stopRoomLive(); R().open = null; R().msgs = []; render(); maybeLoadRooms(true); },
  async olderMsgs() {
    const r = R(); if (!r.open || !r.msgs.length) return;
    const older = await B.roomMessages(r.open.id, r.msgs[0].at).catch((e) => { toast(e.message); return []; });
    r.msgs = older.concat(r.msgs); r.more = older.length >= 30; render();
  },
  async sendMsg() {
    const r = R(); const body = (ui.roomDraft || '').trim();
    if (!r.open || !body) return;
    if (r.data && !r.data.rulesOk) { ui.sheet = 'rules'; return render(); }
    ui.roomDraft = '';
    const input = document.getElementById('chat-input'); if (input) input.value = '';
    try { onRoomMessage(await B.sendMessage(r.open.id, body)); }
    catch (e) { ui.roomDraft = body; if (input) input.value = body; toast(OFF.isNetworkError(e) ? 'Not sent: no connection.' : e.message); }
  },
  msgMenu(el) { ui.msgSel = el.dataset.id; ui.sheet = 'msg'; render(); },
  sheet(el) {
    ui.sheet = el.dataset.s;
    if (ui.sheet === 'liveSetup') { ui.lvTopics = []; ui.lvCourse = null; }
    if (ui.sheet === 'create') { ui.gName = ''; ui.gAbout = ''; ui.gCourse = ''; ui.gOpen = true; }
    if (ui.sheet === 'join') ui.gCode = '';
    render();
  },
  closeSheet() { ui.sheet = null; render(); },
  closeSheetBg(el, ev) { if (ev.target === el) actions.closeSheet(); },
  async acceptRules() {
    try { await B.acceptRoomRules(); if (R().data) R().data.rulesOk = true; ui.sheet = null; render(); const i = document.getElementById('chat-input'); if (i) i.focus(); }
    catch (e) { toast(e.message); }
  },
  gOpen(el) { ui.gOpen = el.dataset.v === '1'; render(); },
  async createGroup() {
    try {
      const room = await B.createRoom({ name: (ui.gName || '').trim(), open: ui.gOpen !== false, about: ui.gAbout, courseId: ui.gCourse || null });
      ui.sheet = null; await reloadRoomsNow(); openRoomObj(findRoom(room.id) || room);
      if (room.code && !room.open) toast('Group made. Share the code ' + room.code + ' with your friends.');
    } catch (e) { toast(e.message); }
  },
  async joinCode() {
    const code = (ui.gCode || '').trim().toUpperCase();
    if (code.length < 4) return toast('Type the 6-letter code.');
    await joinAndOpen({ code });
  },
  async copyCode(el) { await copyText(el.dataset.code); toast('Code copied'); },
  showMembers() {
    const r = R(); ui.sheet = 'members'; r.members = null; render();
    B.roomMembers(r.open.id).then((l) => { r.members = l; render(); }, (e) => toast(e.message));
  },
  async leaveRoom() {
    const r = R(); if (!r.open || !confirm('Leave ' + r.open.name + '?')) return;
    try { await B.leaveRoom(r.open.id); ui.sheet = null; actions.closeRoom(); } catch (e) { toast(e.message); }
  },
  async removeMember(el) {
    const r = R(); if (!r.open || !confirm('Remove ' + el.dataset.name + ' from ' + r.open.name + '?')) return;
    try {
      await B.removeFromRoom(r.open.id, el.dataset.id); toast(el.dataset.name.split(' ')[0] + ' was removed.');
      if (ui.sheet === 'members') actions.showMembers(); else { ui.sheet = null; render(); }
      r.open.members = Math.max(1, r.open.members - 1);
    } catch (e) { toast(e.message); }
  },
  async reportMsg(el) {
    try { await B.reportMessage(ui.msgSel, el.dataset.reason); ui.sheet = null; toast('Reported. An admin will check it. Thank you.'); }
    catch (e) { toast(e.message); }
  },
  async muteUser(el) {
    const on = el.dataset.on === '1', d = R().data;
    try {
      await B.setMute(el.dataset.id, on);
      if (d) d.mutes = on ? Array.from(new Set((d.mutes || []).concat([el.dataset.id]))) : (d.mutes || []).filter((x) => x !== el.dataset.id);
      ui.sheet = null; render(); toast(on ? 'Muted. You won\'t see their messages.' : 'Unmuted.');
    } catch (e) { toast(e.message); }
  },
  // Live quiz
  openLive(el) { ui.tab = 'rooms'; ui.sheet = null; startLive(el.dataset.id); render(); root.querySelector('.scroll').scrollTop = 0; },
  closeLive() { stopLive(); R().liveId = null; R().live = null; render(); },
  async liveJoin() { try { await B.liveJoin(R().liveId); refreshLive(); } catch (e) { toast(e.message); } },
  async liveStart() { try { await B.liveStart(R().liveId); refreshLive(); } catch (e) { toast(e.message); } },
  async liveAnswer(el) {
    const s = R().live; if (!s || s.mine != null || s.phase !== 'question') return;
    s.mine = +el.dataset.i; render();
    try { const r = await B.liveAnswer(R().liveId, s.current, +el.dataset.i); if (r && r.ok === false) toast(r.reason); } catch (e) { toast(e.message); }
    refreshLive();
  },
  lvCourse(el) { ui.lvCourse = el.value; ui.lvTopics = []; render(); },
  lvTopic(el) { const t = +el.dataset.t; const l = ui.lvTopics || []; ui.lvTopics = l.includes(t) ? l.filter((x) => x !== t) : l.concat([t]).sort((a, b) => a - b); render(); },
  async liveCreate(el) {
    if (!(ui.lvTopics || []).length) return toast('Pick at least one topic.');
    try { const id = await B.liveCreate(R().open.id, el.dataset.course, ui.lvTopics, +(ui.lvCount || 10)); ui.sheet = null; startLive(id); render(); }
    catch (e) { toast(e.message); }
  },
  openBadge(el) { ui.badgeOpen = el.dataset.id; ui.sheet = 'badge'; render(); },
  // "Want to try too?"
  openShare() { const r = ui.result; ui.share = { attemptId: r.id, pct: r.pct, show: true, code: null, busy: false, courseId: r.courseId, topic: r.topic, mode: r.mode }; ui.sheet = 'share'; render(); },
  shareShow(el) { ui.share.show = el.checked; render(); },
  async makeShare() {
    const sh = ui.share; sh.busy = true; render();
    try { sh.code = await B.challengeCreate(sh.attemptId, sh.show); } catch (e) { toast(e.message); }
    sh.busy = false; render();
  },
  async copyShare() { await copyText(shareLink(ui.share.code)); toast('Link copied'); },
  async nativeShare() { try { await navigator.share({ title: 'QuoRoom quiz', text: shareText(ui.share) }); } catch (e) { /* closed */ } },
  async shareBack(el) {
    const cmp = ui.compare && ui.compare.data; const code = ui.compare && ui.compare.code;
    try { await B.challengeShare(code, el.checked); if (cmp) cmp.shared = el.checked; toast(el.checked ? 'Your score is shared with ' + (cmp ? cmp.owner : 'your friend') + '.' : 'Your score is private.'); }
    catch (e) { toast(e.message); el.checked = !el.checked; }
  },
  dropChallenge() { try { localStorage.removeItem(CH_KEY); } catch (e) { /* ignore */ } ui.challenge = null; render(); },
  async startChallenge() {
    const ch = ui.challenge; if (!ch) return;
    ui.tab = 'quiz'; ui.result = null; ui.quizLoading = true; render();
    try { ui.quiz = await B.challengeStart(ch.code); ui.compare = null; } catch (e) { toast(e.message); }
    ui.quizLoading = false; render(); root.querySelector('.scroll').scrollTop = 0;
  },
  async viewChallengeResult() {
    const ch = ui.challenge; if (!ch) return;
    ch.cmp = await B.challengeCompare(ch.code).catch((e) => { toast(e.message); return null; });
    render();
  },
  // Offline saving
  async saveFile(el) {
    const id = el.dataset.id; const f = B.getUploads(ui.resCourse).find((u) => u.id === id); if (!f) return;
    if (liteOn() && f.size > 5 * 1048576 && !confirm('This file is ' + OFF.mb(f.size) + '. Download it now to keep offline?')) return;
    ui.saving[id] = true; render();
    try { const n = await OFF.saveFile(B, { ...f, courseId: ui.resCourse }); toast('Saved for offline · ' + OFF.mb(n)); ui.usage = null; }
    catch (e) { toast(e.message || 'Couldn\'t save the file.'); }
    delete ui.saving[id]; render();
  },
  async unsaveFile(el) { await OFF.removeFile(el.dataset.id); ui.usage = null; toast('Removed from this phone. It\'s still online.'); render(); },
  async saveSet(el) {
    const n = +el.dataset.topic, key = 'set' + n;
    ui.saving[key] = true; render();
    try {
      const z = B.getAttempt(ui.resCourse, n, 'only') ? await B.resumeQuiz(ui.resCourse, n, 'only') : await B.startQuiz(ui.resCourse, n, 'only', {});
      if (!z) throw new Error('Couldn\'t get the questions. Try again.');
      OFF.putSet(z); toast('Topic ' + n + ' quiz saved. You can take it offline.');
    } catch (e) { toast(e.message); }
    delete ui.saving[key]; render();
  },
  async clearSaved() {
    if (!confirm('Remove saved slide files and quiz sets from this phone? Your progress stays in your account.')) return;
    await OFF.clearAll(); ui.usage = null; toast('Saved files removed.'); render();
  },
  dismissInstall() { ui.installOpen = false; st().installSeen = true; B.saveStudent(); render(); },
  dismissBackdrop(el, ev) { if (ev.target === el) actions.dismissInstall(); }
};

// ---------- v6 action helpers ----------
function patchPlan(patch) {
  const p = Object.assign(currentPlan(context()), patch);
  const saving = B.savePlan(p);
  render();
  Promise.resolve(saving).catch((e) => toast(OFF.isNetworkError(e) ? 'Plan kept on this phone. Reconnect to save it.' : e.message));
}
const drillZ = (m) => ({ questions: [drillPublic(m)], answers: [null], q: 0 });
async function sendDrill(results) {
  if (!OFF.online()) { OFF.queueDrill(results); return { queued: true }; }
  try { return await B.drillFinish(results); }
  catch (e) { if (OFF.isNetworkError(e)) { OFF.queueDrill(results); return { queued: true }; } toast(e.message); return null; }
}
async function finishDrill() {
  const d = ui.drill; d.done = true; render();
  const out = await sendDrill(d.results);
  if (ui.drill !== d) return;
  if (out && out.queued) d.queued = true; else d.outcome = out || { badges: [] };
  render();
}
const findRoom = (id) => { const d = R().data; return d ? [d.lounge].concat(d.mine).find((x) => x && x.id === id) : null; };
async function reloadRoomsNow() {
  try { R().data = await B.roomsHome(); R().err = ''; roomsLoadedAt = Date.now(); } catch (e) { R().err = e.message; }
}
async function joinAndOpen(args) {
  try { const room = await B.joinRoom(args); ui.sheet = null; await reloadRoomsNow(); openRoomObj(findRoom(room.id) || room); }
  catch (e) { toast(e.message); }
}
async function openRoomObj(room) {
  const r = R();
  r.open = room; r.msgs = []; r.more = false; ui.roomDraft = ''; ui.tab = 'rooms';
  render();
  try { r.msgs = await B.roomMessages(room.id); r.more = r.msgs.length >= 30; }
  catch (e) { toast(OFF.isNetworkError(e) ? 'No connection.' : e.message); }
  if (r.open !== room) return;
  if (r.data && !r.data.rulesOk) ui.sheet = 'rules';
  render();
  const sc = root.querySelector('.scroll'); if (sc) sc.scrollTop = sc.scrollHeight;
  startRoomLive(room.id);
  room.unread = 0; B.markRoomRead(room.id).catch(() => {});
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); }
  catch (e) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch (e2) { /* ignore */ } a.remove(); }
}
/** Answers to the quiz on screen: kept online and in the offline copy. */
function saveQ(z) { if (OFF.online()) B.saveAttempt(z); OFF.updateSet(z); }
/** The question set being answered: a practice quiz, or a Mistake Notebook drill. */
const activeZ = () => (ui.tab === 'note' && ui.drill && !ui.drill.done ? ui.drill.z : ui.quiz);

function afterSignIn() {
  ui.tab = 'home'; ui.submitted = false;
  setTimeout(loadChallenge, 0);
  if (!isStandalone() && !st().installSeen) ui.installOpen = true;
}

async function finishQuiz() {
  const z = ui.quiz;
  if (!z || ui.finishing) return;
  const queue = (msg) => { OFF.queueFinish(z); ui.quiz = null; toast(msg); render(); };
  if (!OFF.online() && !z.challenge) return queue('Saved. Your answers are marked as soon as you\'re back online.');
  ui.finishing = true; ui.rep = null; render();
  try {
    ui.result = await B.finishAttempt(z); ui.quiz = null; ui.compare = null;
    OFF.dropSet(z.courseId, z.topic, z.id);
    if (z.challenge) { try { localStorage.removeItem(CH_KEY); } catch (e) { /* ignore */ } ui.challenge = null; }
  } catch (e) {
    console.error(e);
    if (OFF.isNetworkError(e) && !z.challenge) { ui.finishing = false; return queue('No connection. Your answers are saved and will be marked when you\'re back online.'); }
    toast(e.message || 'Couldn\'t mark your test. Check your connection and tap Finish again.');
  }
  ui.finishing = false; render(); const sc = root.querySelector('.scroll'); if (sc) sc.scrollTop = 0;
}

// The countdown: updates the clock every second; at zero the test is marked.
setInterval(() => {
  const z = ui.quiz;
  if (!z || !z.deadline || ui.finishing) return;
  const left = z.deadline - Date.now();
  const el = document.getElementById('qtimer');
  if (el) { el.textContent = clock(left); el.classList.toggle('low', left < 60000); }
  if (left <= 0) { toast('Time\'s up. Your test has been marked.'); finishQuiz(); }
}, 1000);

async function startQuiz(topic, mode) {
  if (!OFF.online()) return toast('You\'re offline. Only quizzes saved for offline work now.');
  ui.resume = null; ui.rep = null; ui.result = null; ui.quizLoading = true; ui.quizStatus = ''; render();
  try {
    ui.quiz = await B.startQuiz(ui.resCourse, topic, mode, { onStatus: (t) => { ui.quizStatus = t; render(); } });
    const per = st().timerPer || 0;
    if (ui.quiz && per) ui.quiz.deadline = await B.setDeadline(ui.quiz, timerSeconds(ui.quiz, per));
  } catch (e) {
    console.error(e); toast(e.message || 'Couldn\'t load questions. Try again.');
  }
  ui.quizLoading = false; ui.quizStatus = ''; render(); root.querySelector('.scroll').scrollTop = 0;
}

// ---------- Reminders (while the app is open) ----------
// Real background reminders need push from a server; this covers events due today or tomorrow.
async function checkReminders() {
  const s = st();
  if (!s.user || !s.remindOn || !('Notification' in window) || Notification.permission !== 'granted') return;
  const today = todayISO();
  const due = B.getEvents().filter((e) => !e.draft && audienceMatch(e.aud, s.user)).map((e) => ({ id: e.id, title: e.title, date: e.date }))
    .concat(s.reminders.map((r) => ({ id: r.id, title: r.title, date: r.date })))
    .filter((x) => { const d = daysBetween(today, x.date); return d >= 0 && d <= 1; });
  const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
  for (const x of due) {
    const tag = x.id + '@' + today;
    if (s.notified[tag]) continue;
    const body = x.title + ' is ' + relativeDay(x.date) + '.';
    try { if (reg) await reg.showNotification('QuoRoom reminder', { body, tag, icon: 'icons/icon-192.png' }); else new Notification('QuoRoom reminder', { body }); } catch (e) { /* ignore */ }
    s.notified[tag] = true;
  }
  B.saveStudent();
}

// ---------- Start ----------
// Any failed save shows as a short message instead of failing silently.
window.addEventListener('unhandledrejection', (ev) => toast((ev.reason && ev.reason.message) || 'Something went wrong. Try again.'));

await B.init();
delegate(root, actions, () => ui);

// Typing into a fill-in box: store the text without re-rendering (keeps the keyboard open).
root.addEventListener('input', (ev) => {
  const el = ev.target;
  if (el.dataset && el.dataset.note != null) { ui.noteDraft[el.dataset.note] = el.value.slice(0, 500); return; }
  const z = activeZ();
  if (!el.dataset || el.dataset.box == null || !z) return;
  const q = z.questions[z.q], b = +el.dataset.box;
  if (q.kind === 'case') {
    const p = +el.dataset.part;
    const a = Array.isArray(z.answers[z.q]) ? z.answers[z.q] : q.parts.map(() => null);
    const box = Array.isArray(a[p]) ? a[p] : (q.parts[p].nums || []).map(() => '');
    box[b] = el.value.slice(0, 200); a[p] = box; z.answers[z.q] = a;
  } else {
    const a = Array.isArray(z.answers[z.q]) ? z.answers[z.q] : (q.nums || []).map(() => '');
    a[b] = el.value.slice(0, 200); z.answers[z.q] = a;
  }
  if (z === ui.quiz) saveQ(z);
});
// Enter in a box jumps to the next box instead of doing nothing.
root.addEventListener('keydown', (ev) => {
  const el = ev.target;
  if (ev.key !== 'Enter' || !el.dataset || el.dataset.box == null) return;
  ev.preventDefault();
  const all = Array.from(root.querySelectorAll('input[data-box]'));
  const next = all[all.indexOf(el) + 1];
  if (next) next.focus(); else el.blur();
});
B.onChange(render);
rememberLite();
readChallengeParam();
render();
root.dataset.started = '1';
checkReminders();
loadChallenge();
// Back online: mark quizzes answered offline, sync drills, reload fresh data.
function onMarked(r) { toast('Offline quiz marked: ' + (r.pct == null ? 'done' : r.pct + '%') + (r.badges && r.badges.length ? ' · new badge!' : '')); }
async function backOnline() {
  render();
  if (!user()) return;
  try { if (B.reconnect) await B.reconnect(); } catch (e) { /* stays on saved data */ }
  await OFF.flush(B, onMarked);
  roomsLoadedAt = 0; ui.myCh = null;
  render();
}
window.addEventListener('online', backOnline);
window.addEventListener('offline', () => { stopRoomLive(); render(); });
if (OFF.online() && (OFF.pending().length || OFF.pendingDrills())) backOnline();
