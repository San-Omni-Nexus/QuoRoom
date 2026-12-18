// QuoRoom admin side
import B from '../services/backend.js';
import { html, raw, icon, delegate, sel, when } from '../core/html.js';
import { fmtDate } from '../core/rules.js';
import { parseQuestionFile, CSV_TEMPLATE, dupKey } from '../core/questions.js';
import { showSpecs, flatSpecs } from '../core/marking.js';
import { planFiles, splitPath } from '../core/bulk.js';

const root = document.getElementById('admin');

const ui = {
  view: 'overview', col: 'coe', prog: 'Computer Engineering', yr: 2, courseId: null,
  ncName: '', ncCr: '', ncSem: '1', npName: '', sheetMsg: '', sheetPreview: null,
  ntName: '', upKind: 'Slides', upName: '', upTopics: [], upScanned: false, upErr: '', checkMsg: '',
  gTopic: null, gOff: [], gCount: '20', gStyle: 'Multiple choice, 4 options', gDiff: 'Mixed', genBusy: false, genMsg: '',
  rFilter: 'pending', editId: null, draft: null, recalcMsg: '',
  evTitle: '', evDate: '', evType: 'Semester', evAud: 'All students', calMsg: '', ttMsg: '',
  tDay: 'Mon', tTime: '', tCourse: '', tRoom: '',
  aTitle: '', aBody: '', aAud: 'All students', aPush: true, aErr: '', aMsg: '',
  iEmail: '', iRole: 'Content editor', iScope: 'Everything', iErr: '',
  upBusy: false, genProgress: '', stats: null, statsErr: '', err: '',
  lEmail: '', lPw: '', lCode: '', lSent: false, lErr: '', lBusy: false
};
const LIVE = B.mode === 'live';
const AI = B.aiEnabled;
Object.assign(ui, { imPreview: null, imErrors: [], imMsg: '', imReview: false, imBusy: false, imFile: '', imCounts: null });
Object.assign(ui, { typed: {}, typedBusy: null, bkCol: null, bkProg: null, bkRows: [], bkMsg: '', bkBusy: false, bkDone: 0, bkLog: [], bkCreate: true, bkReview: false });

const VIEWS = {
  overview: ['Overview', 'What needs your attention, and how content flows from your uploads to students.'],
  structure: ['Programmes & courses', 'Colleges, programmes, years and the courses in each year, with credit hours.'],
  content: ['Slides & materials', 'Topics for each course, and the slides, reference material and past questions behind them.'],
  bulk: ['Bulk upload', 'Drop a whole folder of slides and question files. Each file is matched to its course and topic by its name.'],
  generate: AI ? ['AI question builder', 'Turn a topic’s files into practice questions. Drafts go to the review queue first.'] : ['Questions', 'Import practice questions from a file. Quizzes pick from them at random, unseen ones first.'],
  review: ['Review queue', 'Approve, edit or reject AI drafts, and check questions students reported.'],
  calendar: ['Calendar & timetable', 'The academic calendar every student sees, and each programme’s weekly timetable.'],
  announce: ['Announcements', 'Messages to all students or a specific college, programme or year.'],
  rooms: ['Room reports', 'Chat messages students reported in Study Rooms. Remove a message, or pause someone’s chat access.'],
  students: ['Students & stats', 'Who is using QuoRoom and where they struggle.'],
  team: ['Admins & roles', 'Give course reps, TAs or helpers limited access.']
};

// Current college / programme / year / course selection
// What this admin may manage: 'Everything', a college's name or a programme's name.
const myScope = () => B.adminState().scope || 'Everything';
const scopeAll = () => myScope() === 'Everything';
/** Colleges (and their programmes) this admin can see in pickers. */
function scopedColleges() {
  const sc = myScope(), all = B.getColleges();
  if (sc === 'Everything') return all;
  const byCollege = all.filter((x) => x.name === sc);
  if (byCollege.length) return byCollege;
  return all.filter((x) => x.progs.includes(sc)).map((x) => ({ ...x, progs: [sc] }));
}

function ctx() {
  const cols = scopedColleges().length ? scopedColleges() : B.getColleges();
  const col = B.getCollege(ui.col) || cols[0];
  const prog = col.progs.includes(ui.prog) ? ui.prog : col.progs[0];
  const progLen = B.programmeLength(prog);
  const yr = Math.min(ui.yr, progLen);
  const courses = B.getCourses(prog, yr);
  const course = courses.find((c) => c.id === ui.courseId) || courses[0] || null;
  const topics = course ? B.getTopics(course.id) : [];
  return { cols, col, prog, progLen, yr, courses, course, topics };
}

const toneClass = (n, good) => (n === 0 ? 'tone-ok' : good ? 'tone-blue' : 'tone-warn');

// ---------------------------------------------------------------------------
function viewOverview(c) {
  const pending = B.reviewList('pending').length;
  const reported = B.reviewList('reported').length;
  const reading = B.getUploads().filter((u) => u.status !== 'ready').length;
  const low = c.course ? B.poolCounts(c.course.id).filter((n) => n < 30).length : 0;
  const drafts = B.getEvents().filter((e) => e.draft).length;
  const todos = [
    [pending, 'Questions waiting for review', 'Students only get approved questions.', 'Review now', 'review', 'pending', true],
    [reported, 'Questions students reported', 'Students spot mistakes in subjects you don’t teach. Check and fix or remove.', 'See reports', 'review', 'reported'],
    [reading, 'Files still being read', 'Claude reads each file, scans and photos too. Pages it found hard to read need a quick look.', 'Open files', 'content'],
    [low, 'Topics short of questions', 'Under 30 approved questions in ' + (c.course ? c.course.name : 'the selected course') + '.', AI ? 'Generate questions' : 'Import questions', 'generate'],
    [drafts, 'Calendar dates to confirm', 'Dates read from an uploaded calendar wait for you.', 'Open calendar', 'calendar']
  ];
  const flow = [
    ['Set up courses', 'Programme, year, courses and credit hours.', 'structure'],
    ['Upload files', 'Slides, reference material and past questions for students. Use Bulk upload for whole folders.', 'bulk'],
    AI ? ['AI drafts questions', 'Claude writes questions from a topic’s files.', 'generate'] : ['Import questions', 'Upload a file of questions for each course.', 'generate'],
    ['You review', 'Approve, fix or reject drafts and anything students report.', 'review'],
    ['Students practise', 'Approved questions feed topic quizzes and the CWA Predictor.', 'students']
  ];
  const next = B.getEvents().filter((e) => !e.draft && e.date >= new Date().toISOString().slice(0, 10)).slice(0, 3);
  return html`
    <div class="grid-auto">
      ${todos.map(([n, label, note, cta, view, filter, blue]) => html`<div class="card todo" style="gap:8px">
        <span class="big ${toneClass(n, blue)}">${n}</span><strong>${label}</strong><span class="sub">${note}</span>
        <button type="button" class="b3" data-click="go" data-view="${view}" data-filter="${filter || ''}">${cta}</button></div>`)}
    </div>
    <div class="card" style="gap:16px"><h2>How content reaches students</h2>
      <div class="flow">${flow.map(([t, b, v], i) => html`<button type="button" data-click="go" data-view="${v}"><span class="n">${i + 1}</span><strong>${t}</strong><span class="sub">${b}</span></button>`)}</div>
    </div>
    <div class="grid-auto" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr))">
      <div class="card" style="gap:10px"><h2>Latest announcements</h2>
        ${B.getAnnouncements().slice(0, 3).map((a) => html`<div class="list-item"><strong>${a.title}</strong><span class="sub">${a.aud} · ${new Date(a.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span></div>`)}
      </div>
      <div class="card" style="gap:10px"><h2>Coming up on the calendar</h2>
        ${next.map((e) => html`<div class="list-item h"><strong>${e.title}</strong><span class="sub" style="white-space:nowrap">${fmtDate(e.date)}</span></div>`)}
      </div>
    </div>`;
}

function pickerCard(c, withLength) {
  return html`<div class="card row-end" style="flex-direction:row;gap:14px">
    <div class="f" style="flex:1 1 240px"><label for="s-col">College</label>
      <select id="s-col" data-change="pickCol">${c.cols.map((x) => html`<option value="${x.id}"${raw(sel(c.col.id, x.id))}>${x.name}</option>`)}</select></div>
    <div class="f" style="flex:1 1 240px"><label for="s-prog">Programme</label>
      <select id="s-prog" data-change="pickProg">${c.col.progs.map((p) => html`<option value="${p}"${raw(sel(c.prog, p))}>${p}</option>`)}</select></div>
    ${when(withLength, () => html`<div class="f" style="flex:0 1 160px"><label for="s-len">Programme length</label>
      <select id="s-len" data-change="setLen">${[3, 4, 5, 6].map((n) => html`<option value="${n}"${raw(sel(c.progLen, n))}>${n} years</option>`)}</select></div>`)}
    <div class="f"><span class="lbl">Year</span><div style="display:flex;gap:6px;flex-wrap:wrap">
      ${Array.from({ length: c.progLen }, (_, i) => html`<button type="button" class="ypill" aria-pressed="${i + 1 === c.yr}" data-click="pickYr" data-yr="${i + 1}">Y${i + 1}</button>`)}</div></div>
  </div>`;
}

function viewStructure(c) {
  const total = c.courses.reduce((t, x) => t + x.cr, 0);
  const sample = B.isSampleCourses(c.prog, c.yr);
  return html`
    ${pickerCard(c, true)}
    <div class="row">
      <div class="card" style="flex:3 1 560px">
        <div class="between"><h2>${c.prog} · Year ${c.yr}</h2><span class="sub">${c.courses.length} courses · ${total} credit hours</span></div>
        <p class="sub">Students see courses in this order, highest credit hours first. Credit hours also weight each course in the CWA Predictor.${sample ? ' These are placeholder courses until a credit-hour sheet is loaded.' : ''}</p>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>#</th><th>Course</th><th>Credit hours</th><th>Semester</th><th>Topics</th><th>Files</th><th><span class="sr-only">Actions</span></th></tr></thead>
          <tbody>${c.courses.map((x, i) => html`<tr>
            <td style="color:var(--muted)">${i + 1}</td>
            <td style="font-weight:600;min-width:180px">${x.name}</td>
            <td><input type="number" min="0" max="12" aria-label="Credit hours for ${x.name}" value="${x.cr}" data-change="setCr" data-id="${x.id}" style="width:76px"></td>
            <td><select aria-label="Semester for ${x.name}" data-change="setSem" data-id="${x.id}" style="width:110px"><option value="1"${raw(sel(x.sem, 1))}>Sem 1</option><option value="2"${raw(sel(x.sem, 2))}>Sem 2</option></select></td>
            <td>${B.getTopics(x.id).length}</td><td>${B.getUploads(x.id).length}</td>
            <td style="white-space:nowrap"><button type="button" class="b3" data-click="openMaterials" data-id="${x.id}">Materials</button><button type="button" class="b3 danger" data-click="removeCourse" data-id="${x.id}">Remove</button></td></tr>`)}
          </tbody></table></div>
        <form class="row-end" data-submit="addCourse" style="padding-top:6px">
          <div class="f" style="flex:3 1 220px"><label for="nc-name">New course name</label><input id="nc-name" placeholder="e.g. Signals and Systems" value="${ui.ncName}" data-bind="ncName"></div>
          <div class="f" style="flex:0 1 110px"><label for="nc-cr">Credit hours</label><input id="nc-cr" type="number" min="1" max="12" placeholder="3" value="${ui.ncCr}" data-bind="ncCr"></div>
          <div class="f" style="flex:0 1 120px"><label for="nc-sem">Semester</label><select id="nc-sem" data-bind="ncSem"><option value="1"${raw(sel(ui.ncSem, 1))}>Sem 1</option><option value="2"${raw(sel(ui.ncSem, 2))}>Sem 2</option></select></div>
          <button type="submit" class="b1">Add course</button>
        </form>
      </div>
      <div style="flex:1 1 280px;display:flex;flex-direction:column;gap:14px">
        <div class="card" style="gap:10px"><h2>Import a credit-hour sheet</h2>
          <p class="sub">Upload the programme's course list. Excel (.xlsx) or CSV, with columns: course name, credit hours, semester. Only the first sheet is read. PDF and PowerPoint (.pptx) tables work too, as long as they're real text and not a scanned photo. You check the rows before they replace this year's courses.</p>
          <label class="b2" style="display:inline-flex;align-items:center;align-self:flex-start;cursor:pointer">Upload sheet<input type="file" accept=".csv,.xlsx,.xls,.pdf,.pptx,.ppt,text/csv" class="sr-only" data-change="importSheet"></label>
          ${when(ui.sheetMsg, () => html`<p class="msg">${ui.sheetMsg}</p>`)}
          ${when(ui.sheetPreview, () => html`<div class="tbl-wrap"><table class="tbl preview-table"><thead><tr><th>Course</th><th>Credits</th><th>Sem</th></tr></thead>
            <tbody>${ui.sheetPreview.map((r) => html`<tr><td>${r.name}</td><td>${r.cr}</td><td>${r.sem}</td></tr>`)}</tbody></table></div>
            <div class="actions"><button type="button" class="b1" data-click="saveSheet">Replace Year ${c.yr} courses</button><button type="button" class="b2" data-click="cancelSheet">Cancel</button></div>`)}
        </div>
        ${when(scopeAll(), () => html`<div class="card" style="gap:8px"><h2>Colleges and programmes</h2>
          <p class="sub">${c.cols.length} colleges, ${c.cols.reduce((t, x) => t + x.progs.length, 0)} programmes. The list students pick from at sign-up comes from here.</p>
          <form data-submit="addProg" style="display:flex;gap:8px;flex-wrap:wrap">
            <label for="np" class="sr-only">New programme name</label>
            <input id="np" placeholder="Add a programme to this college" value="${ui.npName}" data-bind="npName" style="flex:1 1 160px">
            <button type="submit" class="b2">Add</button>
          </form>
        </div>`)}
      </div>
    </div>`;
}

const STATUS = { ready: ['Text ready', 'chip-green'], reading: ['Reading text…', 'chip-amber'], ocr: ['OCR in progress', 'chip-amber'], check: ['Check pages', 'chip-orange'], failed: ['Couldn\'t read', 'chip-orange'] };
const KIND_NOTES = { 'Slides': 'Slides show in the student Resources tab and are also used to write questions.', 'Reference material': 'Reference material is not shown to students. It is used only to write questions.', 'Past questions': 'Past questions are not shown to students. They set the style and level of new questions.' };

function courseSelect(c, id) {
  return html`<select id="${id}" data-change="pickCourse">${c.courses.map((x) => html`<option value="${x.id}"${raw(sel(c.course && c.course.id, x.id))}>${x.name} · ${x.cr} credits</option>`)}</select>`;
}

function viewContent(c) {
  if (!c.course) return html`<div class="card"><p class="sub">Add a course in Programmes & courses first.</p></div>`;
  const ups = B.getUploads(c.course.id);
  return html`
    <div class="card row-end" style="flex-direction:row">
      <div class="f" style="flex:1 1 320px"><label for="c-course">Course (${c.prog} · Year ${c.yr})</label>${courseSelect(c, 'c-course')}</div>
      <button type="button" class="b3" data-click="go" data-view="structure" style="height:40px">Change programme or year</button>
    </div>
    <div class="row">
      <div class="card" style="flex:1 1 300px;gap:10px"><h2>Topics, in teaching order</h2>
        <p class="sub">This order drives quizzes: picking a topic also covers the ones before it.</p>
        ${c.topics.map((t, i) => {
          const nf = ups.filter((u) => u.topics.includes(i)).length;
          return html`<div class="topic-row"><span class="num">${i + 1}</span><span class="name">${t}<small>${nf ? nf + (nf === 1 ? ' file' : ' files') : 'No files yet'}</small></span>
            <button type="button" class="sq" data-click="moveTopic" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move ${t} up">${icon('up', 14)}</button>
            <button type="button" class="sq" data-click="moveTopic" data-i="${i}" data-d="1" ${i === c.topics.length - 1 ? 'disabled' : ''} aria-label="Move ${t} down">${icon('down', 14)}</button>
            <button type="button" class="sq del" data-click="removeTopic" data-i="${i}" aria-label="Remove ${t}">${icon('x', 14)}</button></div>`;
        })}
        <form data-submit="addTopic" style="display:flex;gap:8px"><label for="nt" class="sr-only">New topic</label>
          <input id="nt" placeholder="Add the next topic" value="${ui.ntName}" data-bind="ntName" style="flex:1"><button type="submit" class="b2">Add</button></form>
        <p class="sub">Tip: rename a topic by removing it and adding it again, or ask for a rename button later.</p>
      </div>
      <div style="flex:2 1 480px;display:flex;flex-direction:column;gap:14px;min-width:0">
        <form class="card" data-submit="upload"><h2>Upload a file</h2>
          <div class="row-end">
            <div class="f" style="flex:1 1 180px"><label for="u-kind">What is it?</label>
              <select id="u-kind" data-bind="upKind" data-change="rerender">${['Slides', 'Reference material', 'Past questions'].map((k) => html`<option${raw(sel(ui.upKind, k))}>${k}</option>`)}</select></div>
            <div class="f" style="flex:2 1 240px"><label for="u-file">File</label><input id="u-file" type="file" accept=".pdf,.ppt,.pptx,.doc,.docx,.jpg,.jpeg,.png"></div>
          </div>
          <div class="f"><label for="u-name">Name students see (optional, defaults to the file name)</label><input id="u-name" placeholder="e.g. Week 7 slides" value="${ui.upName}" data-bind="upName"></div>
          <div class="f"><span class="lbl">Tag the topics it covers</span>
            <div class="tagchips">${c.topics.map((t, i) => html`<label class="tagchip${ui.upTopics.includes(i) ? ' on' : ''}"><input type="checkbox" ${ui.upTopics.includes(i) ? 'checked' : ''} data-change="toggleUpTopic" data-i="${i}">${i + 1}. ${t}</label>`)}</div></div>
          ${LIVE ? html`<p class="sub">PDFs (typed or scanned), photos, .pptx and .docx can be read. Old .ppt and .doc files: save them as PDF first. Up to 50 MB.</p>` : html`<label class="check"><input type="checkbox" ${ui.upScanned ? 'checked' : ''} data-bind="upScanned">It's a scan or photo (run OCR to read the text)</label>`}
          <p class="sub">${KIND_NOTES[ui.upKind]}</p>
          ${when(ui.upErr, () => html`<span class="err">${ui.upErr}</span>`)}
          <button type="submit" class="b1" style="align-self:flex-start" ${ui.upBusy ? 'disabled' : ''}>${ui.upBusy ? 'Uploading…' : 'Upload'}</button>
        </form>
        <div class="card" style="gap:10px"><h2>Files for this course</h2>
          ${ups.length ? html`<div class="tbl-wrap"><table class="tbl">
            <thead><tr><th>File</th><th>Type</th><th>Topics</th><th>Who sees it</th><th>Text</th><th><span class="sr-only">Actions</span></th></tr></thead>
            <tbody>${ups.map((u) => {
              const s = STATUS[u.status] || STATUS.ready;
              const tl = u.topics.length === c.topics.length ? 'All topics' : u.topics.length ? 'Topics ' + u.topics.map((i) => i + 1).join(', ') : 'Untagged';
              return html`<tr><td style="font-weight:600;min-width:170px">${u.name}${u.hasFile ? '' : html`<span class="sub" style="font-weight:400"> (sample, no file)</span>`}</td>
                <td style="white-space:nowrap">${u.kind}</td><td style="white-space:nowrap">${tl}</td>
                <td style="white-space:nowrap;color:var(--muted)">${AI ? 'Students + AI' : 'Students'}</td>
                <td><span class="chip ${s[1]}">${s[0]}</span>${when(u.notes, () => html`<span class="sub" style="display:block;margin-top:4px;max-width:220px">${u.notes}</span>`)}</td>
                <td style="white-space:nowrap">${when(u.hasFile, () => html`<button type="button" class="b3" data-click="openFile" data-id="${u.id}">Open</button>`)}${when(u.status === 'check', () => html`<button type="button" class="b3" data-click="checkPages" data-id="${u.id}">Check pages</button>`)}<button type="button" class="b3 danger" data-click="removeFile" data-id="${u.id}">Delete</button></td></tr>`;
            })}</tbody></table></div>` : html`<p class="sub">No files yet. Upload slides, reference material or past questions above.</p>`}
          ${when(ui.checkMsg, () => html`<p class="msg">${ui.checkMsg}</p>`)}
        </div>
      </div>
    </div>`;
}

// ---------------------------------------------------------------------------
// Bulk upload: a folder, many files or a .zip, matched to courses and topics by name
// ---------------------------------------------------------------------------
function bulkCtx(c) {
  const cols = scopedColleges().length ? scopedColleges() : B.getColleges();
  const col = cols.find((x) => x.id === ui.bkCol) || cols.find((x) => x.id === c.col.id) || cols[0];
  const prog = col.progs.includes(ui.bkProg) ? ui.bkProg : col.progs.includes(c.prog) ? c.prog : col.progs[0];
  const courses = [];
  for (let y = 1; y <= B.programmeLength(prog); y++) B.getCourses(prog, y).forEach((x) => courses.push({ ...x, year: y }));
  return { cols, col, prog, courses };
}
function bulkProblems(rows) {
  const noCourse = rows.filter((r) => !r.courseId).length;
  const noTopic = rows.filter((r) => r.courseId && r.kind === 'Slides' && !r.topicNo).length;
  const out = [];
  if (noCourse) out.push(noCourse + ' file' + (noCourse === 1 ? ' needs' : 's need') + ' a course');
  if (noTopic) out.push(noTopic + ' slide file' + (noTopic === 1 ? ' needs' : 's need') + ' a topic');
  return out;
}

function viewBulk(c) {
  const b = bulkCtx(c);
  const rows = ui.bkRows;
  const problems = bulkProblems(rows);
  const nQ = rows.filter((r) => r.kind === 'Questions').length;
  return html`
    <div class="row">
      <div class="card" style="flex:2 1 460px;gap:14px"><h2>1. Pick the programme, then drop its files</h2>
        <div class="row-end">
          <div class="f" style="flex:1 1 220px"><label for="bk-col">College</label>
            <select id="bk-col" data-change="bkPickCol">${b.cols.map((x) => html`<option value="${x.id}"${raw(sel(b.col.id, x.id))}>${x.name}</option>`)}</select></div>
          <div class="f" style="flex:1 1 220px"><label for="bk-prog">Programme</label>
            <select id="bk-prog" data-change="bkPickProg">${b.col.progs.map((p) => html`<option value="${p}"${raw(sel(b.prog, p))}>${p}</option>`)}</select></div>
        </div>
        <p class="sub">${b.courses.length} courses in ${b.prog} (all years). Files are matched against these, so add the courses first (Programmes &amp; courses, or a credit-hour sheet).</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <label class="b1" style="display:inline-flex;align-items:center;cursor:pointer">Choose a folder<input type="file" class="sr-only" webkitdirectory multiple data-change="bkFiles"></label>
          <label class="b2" style="display:inline-flex;align-items:center;cursor:pointer">Choose files<input type="file" class="sr-only" multiple accept=".pdf,.ppt,.pptx,.doc,.docx,.jpg,.jpeg,.png,.html,.htm,.csv,.json" data-change="bkFiles"></label>
          <label class="b2" style="display:inline-flex;align-items:center;cursor:pointer">Choose a .zip<input type="file" class="sr-only" accept=".zip,application/zip" data-change="bkFiles"></label>
        </div>
        ${when(ui.bkMsg, () => html`<p class="msg">${ui.bkMsg}</p>`)}
      </div>
      <div class="card" style="flex:1 1 300px;gap:8px"><h2>How files are matched</h2>
        <p class="sub"><strong>Course:</strong> the course code or name anywhere in the folder or file name, e.g. <code>EE 151 Circuit Theory/…</code> or <code>EE151_…</code>.</p>
        <p class="sub"><strong>Topic:</strong> a number after Week, Lecture, Lec, Topic, Chapter, Unit or L, e.g. <code>Week 3 - Nodal analysis.pdf</code>. The rest of the name becomes the topic name if the topic is new.</p>
        <p class="sub"><strong>Kind:</strong> names with "past" or "exam" are past questions; "ref", "textbook", "notes" or "handout" are reference material; anything else is slides. Past questions and reference material without a topic number cover the whole course.</p>
        <p class="sub"><strong>Question files</strong> (.html, .csv, .json) are imported into their course, each section as a topic, like Import questions.</p>
        <p class="sub">You can fix anything in the table before uploading.</p>
      </div>
    </div>
    ${when(rows.length, () => html`<div class="card" style="gap:12px">
      <div class="between"><h2>2. Check the matches (${rows.length} file${rows.length === 1 ? '' : 's'})</h2><button type="button" class="b3" data-click="bkClear" ${ui.bkBusy ? 'disabled' : ''}>Clear list</button></div>
      <div class="tbl-wrap"><table class="tbl bulk-tbl">
        <thead><tr><th>File</th><th>Kind</th><th>Course</th><th>Topic</th><th><span class="sr-only">Remove</span></th></tr></thead>
        <tbody>${rows.map((r, i) => {
          const topics = r.courseId ? B.getTopics(r.courseId) : [];
          const extra = typeof r.topicNo === 'number' && r.topicNo > topics.length;
          return html`<tr class="${r.done ? 'done' : r.error ? 'failed' : ''}">
            <td style="min-width:200px"><span style="font-weight:600">${splitPath(r.path).file}</span>${when(splitPath(r.path).folders.length, () => html`<span class="sub" style="display:block">${splitPath(r.path).folders.join(' / ')}</span>`)}
              ${when(r.done, () => html`<span class="chip chip-green">${r.done}</span>`)}${when(r.error, () => html`<span class="err" style="display:block">${r.error}</span>`)}</td>
            <td>${r.kind === 'Questions' ? html`<span class="chip chip-dark">Question file</span>` : html`<select aria-label="Kind" data-change="bkSet" data-i="${i}" data-f="kind">${['Slides', 'Reference material', 'Past questions'].map((k) => html`<option${raw(sel(r.kind, k))}>${k}</option>`)}</select>`}</td>
            <td><select aria-label="Course" data-change="bkSet" data-i="${i}" data-f="courseId" class="${r.courseId ? '' : 'needs'}"><option value="">Pick a course</option>${b.courses.map((x) => html`<option value="${x.id}"${raw(sel(r.courseId, x.id))}>Y${x.year} · ${x.name}</option>`)}</select></td>
            <td>${r.kind === 'Questions' ? html`<span class="sub">From the file's sections</span>` : !r.courseId ? html`<span class="sub">Pick a course first</span>`
              : html`<select aria-label="Topic" data-change="bkSet" data-i="${i}" data-f="topicNo" class="${r.topicNo || r.kind !== 'Slides' ? '' : 'needs'}">
                  <option value="">${r.kind === 'Slides' ? 'Pick a topic' : 'Whole course'}</option>
                  ${topics.map((t, k) => html`<option value="${k + 1}"${raw(sel(r.topicNo, k + 1))}>${k + 1}. ${t}</option>`)}
                  ${when(extra, () => html`<option value="${r.topicNo}" selected>${r.topicNo}. ${r.topicName || 'Topic ' + r.topicNo} (new)</option>`)}
                  <option value="all"${raw(sel(r.topicNo, 'all'))}>All topics</option></select>`}</td>
            <td><button type="button" class="sq del" data-click="bkRemove" data-i="${i}" aria-label="Remove ${splitPath(r.path).file} from the list" ${ui.bkBusy ? 'disabled' : ''}>${icon('x', 14)}</button></td></tr>`;
        })}</tbody></table></div>
      <label class="check"><input type="checkbox" ${ui.bkCreate ? 'checked' : ''} data-bind="bkCreate">Create topics that don't exist yet (named from the file names)</label>
      ${when(nQ, () => html`<label class="check"><input type="checkbox" ${ui.bkReview ? 'checked' : ''} data-bind="bkReview">Send imported questions to the review queue first (otherwise students get them straight away)</label>`)}
      ${when(problems.length, () => html`<p class="msg amber">Before uploading: ${problems.join(', ')}. Pick them in the table, or remove those rows.</p>`)}
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
        <button type="button" class="b1" data-click="bkRun" ${ui.bkBusy || problems.length || !rows.some((r) => !r.done) ? 'disabled' : ''}>${ui.bkBusy ? 'Uploading ' + ui.bkDone + ' of ' + rows.filter((r) => !r.done || r.justDone).length + '…' : 'Upload ' + rows.filter((r) => !r.done).length + ' files'}</button>
        <span class="sub">Files already uploaded to the same course (same name) are skipped.</span>
      </div>
    </div>`)}`;
}

function genTopic(c) {
  const pool = B.poolCounts(c.course.id);
  const auto = Math.max(0, pool.indexOf(Math.min(...pool)));
  return Math.min(ui.gTopic != null ? ui.gTopic : auto, c.topics.length - 1);
}

function countsText(k) {
  if (!k || (!k.fill && !k.case)) return '';
  const bits = [];
  if (k.mcq) bits.push(k.mcq + ' multiple choice');
  if (k.fill) bits.push(k.fill + ' fill-in');
  if (k.case) bits.push(k.case + ' case stud' + (k.case === 1 ? 'y' : 'ies') + ' (' + k.parts + ' parts)');
  return ' (' + bits.join(', ') + ')';
}

function importCard(c) {
  const p = ui.imPreview;
  return html`<div class="card" style="flex:2 1 460px;gap:14px"><h2>Import questions</h2>
    <div class="f"><label for="im-course">Course (${c.prog} · Year ${c.yr})</label>${courseSelect(c, 'im-course')}</div>
    <p class="sub">This course has ${c.topics.length} topic${c.topics.length === 1 ? '' : 's'}${c.topics.length ? ': ' + c.topics.map((t, i) => (i + 1) + '. ' + t).join(' · ') : '. Add topics in Slides & materials first'}.</p>
    <div class="f"><label for="im-file">Question file (your HTML quiz, .csv or .json)</label><input id="im-file" type="file" accept=".html,.htm,.csv,.json,text/html,text/csv,application/json" data-change="importFile"></div>
    <p class="sub"><strong>HTML quizzes</strong> (like CSM 151 Quiz.html): each section becomes a topic, in order. Missing topics are created from the section names, and questions already in this course are skipped. Multiple choice, <strong>fill-in</strong> (type "fill") and <strong>case studies</strong> (a CASE scenario shared by several rows) can sit in the same file. Or use a CSV with columns: <strong>topic, type, question, A, B, C, D, answer, explanation, source, case, scenario</strong>. <button type="button" class="b3" data-click="downloadTemplate">Download a CSV template</button></p>
    <p class="sub"><strong>Writing questions with an AI chat?</strong> Attach the slides, paste the prompt, and import the file it gives you. <a href="../docs/ai-prompt-fill-in.txt" target="_blank" rel="noopener">Prompt for fill-in and case studies</a> · <a href="../docs/question-format.txt" target="_blank" rel="noopener">How answers are marked</a>. To import many courses at once, use <button type="button" class="b3" data-click="go" data-view="bulk">Bulk upload</button>.</p>
    ${when(ui.imErrors.length, () => html`<div class="msg amber"><strong>${ui.imErrors.length} row${ui.imErrors.length === 1 ? '' : 's'} skipped:</strong><br>${ui.imErrors.slice(0, 8).map((e) => html`${e}<br>`)}${ui.imErrors.length > 8 ? '…and ' + (ui.imErrors.length - 8) + ' more' : ''}</div>`)}
    ${when(p, () => html`<div class="msg"><strong>${p.length} questions ready from ${ui.imFile}</strong>${countsText(ui.imCounts)}: ${Object.entries(p.reduce((a, r) => { a[r.topic] = (a[r.topic] || 0) + 1; return a; }, {})).map(([t, n]) => 'Topic ' + t + ': ' + n).join(' · ')}</div>
      <label class="check"><input type="checkbox" ${ui.imReview ? 'checked' : ''} data-bind="imReview">Send them to the review queue first (otherwise students get them straight away)</label>
      <div style="display:flex;gap:8px"><button type="button" class="b1" data-click="saveImport" ${ui.imBusy ? 'disabled' : ''}>${ui.imBusy ? 'Saving…' : 'Add ' + p.length + ' questions'}</button><button type="button" class="b3" data-click="cancelImport">Cancel</button></div>`)}
    ${when(ui.imMsg, () => html`<p class="msg">${ui.imMsg}</p>`)}
  </div>`;
}

function viewGenerate(c) {
  if (!c.course) return html`<div class="card"><p class="sub">Add a course in Programmes & courses first.</p></div>`;
  if (!AI) {
    const s = B.getSettings(), pool = B.poolCounts(c.course.id);
    return html`<div class="row">${importCard(c)}
      <div class="card" style="flex:1 1 300px"><h2>How quizzes use them</h2>
        <p class="sub"><strong>Random sets.</strong> Each quiz picks at random from the approved questions for its topics, ones the student hasn't seen first.</p>
        <p class="sub"><strong>When a student has seen them all</strong>, questions repeat. Add more to keep sets fresh: about ${s.poolTarget} per topic is a good target.</p>
        <p class="sub"><strong>Reports.</strong> Students can still report a wrong question; it lands in the Review queue.</p>
        <label class="check"><input type="checkbox" ${s.autoHide ? 'checked' : ''} data-change="setAutoHide">Hide a question from quizzes after ${s.hideAfterReports} reports until I check it</label>
      </div></div>
      <div class="card"><div class="between"><h2>Question pool: ${c.course.name}</h2><span class="sub">Target: ${s.poolTarget} per topic</span></div>
        ${c.topics.map((t, i) => { const a = pool[i] || 0, ok = a >= s.poolTarget, mid = a >= 20; return html`<div class="pool-row"><span>${i + 1}. ${t}</span><div class="pool-bar"><div style="width:${Math.min(100, Math.round(a / s.poolTarget * 100))}%;background:${ok ? '#15803D' : mid ? '#2563EB' : '#EA580C'}"></div></div><span><strong>${a}</strong> approved</span></div>`; })}
      </div>`;
  }
  const s = B.getSettings();
  const gt = genTopic(c);
  const src = B.getUploads(c.course.id).filter((u) => u.topics.includes(gt));
  const use = src.filter((u) => !ui.gOff.includes(u.id));
  const pool = B.poolCounts(c.course.id);
  const pend = B.questionsFor(c.course.id).filter((q) => q.state === 'pending');
  return html`
    <div class="row">
      <div class="card" style="flex:2 1 460px;gap:14px"><h2>Draft new questions</h2>
        <div class="row-end">
          <div class="f" style="flex:1 1 240px"><label for="g-course">Course</label>${courseSelect(c, 'g-course')}</div>
          <div class="f" style="flex:1 1 240px"><label for="g-topic">Topic</label>
            <select id="g-topic" data-change="pickGTopic">${c.topics.map((t, i) => html`<option value="${i}"${raw(sel(gt, i))}>${i + 1}. ${t}</option>`)}</select></div>
        </div>
        <div class="f"><span class="lbl">Read from these files (tagged to this topic)</span>
          ${src.map((u) => html`<label class="check" style="padding:6px 0"><input type="checkbox" ${ui.gOff.includes(u.id) ? '' : 'checked'} data-change="toggleSrc" data-id="${u.id}">${u.name}<span class="chip chip-grey">${u.kind}</span></label>`)}
          ${when(!src.length, () => html`<p class="sub" style="color:var(--orange-ink)">No files are tagged to this topic yet. Upload or tag some in Slides &amp; materials first.</p>`)}
        </div>
        <div class="row-end">
          <div class="f" style="flex:1 1 140px"><label for="g-n">How many</label><select id="g-n" data-bind="gCount" data-change="rerender">${['10', '20', '40'].map((n) => html`<option value="${n}"${raw(sel(ui.gCount, n))}>${n} questions</option>`)}</select></div>
          <div class="f" style="flex:2 1 220px"><label for="g-style">Question style</label><select id="g-style" data-bind="gStyle">${['Multiple choice, 4 options', 'Multiple choice and true/false', 'Past-question style only'].map((o) => html`<option${raw(sel(ui.gStyle, o))}>${o}</option>`)}</select></div>
          <div class="f" style="flex:1 1 160px"><label for="g-diff">Difficulty</label><select id="g-diff" data-bind="gDiff">${['Mixed', 'Mostly easy', 'Mostly hard'].map((o) => html`<option${raw(sel(ui.gDiff, o))}>${o}</option>`)}</select></div>
        </div>
        <p class="sub">Claude writes each question only from the ticked files, marks the correct answer, adds a one-line explanation, and notes the page or slide it came from. Past questions guide the style and level.</p>
        ${when(!LIVE, () => html`<p class="msg amber">Demo mode: drafts are placeholders that show the review flow. Connect Supabase to have Claude write real ones.</p>`)}
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <button type="button" class="b1" data-click="generate" ${ui.genBusy || !use.length ? 'disabled' : ''}>${ui.genBusy ? 'Claude is writing… ' + ui.genProgress : 'Generate ' + ui.gCount + ' questions'}</button>
          ${when(ui.genMsg, () => html`<span style="font-size:13px;color:${ui.genErr ? 'var(--red-ink)' : 'var(--green-ink)'};font-weight:600">${ui.genMsg}</span>${when(!ui.genErr, () => html`<button type="button" class="b3" data-click="go" data-view="review" data-filter="pending">Open review queue</button>`)}`)}
        </div>
      </div>
      <div class="card" style="flex:1 1 300px"><h2>How retakes get new questions</h2>
        <p class="sub"><strong>1. Approved pool first.</strong> Each quiz uses approved questions the student hasn't seen yet.</p>
        <p class="sub"><strong>2. Live questions when they run out.</strong> Claude writes new ones on the spot from the same files. They are marked as not reviewed.</p>
        <p class="sub"><strong>3. Students report bad ones.</strong> Every quiz question has a Report button. Reports land in your review queue.</p>
        <label class="check"><input type="checkbox" ${s.autoTopUp ? 'checked' : ''} data-change="setAutoTop">Draft more for review when a topic drops under ${s.poolTarget} approved</label>
        <label class="check"><input type="checkbox" ${s.autoHide ? 'checked' : ''} data-change="setAutoHide">Hide a question from quizzes after ${s.hideAfterReports} reports until I check it</label>
      </div>
    </div>
    <div class="card"><div class="between"><h2>Question pool: ${c.course.name}</h2><span class="sub">Target: ${s.poolTarget} approved questions per topic</span></div>
      ${c.topics.map((t, i) => {
        const a = pool[i] || 0, p = pend.filter((q) => q.topic === i).length, ok = a >= s.poolTarget, mid = a >= s.poolTarget / 2;
        const color = ok ? '#15803D' : mid ? '#2563EB' : '#EA580C';
        return html`<div class="pool-row"><span>${i + 1}. ${t}</span><div class="pool-bar"><div style="width:${Math.min(100, Math.round(a / s.poolTarget * 100))}%;background:${color}"></div></div>
          <span><strong>${a}</strong> approved · ${p} waiting · <span class="${ok ? 'tone-ok' : mid ? 'tone-blue' : 'tone-warn'}" style="font-weight:600">${ok ? 'Ready' : mid ? 'Low' : 'Needs questions'}</span></span></div>`;
      })}
    </div>`;
}

function viewReview() {
  const tabs = [['pending', 'Waiting'], ['reported', 'Reported by students'], ['approved', 'Approved'], ['removed', 'Removed']];
  const items = B.reviewList(ui.rFilter);
  const pendingCount = B.reviewList('pending').length;
  return html`
    <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between">
      <div class="tabs" role="tablist" aria-label="Question status">${tabs.map(([id, label]) => html`<button type="button" role="tab" aria-selected="${ui.rFilter === id}" data-click="pickRTab" data-id="${id}">${label} (${B.reviewList(id).length})</button>`)}</div>
      ${when(ui.rFilter === 'pending' && pendingCount > 1, () => html`<button type="button" class="b2" data-click="approveAll">Approve all ${pendingCount} waiting</button>`)}
    </div>
    ${when(ui.recalcMsg, () => html`<p class="msg green">${ui.recalcMsg}</p>`)}
    ${when(ui.rFilter === 'reported', () => html`<p class="sub">If a reported question is wrong, removing it or correcting its answer drops it from every score it counted in, and the CWA Predictor recalculates for those students.</p>`)}
    ${items.slice(0, 40).map(reviewCard)}
    ${when(!items.length, () => html`<div class="card"><p class="sub">Nothing here right now.</p></div>`)}
    ${when(items.length > 40, () => html`<p class="sub">Showing the newest 40 of ${items.length}.</p>`)}`;
}

// ---------- Fill-in and case study questions in the review queue ----------
/** Flat box number -> where its answer key lives: [groupIndex] or [groupIndex, indexInGroup]. */
function boxPath(specs, box) {
  let k = 0;
  for (let g = 0; g < specs.length; g++) {
    if (Array.isArray(specs[g])) { if (box < k + specs[g].length) return [g, box - k]; k += specs[g].length; }
    else { if (box === k) return [g]; k++; }
  }
  return null;
}
const getAt = (o, path) => path.reduce((x, k) => (x == null ? x : x[k]), o);
function setAt(o, path, v) { let x = o; for (let i = 0; i < path.length - 1; i++) x = x[path[i]]; x[path[path.length - 1]] = v; }
const clone = (x) => JSON.parse(JSON.stringify(x));

/** Inputs for one blank list while editing. base: draft path to the list. */
function specInputs(specs, base) {
  const out = []; let n = 0;
  specs.forEach((sp, g) => {
    if (Array.isArray(sp)) sp.forEach((x, k) => { n++; out.push(html`<div class="f" style="gap:4px"><label>Blank ${n} answers <span class="sub">(any order with the others in this group)</span></label><input value="${x}" data-path="${JSON.stringify(base.concat([g, k]))}"></div>`); });
    else { n++; out.push(html`<div class="f" style="gap:4px"><label>Blank ${n} answers</label><input value="${sp}" data-path="${JSON.stringify(base.concat([g]))}"></div>`); }
  });
  return out;
}
function specLines(specs) {
  const shown = showSpecs(specs);
  return shown.map((t, i) => html`<div class="optrow right"><strong>${shown.length > 1 ? 'Blank ' + (i + 1) : 'Answer'}</strong><span>${t}</span></div>`);
}
function typedPanel(q) {
  const list = ui.typed[q.id];
  if (!list) return html`<button type="button" class="b3" style="align-self:flex-start;padding:0" data-click="loadTyped" data-id="${q.id}">${ui.typedBusy === q.id ? 'Loading…' : 'Show wrong answers students typed'}</button>`;
  if (!list.length) return html`<p class="sub">No wrong typed answers yet.</p>`;
  return html`<div class="typed"><strong>Marked wrong, most common first.</strong> Accept one if it's really right: it's added to the answers and everyone who typed it gets the mark back.
    ${list.slice(0, 12).map((t, i) => html`<div class="typed-row"><span>“${t.text}”</span><span class="sub">${t.part != null ? 'Part ' + (t.part + 1) + ', ' : ''}${'blank ' + (t.box + 1)} · ${t.n} student${t.n === 1 ? '' : 's'}</span>
      <button type="button" class="b3" data-click="acceptTyped" data-id="${q.id}" data-i="${i}">Accept</button></div>`)}</div>`;
}
function reviewTypedCard(q, head) {
  const editing = ui.editId === q.id;
  const d = ui.draft || {};
  const reported = q.reportOpen;
  const served = q.state === 'approved' || q.state === 'live';
  if (editing) {
    return html`<div class="card">${head}
      <form data-submit="saveTyped" data-id="${q.id}" style="display:flex;flex-direction:column;gap:10px">
        <div class="f"><label>${q.kind === 'case' ? 'Case scenario' : 'Question (___ marks each blank)'}</label><textarea rows="${q.kind === 'case' ? 4 : 2}" data-path='["q"]'>${d.q}</textarea></div>
        ${q.kind === 'fill' ? html`${specInputs(d.blanks, ['blanks'])}<div class="f"><label>Explanation</label><input value="${d.why}" data-path='["why"]'></div>`
          : d.parts.map((p, i) => html`<div class="part-edit"><strong>Part ${i + 1}</strong>
            <div class="f" style="gap:4px"><label>Question</label><input value="${p.q}" data-path="${JSON.stringify(['parts', i, 'q'])}"></div>
            ${p.kind === 'fill' ? specInputs(p.blanks, ['parts', i, 'blanks'])
              : html`<div class="opts">${p.opts.map((o, k) => html`<div class="f" style="gap:4px"><label>Option ${'ABCDEF'[k]}</label><input value="${o}" data-path="${JSON.stringify(['parts', i, 'opts', k])}"></div>`)}</div>
                <div class="f" style="flex:0 1 160px;gap:4px"><label>Correct answer</label><select data-path="${JSON.stringify(['parts', i, 'ans'])}" data-num="1">${p.opts.map((_, k) => html`<option value="${k}"${raw(sel(p.ans, k))}>${'ABCDEF'[k]}</option>`)}</select></div>`}
            <div class="f" style="gap:4px"><label>Explanation</label><input value="${p.why || ''}" data-path="${JSON.stringify(['parts', i, 'why'])}"></div></div>`)}
        <p class="sub">Answers: separate the ones that are all right with | · start a number with = (=3, =0.25±0.01, =50±5%) · put ~ in front to allow a small typo. ${served ? 'Saving re-marks every student who already answered it.' : ''}</p>
        <div class="actions"><button type="submit" class="b1 green">Save and approve</button><button type="button" class="b2" data-click="cancelEdit">Cancel</button></div>
      </form></div>`;
  }
  return html`<div class="card">${head}
    ${q.kind === 'fill' ? html`<p class="qtext">${q.q}</p><div class="opts">${specLines(q.blanks)}</div>${when(q.why, () => html`<p class="sub"><strong style="color:var(--ink-2)">Why:</strong> ${q.why}</p>`)}`
      : html`<p class="case-text">${q.q}</p>${(q.parts || []).map((p, i) => html`<div class="part-view"><strong>${i + 1}. ${p.q}</strong>
          ${p.kind === 'fill' ? html`<div class="opts">${specLines(p.blanks)}</div>`
            : html`<div class="opts">${p.opts.map((o, k) => html`<div class="optrow${k === p.ans ? ' right' : ''}"><strong>${'ABCDEF'[k]}</strong><span>${o}</span></div>`)}</div>`}
          ${when(p.why, () => html`<span class="sub">${p.why}</span>`)}</div>`)}`}
    ${when(served, () => typedPanel(q))}
    ${q.state === 'pending' || reported ? html`<div class="actions">
        <button type="button" class="b1 green" data-click="${reported ? 'keepQ' : 'approveQ'}" data-id="${q.id}">${reported ? 'Keep, it’s correct' : 'Approve'}</button>
        <button type="button" class="b2" data-click="editQ" data-id="${q.id}">${reported ? 'Fix it' : 'Edit'}</button>
        <button type="button" class="b2 danger" data-click="removeQ" data-id="${q.id}">${reported ? 'Remove from quizzes' : 'Reject'}</button></div>`
      : html`<div class="actions"><button type="button" class="b3" style="padding:0" data-click="editQ" data-id="${q.id}">Edit answers</button><button type="button" class="b3" style="padding:0" data-click="undoQ" data-id="${q.id}">Move back to waiting</button></div>`}
  </div>`;
}

function reviewCard(q) {
  const course = B.findCourse(q.courseId) || { name: 'Course' };
  const topics = B.getTopics(q.courseId);
  const reported = q.reportOpen;
  const reasons = Object.entries(q.reasons || {}).map(([r, n]) => r + ' (' + n + ')').join(', ');
  const editing = ui.editId === q.id;
  const d = ui.draft || {};
  const head = html`<div class="qhead"><span class="chip" style="background:var(--blue-tint);color:#1E3A8A">${course.name}</span>
      <span class="chip chip-grey">Topic ${q.topic + 1}: ${topics[q.topic] || 'Topic'}</span>
      ${when(q.kind === 'fill', () => html`<span class="chip chip-dark">Fill-in</span>`)}${when(q.kind === 'case', () => html`<span class="chip chip-dark">Case study · ${(q.parts || []).length} parts</span>`)}
      ${when(q.live, () => html`<span class="chip chip-amber">Live question, not reviewed</span>`)}
      <span class="sub">Source: ${q.src}</span></div>
    ${when(reported, () => html`<p class="reportline">${q.openReports} ${q.openReports === 1 ? 'report' : 'reports'}: ${reasons}</p>`)}`;
  if (q.kind === 'fill' || q.kind === 'case') return reviewTypedCard(q, head);
  return html`<div class="card">
    ${head}
    ${editing ? html`
      <form data-submit="saveEdit" data-id="${q.id}" style="display:flex;flex-direction:column;gap:10px">
        <div class="f"><label for="e-q">Question</label><textarea id="e-q" rows="2" data-draft="q">${d.q}</textarea></div>
        <div class="opts">${d.opts.map((o, i) => html`<div class="f" style="gap:4px"><label for="e-o${i}">Option ${'ABCD'[i]}</label><input id="e-o${i}" value="${o}" data-draft="opt" data-i="${i}"></div>`)}</div>
        <div class="row-end">
          <div class="f" style="flex:0 1 160px;gap:4px"><label for="e-ans">Correct answer</label><select id="e-ans" data-draft="ans">${[0, 1, 2, 3].map((i) => html`<option value="${i}"${raw(sel(d.ans, i))}>${'ABCD'[i]}</option>`)}</select></div>
          <div class="f" style="flex:1 1 280px;gap:4px"><label for="e-why">Explanation</label><input id="e-why" value="${d.why}" data-draft="why"></div>
        </div>
        <div class="actions"><button type="submit" class="b1 green">Save and approve</button><button type="button" class="b2" data-click="cancelEdit">Cancel</button></div>
      </form>`
    : html`
      <p class="qtext">${q.q}</p>
      <div class="opts">${q.opts.map((o, i) => html`<div class="optrow${i === q.ans ? ' right' : ''}"><strong>${'ABCD'[i]}</strong><span>${o}</span>${when(i === q.ans, () => html`<span class="chip" style="background:var(--green-ink);color:#fff;flex:none">Answer</span>`)}</div>`)}</div>
      <p class="sub"><strong style="color:var(--ink-2)">Why:</strong> ${q.why}</p>
      ${q.state === 'pending' || reported ? html`<div class="actions">
          <button type="button" class="b1 green" data-click="${reported ? 'keepQ' : 'approveQ'}" data-id="${q.id}">${reported ? 'Keep, it’s correct' : 'Approve'}</button>
          <button type="button" class="b2" data-click="editQ" data-id="${q.id}">${reported ? 'Fix it' : 'Edit'}</button>
          <button type="button" class="b2 danger" data-click="removeQ" data-id="${q.id}">${reported ? 'Remove from quizzes' : 'Reject'}</button></div>`
        : html`<button type="button" class="b3" style="align-self:flex-start;padding:0" data-click="undoQ" data-id="${q.id}">Move back to waiting</button>`}`}
  </div>`;
}

const TYPE_CHIP = { Semester: 'background:var(--blue-tint);color:#1E3A8A', Exams: 'background:var(--orange-soft);color:var(--orange-ink)', Holiday: 'background:var(--green-soft);color:var(--green-ink)', Deadline: 'background:var(--surface);color:var(--ink-2)' };

function audOpts(c) { return ['All students', c.col.name, c.prog + ' (all years)', c.prog + ' · Year ' + c.yr]; }

function timetableSlots(c) {
  return B.getTimetable(c.prog, c.yr) || c.courses.flatMap((x, i) => {
    const base = [{ day: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'][i % 5], time: ['08:00', '10:30', '13:00'][i % 3], course: x.name, room: '[Venue]' }];
    if (x.cr >= 3) base.push({ day: ['Thu', 'Fri', 'Mon', 'Tue', 'Wed'][i % 5], time: ['15:00', '08:00', '10:30'][i % 3], course: x.name, room: '[Venue]' });
    return base;
  });
}

function viewCalendar(c) {
  const events = B.getEvents();
  const slots = timetableSlots(c);
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => ({ d, list: slots.map((s, i) => ({ ...s, i })).filter((s) => s.day === d).sort((a, b) => (a.time < b.time ? -1 : 1)) })).filter((x) => x.d !== 'Sat' || x.list.length);
  return html`
    <div class="row">
      <div class="card" style="flex:3 1 520px">
        <div class="between" style="align-items:center"><h2>Academic calendar</h2>
          ${when(AI, () => html`<label class="b2" style="display:inline-flex;align-items:center;cursor:pointer">Upload calendar PDF<input type="file" accept=".pdf,image/*" class="sr-only" data-change="uploadCal"></label>`)}</div>
        <p class="sub">Students see confirmed dates on their Calendar, with the current week highlighted. Dates read from a PDF wait for you to confirm. ${LIVE ? '' : 'Sample dates are shown until the real calendar is added.'}</p>
        ${when(ui.calMsg, () => html`<p class="msg">${ui.calMsg}</p>`)}
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>Date</th><th>Event</th><th>Type</th><th>For</th><th><span class="sr-only">Actions</span></th></tr></thead>
          <tbody>${events.map((e) => html`<tr><td style="white-space:nowrap">${fmtDate(e.date)}</td>
            <td style="font-weight:600">${e.title}${when(e.draft, () => html` <span class="chip chip-amber">From PDF, check</span>`)}</td>
            <td><span class="chip" style="${TYPE_CHIP[e.type] || ''}">${e.type}</span></td>
            <td style="color:var(--muted);white-space:nowrap">${e.aud}</td>
            <td style="white-space:nowrap">${when(e.draft, () => html`<button type="button" class="b3" data-click="confirmEvent" data-id="${e.id}">Confirm</button>`)}<button type="button" class="b3 danger" data-click="removeEvent" data-id="${e.id}">Delete</button></td></tr>`)}</tbody>
        </table></div>
        <form class="row-end" data-submit="addEvent">
          <div class="f" style="flex:2 1 200px"><label for="ev-t">Event</label><input id="ev-t" placeholder="e.g. Mid-semester exams" value="${ui.evTitle}" data-bind="evTitle"></div>
          <div class="f" style="flex:1 1 150px"><label for="ev-d">Date</label><input id="ev-d" type="date" value="${ui.evDate}" data-bind="evDate"></div>
          <div class="f" style="flex:1 1 130px"><label for="ev-ty">Type</label><select id="ev-ty" data-bind="evType">${['Semester', 'Exams', 'Holiday', 'Deadline'].map((o) => html`<option${raw(sel(ui.evType, o))}>${o}</option>`)}</select></div>
          <div class="f" style="flex:1 1 170px"><label for="ev-a">For</label><select id="ev-a" data-bind="evAud">${audOpts(c).map((o) => html`<option${raw(sel(ui.evAud, o))}>${o}</option>`)}</select></div>
          <button type="submit" class="b1">Add date</button>
        </form>
        <p class="sub">Semester weeks count from the event whose title says lectures begin (e.g. “Second semester lectures begin”).</p>
      </div>
      <div class="card" style="flex:2 1 420px">
        <div class="between" style="align-items:center"><h2>Timetable</h2><button type="button" class="b2" data-click="uploadTT">Upload timetable</button></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <label for="tt-p" class="sr-only">Programme</label>
          <select id="tt-p" data-change="pickProg" style="flex:2 1 180px">${c.col.progs.map((p) => html`<option value="${p}"${raw(sel(c.prog, p))}>${p}</option>`)}</select>
          <label for="tt-y" class="sr-only">Year</label>
          <select id="tt-y" data-change="pickYrSel" style="flex:1 1 100px">${Array.from({ length: c.progLen }, (_, i) => html`<option value="${i + 1}"${raw(sel(c.yr, i + 1))}>Year ${i + 1}</option>`)}</select>
        </div>
        ${when(ui.ttMsg, () => html`<p class="msg">${ui.ttMsg}</p>`)}
        <div>${days.map((d) => html`<div class="day"><strong>${d.d}</strong><div class="slots">
          ${d.list.map((s) => html`<span class="slot"><span><strong>${s.time}</strong> ${s.course}<small>${s.room}</small></span><button type="button" data-click="removeSlot" data-i="${s.i}" aria-label="Remove ${s.course} at ${s.time}">${icon('x', 12)}</button></span>`)}
          ${when(!d.list.length, () => html`<span class="sub" style="padding-top:6px">No classes</span>`)}</div></div>`)}</div>
        <form class="row-end" data-submit="addClass" style="gap:8px">
          <div class="f" style="flex:0 1 90px;gap:4px"><label for="tc-d">Day</label><select id="tc-d" data-bind="tDay">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((o) => html`<option${raw(sel(ui.tDay, o))}>${o}</option>`)}</select></div>
          <div class="f" style="flex:0 1 110px;gap:4px"><label for="tc-t">Start</label><input id="tc-t" type="time" value="${ui.tTime}" data-bind="tTime"></div>
          <div class="f" style="flex:2 1 160px;gap:4px"><label for="tc-c">Course</label><select id="tc-c" data-bind="tCourse">${c.courses.map((x) => html`<option value="${x.name}"${raw(sel(ui.tCourse, x.name))}>${x.name}</option>`)}</select></div>
          <div class="f" style="flex:1 1 120px;gap:4px"><label for="tc-r">Venue</label><input id="tc-r" placeholder="e.g. Room 3" value="${ui.tRoom}" data-bind="tRoom"></div>
          <button type="submit" class="b1">Add class</button>
        </form>
      </div>
    </div>`;
}

function viewAnnounce(c) {
  return html`
    <div class="row">
      <form class="card" data-submit="sendAnn" style="flex:1 1 380px"><h2>New announcement</h2>
        <div class="f"><label for="a-t">Title</label><input id="a-t" placeholder="e.g. New past questions added" value="${ui.aTitle}" data-bind="aTitle"></div>
        <div class="f"><label for="a-b">Message</label><textarea id="a-b" rows="4" placeholder="What students need to know" data-bind="aBody">${ui.aBody}</textarea></div>
        <div class="f"><label for="a-a">Send to</label><select id="a-a" data-bind="aAud">${audOpts(c).map((o) => html`<option${raw(sel(ui.aAud, o))}>${o}</option>`)}</select>
          <span class="sub">College, programme and year options follow what's picked in Programmes &amp; courses.</span></div>
        <label class="check"><input type="checkbox" ${ui.aPush ? 'checked' : ''} data-bind="aPush">Also send a phone notification</label>
        ${when(ui.aErr, () => html`<span class="err">${ui.aErr}</span>`)}
        ${when(ui.aMsg, () => html`<p class="msg green">${ui.aMsg}</p>`)}
        <button type="submit" class="b1" style="align-self:flex-start">Send announcement</button>
      </form>
      <div class="card" style="flex:1 1 380px;gap:6px"><h2>Sent</h2>
        ${B.getAnnouncements().map((a) => html`<div class="list-item" style="gap:4px;padding:12px 0">
          <div class="between"><strong>${a.title}</strong><span class="sub" style="white-space:nowrap">${new Date(a.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>
          <span style="font-size:14px;color:var(--ink-2);line-height:1.45">${a.body}</span>
          <span class="sub">To ${a.aud}${a.push ? ' · with phone notification' : ''}</span></div>`)}
      </div>
    </div>`;
}

// ---------- Study Room reports ----------
function loadRoomReports() {
  ui.rrBusy = true;
  B.roomReports().then((d) => { ui.rr = d || { reports: [], bans: [] }; ui.rrErr = ''; }, (e) => { ui.rrErr = /function|schema cache/i.test(e.message) ? 'Run supabase/v6-features.sql first (see SETUP.md).' : e.message; })
    .finally(() => { ui.rrBusy = false; render(); });
}
function viewRooms() {
  if (!ui.rr && !ui.rrBusy && !ui.rrErr) loadRoomReports();
  if (ui.rrErr) return html`<p class="msg amber">${ui.rrErr}</p>`;
  if (!ui.rr) return html`<p class="sub">Loading reports…</p>`;
  const { reports, bans } = ui.rr;
  const when2 = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return html`
    <p class="msg">Messages in Study Rooms are deleted automatically after 30 days. Students are told this in every room. Removing a message here hides it for everyone straight away.</p>
    <div class="card" style="gap:12px"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h2>Reported messages (${reports.length})</h2><button type="button" class="b3" data-click="reloadReports">Refresh</button></div>
      ${reports.length ? reports.map((r) => html`<div class="card" style="gap:8px;background:var(--surface-2)">
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center"><strong>${r.author}</strong><span class="sub">in ${r.room} · ${r.programme} · sent ${when2(r.sentAt)}</span><span class="chip chip-orange">${r.count} report${r.count > 1 ? 's' : ''}</span></div>
        <p style="margin:0;padding:10px 12px;background:#fff;border-radius:10px;white-space:pre-wrap">${r.deleted ? '(already removed)' : r.body}</p>
        <span class="sub">Reasons: ${r.reasons.join(', ')}</span>
        <div class="actions" style="flex-wrap:wrap">
          <button type="button" class="b2" data-click="moderate" data-id="${r.id}" data-a="dismiss">Keep it (dismiss)</button>
          <button type="button" class="b2 danger" data-click="moderate" data-id="${r.id}" data-a="delete">Remove message</button>
          <button type="button" class="b2 danger" data-click="moderate" data-id="${r.id}" data-a="ban" data-days="7">Remove + pause chat 7 days</button>
          <button type="button" class="b2 danger" data-click="moderate" data-id="${r.id}" data-a="ban" data-days="30">30 days</button>
          <button type="button" class="b2 danger" data-click="moderate" data-id="${r.id}" data-a="ban" data-days="">Until I lift it</button>
        </div></div>`) : html`<p class="sub">No open reports. Nice and quiet.</p>`}
    </div>
    <div class="card" style="gap:10px"><h2>Paused chat access (${bans.length})</h2>
      ${bans.length ? html`<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Student</th><th>Until</th><th></th></tr></thead><tbody>
        ${bans.map((b) => html`<tr><td style="font-weight:600">${b.name}</td><td>${b.until ? when2(b.until) : 'Until lifted'}</td><td><button type="button" class="b3" data-click="unban" data-id="${b.userId}">Lift now</button></td></tr>`)}</tbody></table></div>`
      : html`<p class="sub">Nobody is paused. Paused students can still read their rooms, but can't send messages.</p>`}
    </div>`;
}

function viewStudentsLive() {
  const s = ui.stats;
  if (ui.statsErr) return html`<p class="msg amber">${ui.statsErr}</p>`;
  if (!s) return html`<div class="card"><p class="sub">Loading numbers…</p></div>`;
  const kpis = [['Students signed up', s.students, 'All time'], ['Active this week', s.active7, 'Started a quiz in the last 7 days'], ['Quizzes finished', s.quizzes, 'All time'], ['Average quiz score', s.avg == null ? '–' : s.avg + '%', 'After dropped questions'], ['Live questions today', s.liveToday, 'Written on the spot when the pool ran out']];
  return html`
    <div class="grid-auto" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr))">
      ${kpis.map(([l, v, n]) => html`<div class="card kpi" style="gap:4px"><span class="sub">${l}</span><span class="big">${v}</span><span class="sub">${n}</span></div>`)}
    </div>
    <div class="row">
      <div class="card" style="flex:3 1 480px;gap:10px"><h2>By programme</h2>
        ${s.byProgramme.length ? html`<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Programme</th><th>Students</th><th>Active this week</th><th>Quizzes finished</th><th>Average score</th></tr></thead>
          <tbody>${s.byProgramme.map((p) => html`<tr><td style="font-weight:600">${p.name}</td><td>${p.students}</td><td>${p.active}</td><td>${p.quizzes}</td><td>${p.avg == null ? '–' : p.avg + '%'}</td></tr>`)}</tbody></table></div>` : html`<p class="sub">No students yet.</p>`}
      </div>
      <div class="card" style="flex:2 1 320px;gap:10px"><h2>Topics students find hardest</h2>
        <p class="sub">Lowest average scores (topics with at least 3 finished quizzes).</p>
        ${s.weakTopics.length ? s.weakTopics.map((w) => html`<div class="weak"><span><strong>${w.topic}</strong><small>${w.course}</small></span><span>${w.avg}%</span></div>`) : html`<p class="sub">Not enough quizzes yet.</p>`}
      </div>
    </div>`;
}

function viewStudents() {
  if (LIVE) return viewStudentsLive();
  const kpis = [['Students signed up', '1,284', 'Sample'], ['Active this week', '612', 'Opened a slide or quiz'], ['Quizzes taken', '9,870', 'All time'], ['Average quiz score', '64%', 'Across all courses']];
  const progs = [['Computer Engineering', 342, 188, 3120, '61%'], ['Medicine', 410, 205, 3644, '68%'], ['Computer Science', 287, 131, 1902, '63%'], ['Civil Engineering', 245, 88, 1204, '59%']];
  const weak = [['Thévenin and Norton', 'Circuit Theory (sample) · CE Year 2', '41%'], ['Mesh analysis', 'Circuit Theory (sample) · CE Year 2', '47%'], ['Topic 4', 'Year 1 · Course 2 · Medicine', '49%'], ['Topic 3', 'Year 2 · Course 3 · Computer Science', '52%']];
  return html`
    <p class="msg amber">Sample numbers. Real figures fill in once students sign up and the backend collects them.</p>
    <div class="grid-auto" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">
      ${kpis.map(([l, v, n]) => html`<div class="card kpi" style="gap:4px"><span class="sub">${l}</span><span class="big">${v}</span><span class="sub">${n}</span></div>`)}
    </div>
    <div class="row">
      <div class="card" style="flex:3 1 480px;gap:10px"><h2>By programme</h2>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Programme</th><th>Students</th><th>Active this week</th><th>Quizzes taken</th><th>Average score</th></tr></thead>
          <tbody>${progs.map((p) => html`<tr><td style="font-weight:600">${p[0]}</td><td>${p[1]}</td><td>${p[2]}</td><td>${p[3]}</td><td>${p[4]}</td></tr>`)}</tbody></table></div>
      </div>
      <div class="card" style="flex:2 1 320px;gap:10px"><h2>Topics students find hardest</h2>
        <p class="sub">Lowest average quiz scores. A good place to add slides, references or more questions.</p>
        ${weak.map((w) => html`<div class="weak"><span><strong>${w[0]}</strong><small>${w[1]}</small></span><span>${w[2]}</span></div>`)}
      </div>
    </div>`;
}

function viewTeam(c) {
  const scopes = ['Everything'].concat(c.cols.map((x) => x.name), c.col.progs);
  return html`
    <div class="row">
      <div class="card" style="flex:3 1 480px;gap:10px"><h2>People who can manage QuoRoom</h2>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Person</th><th>Role</th><th>Can manage</th><th><span class="sr-only">Actions</span></th></tr></thead>
          <tbody>${B.getTeam().map((m) => html`<tr><td style="font-weight:600">${m.name}${m.self ? ' (you)' : ''}</td><td>${m.role}</td><td style="color:var(--muted)">${m.scope}</td>
            <td>${when(!m.self && B.adminState().role === 'owner', () => html`<button type="button" class="b3 danger" data-click="removeMember" data-key="${m.key}">Remove</button>`)}</td></tr>`)}</tbody></table></div>
        <form class="row-end" data-submit="invite">
          <div class="f" style="flex:2 1 200px"><label for="i-e">Email</label><input id="i-e" type="email" placeholder="name@example.com" value="${ui.iEmail}" data-bind="iEmail"></div>
          <div class="f" style="flex:1 1 170px"><label for="i-r">Role</label><select id="i-r" data-bind="iRole">${['Content editor', 'Question reviewer', 'Owner'].map((o) => html`<option${raw(sel(ui.iRole, o))}>${o}</option>`)}</select></div>
          <div class="f" style="flex:2 1 200px"><label for="i-s">Can manage</label><select id="i-s" data-bind="iScope">${scopes.map((o) => html`<option${raw(sel(ui.iScope, o))}>${o}</option>`)}</select></div>
          <button type="submit" class="b1">Invite</button>
        </form>
        ${when(ui.iErr, () => html`<span class="err">${ui.iErr}</span>`)}
        <p class="sub">${LIVE ? 'No email is sent. Tell the person to open this admin page and sign in with that email; the invite turns into access the first time they do. Only the owner can invite or remove people.' : 'Demo mode: invites are saved on this computer only.'}</p>
      </div>
      <div class="card" style="flex:2 1 300px;gap:10px"><h2>What each role can do</h2>
        <p class="sub"><strong>Owner:</strong> everything, including adding admins.</p>
        <p class="sub"><strong>Content editor:</strong> courses, topics, uploads (Bulk upload too) and questions in what they can manage. Give a course rep "Content editor" and their programme, and they can only change that programme. Calendar and announcements need "Everything".</p>
        <p class="sub"><strong>Question reviewer:</strong> approves, edits and rejects questions in their area, and checks student reports. Good for TAs.</p>
        <p class="sub">"Can manage" is enforced by the database once supabase/v5-fill-in.sql has been run.</p>
      </div>
    </div>`;
}

// ---------------------------------------------------------------------------
function viewLogin() {
  const st = B.adminState();
  const noRole = st.signedIn && !st.role;
  return html`
  <div class="login">
    <div class="login-card">
      <div class="head"><div class="logo-tile">Q</div><span class="brand">Quo<span>Room</span></span><span class="chip chip-dark">Admin</span></div>
      ${noRole ? html`
        <h1>No admin access</h1>
        <p class="sub">You're signed in as <strong>${st.email}</strong>, but that email isn't an admin. Ask the owner to invite it in Admins &amp; roles, then try again.</p>
        <button type="button" class="b1" data-click="retryClaim">Try again</button>
        <button type="button" class="b3" data-click="logout">Sign in with another email</button>`
      : !ui.lSent ? html`
        <h1>Admin sign in</h1>
        <p class="sub">${B.emailCodes ? 'Enter your email. We\'ll send a 6-digit code. Only invited admins get in.' : 'Only invited admins get in. The first time, the password you type here becomes your password.'}</p>
        <form data-submit="loginEmail" class="login-form">
          <label for="l-email">Email</label>
          <input id="l-email" type="email" autocomplete="email" placeholder="you@example.com" value="${ui.lEmail}" data-bind="lEmail">
          ${when(!B.emailCodes, () => html`<label for="l-pw">Password</label>
          <input id="l-pw" type="password" autocomplete="current-password" placeholder="At least 6 characters" value="${ui.lPw}" data-bind="lPw">`)}
          ${when(ui.lErr, () => html`<span class="err" role="alert">${ui.lErr}</span>`)}
          <button type="submit" class="b1" ${ui.lBusy ? 'disabled' : ''}>${B.emailCodes ? (ui.lBusy ? 'Sending…' : 'Send code') : ui.lBusy ? 'Signing in…' : 'Sign in'}</button>
        </form>`
      : html`
        <h1>Check your email</h1>
        <p class="sub">Enter the 6-digit code sent to <strong>${ui.lEmail}</strong>.</p>
        <form data-submit="loginCode" class="login-form">
          <label for="l-code">Code</label>
          <input id="l-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" value="${ui.lCode}" data-bind="lCode">
          ${when(ui.lErr, () => html`<span class="err" role="alert">${ui.lErr}</span>`)}
          <button type="submit" class="b1" ${ui.lBusy ? 'disabled' : ''}>${ui.lBusy ? 'Checking…' : 'Sign in'}</button>
          <button type="button" class="b3" data-click="loginBack">Use a different email</button>
        </form>`}
      <a class="sub" href="../index.html">Go to the student app</a>
    </div>
  </div>`;
}

function render() {
  const st = B.adminState();
  if (!st.signedIn || !st.role) { root.innerHTML = viewLogin().toString(); return; }
  if (!B.getColleges().length) { root.innerHTML = html`<div class="login"><div class="login-card"><h1>No colleges yet</h1><p class="sub">The database is empty. Run supabase/seed.sql in the Supabase SQL Editor (see SETUP.md), then reload this page.</p></div></div>`.toString(); return; }
  const c = ctx();
  ui.courseId = c.course ? c.course.id : null;
  const badge = B.reviewList('pending').length + B.reviewList('reported').length;
  const nav = Object.keys(VIEWS).filter((v) => scopeAll() || !['calendar', 'announce'].includes(v));
  if (!nav.includes(ui.view)) ui.view = 'overview';
  const body = { overview: viewOverview, structure: viewStructure, content: viewContent, bulk: viewBulk, generate: viewGenerate, review: viewReview, calendar: viewCalendar, announce: viewAnnounce, rooms: viewRooms, students: viewStudents, team: viewTeam }[ui.view](c);
  const y = window.scrollY;
  root.innerHTML = html`
  <div class="ad">
    <nav class="side" aria-label="Admin sections">
      <div class="head"><div class="logo-tile">Q</div><span class="brand">Quo<span>Room</span></span><span class="chip chip-dark">Admin</span></div>
      ${nav.map((v) => html`<button type="button" class="navbtn" data-click="go" data-view="${v}" ${ui.view === v ? raw('aria-current="page"') : ''}><span>${VIEWS[v][0]}</span>${when(v === 'review' && badge, () => html`<span class="chip">${badge}</span>`)}${when(v === 'rooms' && ui.rr && ui.rr.reports && ui.rr.reports.length, () => html`<span class="chip">${ui.rr.reports.length}</span>`)}</button>`)}
      <div class="whoami">Signed in as <strong>${st.name}</strong> · ${({ owner: 'Owner', editor: 'Content editor', reviewer: 'Question reviewer' })[st.role]}${when(!scopeAll(), () => html`<br>Manages: <strong>${myScope()}</strong>`)}<br><a href="../index.html" target="_blank" rel="noopener">Open the student app</a><br>${LIVE ? html`<button type="button" data-click="logout">Sign out</button>` : html`<button type="button" data-click="reset">Reset sample data</button>`}</div>
    </nav>
    <main class="main">
      <div class="top"><div style="display:flex;flex-direction:column;gap:4px"><h1>${VIEWS[ui.view][0]}</h1><p class="sub">${VIEWS[ui.view][1]}</p></div>
        ${LIVE ? html`<span class="chip chip-green">Live: connected to the database</span>` : html`<span class="chip chip-grey" style="background:var(--line)">Demo mode: data stays on this computer, AI is simulated</span>`}</div>
      ${when(ui.err, () => html`<p class="msg amber" role="alert">${ui.err} <button type="button" class="b3" data-click="clearErr">Dismiss</button></p>`)}
      ${body}
    </main>
  </div>`.toString();
  window.scrollTo(0, y);
}

const rerenderKeep = () => render();

// ---------------------------------------------------------------------------
const actions = {
  rerender: rerenderKeep,
  go(el) {
    ui.view = el.dataset.view; if (el.dataset.filter) ui.rFilter = el.dataset.filter; ui.recalcMsg = '';
    if (ui.view === 'students' && LIVE) loadStats();
    if (ui.view === 'rooms') { ui.rr = null; ui.rrErr = ''; }
    render(); window.scrollTo(0, 0);
  },
  clearErr() { ui.err = ''; render(); },
  reloadReports() { ui.rr = null; ui.rrErr = ''; render(); },
  async moderate(el) {
    const a = el.dataset.a, days = el.dataset.days === '' ? null : +el.dataset.days || 7;
    if (a !== 'dismiss' && !confirm(a === 'ban' ? 'Remove this message and pause the sender\'s chat access' + (days ? ' for ' + days + ' days' : ' until you lift it') + '?' : 'Remove this message for everyone?')) return;
    try { await B.moderateMessage(el.dataset.id, a, a === 'ban' ? days : null); } catch (e) { ui.err = e.message; }
    loadRoomReports();
  },
  async unban(el) { try { await B.unbanUser(el.dataset.id); } catch (e) { ui.err = e.message; } loadRoomReports(); },
  async loginEmail() {
    const e = ui.lEmail.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { ui.lErr = 'Enter a valid email address.'; return render(); }
    if (!B.emailCodes && (ui.lPw || '').length < 6) { ui.lErr = 'Enter your password (at least 6 characters).'; return render(); }
    ui.lBusy = true; ui.lErr = ''; render();
    const r = await B.adminStartSignIn(e, ui.lPw).catch((x) => ({ error: x.message }));
    ui.lBusy = false; if (r.error) ui.lErr = r.error; else if (r.signedIn) ui.lPw = ''; else { ui.lSent = true; ui.lCode = ''; }
    render();
  },
  async loginCode() {
    const code = ui.lCode.replace(/\D/g, '');
    if (code.length !== 6) { ui.lErr = 'Enter all 6 digits.'; return render(); }
    ui.lBusy = true; ui.lErr = ''; render();
    const r = await B.adminVerify(code).catch((x) => ({ ok: false, error: x.message }));
    ui.lBusy = false; if (!r.ok) ui.lErr = r.error; else ui.lSent = false;
    render();
  },
  loginBack() { ui.lSent = false; ui.lErr = ''; render(); },
  async retryClaim() { const r = await B.adminClaim(); if (!r.ok) ui.err = r.error; render(); },
  async logout() { await B.adminSignOut(); Object.assign(ui, { lSent: false, lCode: '', lErr: '', view: 'overview' }); render(); },
  async reset() { if (confirm('Reset everything to the sample data? Your changes and uploaded files on this computer will be removed.')) { await B.resetAll(); render(); } },
  pickCol(el) { ui.col = el.value; ui.prog = null; ui.courseId = null; render(); },
  pickProg(el) { ui.prog = el.value; ui.courseId = null; render(); },
  pickYr(el) { ui.yr = +el.dataset.yr; ui.courseId = null; render(); },
  pickYrSel(el) { ui.yr = +el.value; ui.courseId = null; render(); },
  setLen(el) { const c = ctx(); B.setProgrammeLength(c.prog, +el.value); render(); },
  setCr(el) { const c = ctx(); B.setCourses(c.prog, c.yr, c.courses.map((x) => (x.id === el.dataset.id ? { ...x, cr: Math.max(0, Math.min(12, +el.value || 0)) } : x))); render(); },
  setSem(el) { const c = ctx(); B.setCourses(c.prog, c.yr, c.courses.map((x) => (x.id === el.dataset.id ? { ...x, sem: +el.value } : x))); render(); },
  removeCourse(el) { const c = ctx(); const x = c.courses.find((k) => k.id === el.dataset.id); if (x && confirm('Remove ' + x.name + ' from Year ' + c.yr + '?')) { B.setCourses(c.prog, c.yr, c.courses.filter((k) => k.id !== x.id)); render(); } },
  openMaterials(el) { ui.view = 'content'; ui.courseId = el.dataset.id; render(); window.scrollTo(0, 0); },
  addCourse() {
    const c = ctx(); const nm = ui.ncName.trim(), cr = +ui.ncCr;
    if (!nm || !cr) return;
    B.setCourses(c.prog, c.yr, c.courses.concat([{ id: c.prog + '|' + c.yr + '|n' + Date.now(), name: nm, cr, sem: +ui.ncSem || 1 }]));
    ui.ncName = ''; ui.ncCr = ''; render();
  },
  addProg() { const c = ctx(); const nm = ui.npName.trim(); if (!nm) return; B.addProgramme(c.col.id, nm); ui.npName = ''; ui.prog = nm; render(); },
  async importSheet(el) {
    const f = el.files[0]; el.value = '';
    if (!f) return;
    ui.sheetPreview = null;
    let text;
    if (/\.(xlsx|xls)$/i.test(f.name)) {
      ui.sheetMsg = 'Reading ' + f.name + '…'; render();
      try {
        const XLSX = await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm');
        const wb = XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: 'array' });
        text = XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]);
      } catch (e) { ui.sheetMsg = 'Could not read that Excel file (' + e.message + '). Try saving it as CSV and uploading that.'; return render(); }
    } else if (/\.csv$/i.test(f.name) || f.type === 'text/csv') text = await f.text();
    else if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
      ui.sheetMsg = 'Reading ' + f.name + '…'; render();
      try { text = await pdfTableText(await f.arrayBuffer()); }
      catch (e) { ui.sheetMsg = 'Could not read that PDF (' + e.message + '). Try saving it as Excel or CSV.'; return render(); }
      if (!text.trim()) { ui.sheetMsg = 'This PDF has no text in it (it looks like a scan). Type the courses into Excel and upload that instead.'; return render(); }
    } else if (/\.pptx$/i.test(f.name)) {
      ui.sheetMsg = 'Reading ' + f.name + '…'; render();
      try { text = await pptxTableText(await f.arrayBuffer()); }
      catch (e) { ui.sheetMsg = 'Could not read that PowerPoint (' + e.message + '). Try saving it as Excel or CSV.'; return render(); }
    } else { ui.sheetMsg = /\.ppt$/i.test(f.name) ? 'Old .ppt files can\'t be read. Open it in PowerPoint and Save As .pptx, then upload that.' : 'Upload an Excel (.xlsx), CSV, PDF or PowerPoint (.pptx) file.'; return render(); }
    const rows = parseCsv(text);
    if (!rows.length) { ui.sheetMsg = 'No courses found. Use columns: course name, credit hours, semester (1 or 2).'; return render(); }
    ui.sheetPreview = rows; ui.sheetMsg = 'Found ' + rows.length + ' courses in ' + f.name + '. Check them, then save.'; render();
  },
  saveSheet() {
    const c = ctx();
    B.setCourses(c.prog, c.yr, ui.sheetPreview.map((r, i) => ({ id: c.prog + '|' + c.yr + '|s' + Date.now() + i, name: r.name, cr: r.cr, sem: r.sem })));
    ui.sheetMsg = 'Saved ' + ui.sheetPreview.length + ' courses for ' + c.prog + ' Year ' + c.yr + '.'; ui.sheetPreview = null; render();
  },
  cancelSheet() { ui.sheetPreview = null; ui.sheetMsg = ''; render(); },
  pickCourse(el) { ui.courseId = el.value; ui.gTopic = null; ui.gOff = []; ui.genMsg = ''; ui.upTopics = []; render(); },
  moveTopic(el) {
    const c = ctx(); const i = +el.dataset.i, j = i + +el.dataset.d;
    if (j < 0 || j >= c.topics.length) return;
    const l = c.topics.slice(); [l[i], l[j]] = [l[j], l[i]];
    B.setTopics(c.course.id, l); render();
  },
  removeTopic(el) { const c = ctx(); const i = +el.dataset.i; if (confirm('Remove topic “' + c.topics[i] + '”?')) { B.setTopics(c.course.id, c.topics.filter((_, k) => k !== i)); render(); } },
  addTopic() { const c = ctx(); const nm = ui.ntName.trim(); if (!nm) return; B.setTopics(c.course.id, c.topics.concat([nm])); ui.ntName = ''; render(); },
  toggleUpTopic(el) { const i = +el.dataset.i; ui.upTopics = ui.upTopics.includes(i) ? ui.upTopics.filter((x) => x !== i) : ui.upTopics.concat([i]); render(); },
  async upload(form) {
    const c = ctx(); const file = form.querySelector('#u-file').files[0];
    if (!file) { ui.upErr = 'Choose a file to upload.'; return render(); }
    if (!ui.upTopics.length) { ui.upErr = 'Tag at least one topic so questions come from the right place.'; return render(); }
    const name = ui.upName.trim() ? ui.upName.trim() + (/\.\w+$/.test(ui.upName.trim()) ? '' : '.' + file.name.split('.').pop()) : file.name;
    ui.upBusy = true; ui.upErr = ''; render();
    try {
      await B.addUpload({ courseId: c.course.id, kind: ui.upKind, name, topics: ui.upTopics, scanned: !!ui.upScanned, file });
      Object.assign(ui, { upName: '', upTopics: [], upScanned: false, upErr: '' });
    } catch (e) { ui.upErr = e.message; }
    ui.upBusy = false; render();
  },
  async openFile(el) { const url = await B.fileUrl(el.dataset.id); if (url) window.open(url, '_blank', 'noopener'); },
  checkPages(el) {
    B.updateUpload(el.dataset.id, { status: 'ready', notes: null });
    ui.checkMsg = LIVE ? 'Marked as checked. Open the file to look at the pages it named; if they matter, upload a clearer copy and delete this one.' : 'In the full app this opens the unclear pages side by side with the OCR text so you can correct it. Marked as ready for now.';
    render();
  },
  async removeFile(el) { if (confirm('Delete this file?')) { await B.removeUpload(el.dataset.id); render(); } },
  pickGTopic(el) { ui.gTopic = +el.value; ui.gOff = []; ui.genMsg = ''; render(); },
  toggleSrc(el) { const id = el.dataset.id; ui.gOff = ui.gOff.includes(id) ? ui.gOff.filter((x) => x !== id) : ui.gOff.concat([id]); render(); },
  async generate() {
    const c = ctx(); const gt = genTopic(c);
    const fileIds = B.getUploads(c.course.id).filter((u) => u.topics.includes(gt) && !ui.gOff.includes(u.id)).map((u) => u.id);
    if (!fileIds.length || ui.genBusy) return;
    ui.genBusy = true; ui.genMsg = ''; ui.genErr = false; ui.genProgress = ''; render();
    try {
      const r = await B.generateQuestions({ courseId: c.course.id, topic: gt, fileIds, count: +ui.gCount, style: ui.gStyle, difficulty: ui.gDiff,
        onProgress: (d, t) => { ui.genProgress = d + ' of ' + t; render(); } });
      ui.genMsg = r.inserted + ' drafts added to the review queue.';
    } catch (e) {
      ui.genErr = true; ui.genMsg = e.message;
    }
    ui.genBusy = false; render();
  },
  async importFile(el) {
    const f = el.files[0]; el.value = '';
    if (!f) return;
    const r = parseQuestionFile(await f.text(), f.name);
    ui.imFile = f.name; ui.imErrors = r.errors; ui.imMsg = '';
    ui.imPreview = r.rows.length ? r.rows : null;
    ui.imSections = r.sections || {};
    ui.imCounts = r.counts || null;
    if (!r.rows.length && !r.errors.length) ui.imErrors = ['No questions found in that file.'];
    render();
  },
  async saveImport() {
    const c = ctx();
    const maxTopic = Math.max(...ui.imPreview.map((r) => r.topic));
    let added = 0;
    if (maxTopic > c.topics.length && Object.keys(ui.imSections || {}).length) {
      // Create the missing topics from the quiz's section names, in order.
      const names = c.topics.slice();
      for (let n = names.length + 1; n <= maxTopic; n++) { names.push(ui.imSections[n] || 'Topic ' + n); added++; }
      await B.setTopics(c.course.id, names);
    }
    const topicsNow = B.getTopics(c.course.id).length;
    const tooHigh = ui.imPreview.filter((r) => r.topic > topicsNow);
    if (tooHigh.length) { ui.imMsg = c.course.name + ' has ' + c.topics.length + ' topics, but ' + tooHigh.length + ' questions use a higher topic number. Add the missing topics in Slides & materials, or fix the file.'; return render(); }
    ui.imBusy = true; render();
    try {
      const have = new Set(B.questionsFor(c.course.id).filter((q) => q.state !== 'removed').map(dupKey));
      const fresh = ui.imPreview.filter((r) => !have.has(dupKey(r)));
      const skipped = ui.imPreview.length - fresh.length;
      const r = fresh.length ? await B.importQuestions(c.course.id, fresh, { review: !!ui.imReview }) : { inserted: 0 };
      ui.imMsg = r.inserted + ' questions added to ' + c.course.name + (ui.imReview ? ' and waiting in the Review queue.' : '. Students can use them now.') +
        (added ? ' Created ' + added + ' topic' + (added === 1 ? '' : 's') + ' from the file\'s sections.' : '') +
        (skipped ? ' Skipped ' + skipped + ' already in this course.' : '');
      ui.imPreview = null; ui.imErrors = [];
    } catch (e) { ui.imMsg = 'Not saved: ' + e.message; }
    ui.imBusy = false; render();
  },
  cancelImport() { ui.imPreview = null; ui.imErrors = []; ui.imMsg = ''; render(); },
  downloadTemplate() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([CSV_TEMPLATE], { type: 'text/csv' }));
    a.download = 'quoroom-questions-template.csv'; a.click();
  },
  bkPickCol(el) { ui.bkCol = el.value; ui.bkProg = null; replan(); render(); },
  bkPickProg(el) { ui.bkProg = el.value; replan(); render(); },
  async bkFiles(el) {
    const picked = Array.from(el.files || []); el.value = '';
    if (!picked.length) return;
    ui.bkMsg = 'Reading ' + picked.length + ' file' + (picked.length === 1 ? '' : 's') + '…'; render();
    const entries = [];
    for (const f of picked) {
      const path = f.webkitRelativePath || f.name;
      if (/\.zip$/i.test(f.name)) {
        try {
          const JSZip = (await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm')).default;
          const zip = await JSZip.loadAsync(await f.arrayBuffer());
          for (const z of Object.values(zip.files)) {
            if (z.dir || /(^|\/)(__MACOSX|\.)/.test(z.name)) continue;
            const blob = await z.async('blob');
            const name = z.name.split('/').pop();
            entries.push({ path: f.name.replace(/\.zip$/i, '') + '/' + z.name, file: new File([blob], name, { type: guessMime(name) }) });
          }
        } catch (e) { ui.bkMsg = 'Could not open ' + f.name + ' (' + e.message + ').'; return render(); }
      } else if (!/(^|\/)(\.|~\$|Thumbs\.db|desktop\.ini)/i.test(path)) entries.push({ path, file: f });
    }
    const c = ctx(), b = bulkCtx(c);
    const plan = planFiles(entries, b.courses, (id) => B.getTopics(id));
    const usable = plan.filter((r) => !r.skip).map((r) => ({ ...r, topicNo: r.topicNo || (r.kind === 'Past questions' || r.kind === 'Reference material' ? 'all' : null) }));
    const skipped = plan.length - usable.length;
    ui.bkRows = ui.bkRows.filter((r) => !r.done).concat(usable);
    const matched = usable.filter((r) => r.courseId).length;
    ui.bkMsg = usable.length + ' file' + (usable.length === 1 ? '' : 's') + ' added. ' + matched + ' matched to a course' + (usable.length - matched ? ', ' + (usable.length - matched) + ' need you to pick one' : '') + '.' +
      (skipped ? ' Skipped ' + skipped + ' file' + (skipped === 1 ? '' : 's') + ' QuoRoom can\'t use (only PDF, PowerPoint, Word, images and question files).' : '');
    render();
  },
  bkSet(el) {
    const r = ui.bkRows[+el.dataset.i]; if (!r) return;
    const f = el.dataset.f;
    if (f === 'kind') { r.kind = el.value; if (!r.topicNo && r.kind !== 'Slides') r.topicNo = 'all'; }
    if (f === 'courseId') {
      r.courseId = el.value || null; r.topicNo = null; r.topicName = '';
      if (r.courseId) {
        const course = B.findCourse(r.courseId);
        const t = planFiles([{ path: r.path }], [course], (id) => B.getTopics(id))[0];
        r.topicNo = t.topicNo || (r.kind === 'Slides' ? null : 'all'); r.topicName = t.topicName;
      }
    }
    if (f === 'topicNo') r.topicNo = el.value === 'all' ? 'all' : el.value ? +el.value : null;
    r.error = ''; render();
  },
  bkRemove(el) { ui.bkRows.splice(+el.dataset.i, 1); render(); },
  bkClear() { ui.bkRows = []; ui.bkMsg = ''; render(); },
  async bkRun() {
    const rows = ui.bkRows.filter((r) => !r.done);
    if (!rows.length || bulkProblems(rows).length) return;
    ui.bkBusy = true; ui.bkDone = 0; render();
    let ok = 0, failed = 0;
    // 1. New topics, once per course, numbered as the files say.
    const byCourse = new Map();
    rows.filter((r) => r.kind !== 'Questions' && typeof r.topicNo === 'number').forEach((r) => { const l = byCourse.get(r.courseId) || []; l.push(r); byCourse.set(r.courseId, l); });
    for (const [courseId, list] of byCourse) {
      const names = B.getTopics(courseId).slice();
      const max = Math.max(...list.map((r) => r.topicNo));
      if (max <= names.length) continue;
      if (!ui.bkCreate) { list.filter((r) => r.topicNo > names.length).forEach((r) => { r.error = 'Topic ' + r.topicNo + ' doesn\'t exist. Tick "Create topics" or pick another.'; }); continue; }
      for (let n = names.length + 1; n <= max; n++) { const from = list.find((r) => r.topicNo === n && r.topicName); names.push(from ? from.topicName : 'Topic ' + n); }
      try { await B.setTopics(courseId, names); } catch (e) { list.forEach((r) => { r.error = 'Could not add topics: ' + e.message; }); }
    }
    // 2. Files and question imports, one at a time.
    for (const r of rows) {
      if (r.error) { failed++; ui.bkDone++; continue; }
      try {
        const course = B.findCourse(r.courseId);
        if (r.kind === 'Questions') r.done = await bulkImport(r, course);
        else {
          const name = r.file.name;
          if (B.getUploads(r.courseId).some((u) => u.name === name && u.kind === r.kind)) r.done = 'Already uploaded, skipped';
          else {
            const n = B.getTopics(r.courseId).length;
            const topics = r.topicNo === 'all' || !r.topicNo ? Array.from({ length: n }, (_, k) => k) : [r.topicNo - 1];
            await B.addUpload({ courseId: r.courseId, kind: r.kind, name, topics, scanned: false, file: r.file });
            r.done = 'Uploaded';
          }
        }
        r.justDone = true; ok++;
      } catch (e) { r.error = e.message || 'Failed'; failed++; }
      ui.bkDone++; render();
    }
    rows.forEach((r) => { delete r.justDone; });
    ui.bkBusy = false;
    ui.bkMsg = ok + ' file' + (ok === 1 ? '' : 's') + ' done' + (failed ? ', ' + failed + ' failed (see the red notes; fix and press Upload again)' : '') + '.';
    render();
  },
  setAutoTop(el) { B.setSettings({ autoTopUp: el.checked }); },
  setAutoHide(el) { B.setSettings({ autoHide: el.checked }); },
  pickRTab(el) { ui.rFilter = el.dataset.id; ui.editId = null; ui.recalcMsg = ''; render(); },
  approveAll() { B.approveAllPending(); render(); },
  approveQ(el) { B.review(el.dataset.id, 'approve'); render(); },
  keepQ(el) { B.review(el.dataset.id, 'keep'); ui.recalcMsg = ''; render(); },
  async removeQ(el) {
    const wasReported = B.getQuestion(el.dataset.id).reportOpen;
    const r = await B.review(el.dataset.id, 'remove');
    ui.recalcMsg = wasReported && r.recalculated ? 'Removed. Every student who answered it has that question dropped from their score, and their CWA prediction is recalculated.' : '';
    render();
  },
  undoQ(el) { B.review(el.dataset.id, 'undo'); render(); },
  editQ(el) {
    const q = B.getQuestion(el.dataset.id); ui.editId = q.id;
    ui.draft = q.kind === 'fill' ? { q: q.q, blanks: clone(q.blanks || []), why: q.why || '' } : q.kind === 'case' ? { q: q.q, parts: clone(q.parts || []) } : { q: q.q, opts: q.opts.slice(), ans: q.ans, why: q.why };
    render();
  },
  async saveTyped(form) {
    const q = B.getQuestion(form.dataset.id);
    const d = clone(ui.draft);
    form.querySelectorAll('[data-path]').forEach((el) => setAt(d, JSON.parse(el.dataset.path), el.dataset.num ? +el.value : el.value.trim()));
    const lists = q.kind === 'fill' ? [d.blanks] : d.parts.filter((p) => p.kind === 'fill').map((p) => p.blanks);
    if (!d.q || lists.some((l) => flatSpecs(l).some((x) => !String(x).trim()))) { ui.err = 'Fill in the question and an answer for every blank.'; return render(); }
    try {
      const r = await B.review(q.id, 'save', d);
      ui.editId = null; ui.typed[q.id] = null;
      ui.recalcMsg = r.recalculated ? 'Saved. Every student who answered it has been re-marked, and their scores and CWA predictions are updated.' : 'Saved and approved.';
    } catch (e) { ui.err = e.message; }
    render();
  },
  async loadTyped(el) {
    const id = el.dataset.id; ui.typedBusy = id; render();
    ui.typed[id] = await B.typedAnswers(id).catch(() => []); ui.typedBusy = null; render();
  },
  async acceptTyped(el) {
    const q = B.getQuestion(el.dataset.id), t = (ui.typed[q.id] || [])[+el.dataset.i];
    if (!t) return;
    const edits = q.kind === 'fill' ? { q: q.q, blanks: clone(q.blanks), why: q.why || '' } : { q: q.q, parts: clone(q.parts) };
    const specs = q.kind === 'fill' ? edits.blanks : (edits.parts[t.part] || {}).blanks;
    const at = specs && boxPath(specs, t.box);
    if (!at) return;
    const cur = String(getAt(specs, at));
    // Numbers: accept the typed number as another exact value.
    const add = cur.trim().startsWith('=') ? String(t.text).trim().replace(/[^\d.eE+\-\/]/g, '') : String(t.text).trim().replace(/\|/g, ' ');
    if (!add) return;
    setAt(specs, at, cur + '|' + add);
    try {
      const r = await B.review(q.id, q.state === 'pending' ? 'save' : 'save', edits);
      ui.typed[q.id] = null;
      ui.recalcMsg = '“' + t.text + '” is now accepted' + (r.recalculated ? ', and everyone who typed it has been re-marked.' : '.');
    } catch (e) { ui.err = e.message; }
    render();
  },
  cancelEdit() { ui.editId = null; render(); },
  async saveEdit(form) {
    const d = ui.draft;
    d.q = form.querySelector('[data-draft=q]').value.trim();
    form.querySelectorAll('[data-draft=opt]').forEach((inp) => { d.opts[+inp.dataset.i] = inp.value.trim(); });
    d.ans = +form.querySelector('[data-draft=ans]').value;
    d.why = form.querySelector('[data-draft=why]').value.trim();
    const wasReported = B.getQuestion(form.dataset.id).reportOpen;
    const r = await B.review(form.dataset.id, 'save', d);
    ui.editId = null;
    ui.recalcMsg = r.recalculated ? 'Answer corrected. That question is dropped from the scores of students who already answered it, and their CWA predictions are recalculated. New attempts use the fixed version.' : wasReported ? 'Fixed and approved.' : '';
    render();
  },
  async uploadCal(el) {
    const f = el.files[0]; el.value = '';
    if (!f) return;
    ui.calMsg = 'Reading ' + f.name + '… this can take a minute.'; render();
    try {
      const n = await B.readCalendar(f);
      ui.calMsg = LIVE ? n + ' dates found. Check each one, then press Confirm so students see it.' : 'Demo mode: these are example dates showing how PDF dates arrive for you to confirm. Delete them if you don\'t need them.';
    } catch (e) { ui.calMsg = 'Couldn\'t read that calendar: ' + e.message; }
    render();
  },
  confirmEvent(el) { B.updateEvent(el.dataset.id, { draft: false }); render(); },
  removeEvent(el) { B.removeEvent(el.dataset.id); render(); },
  addEvent() { const t = ui.evTitle.trim(); if (!t || !ui.evDate) return; B.addEvent({ date: ui.evDate, title: t, type: ui.evType, aud: ui.evAud }); ui.evTitle = ''; ui.evDate = ''; render(); },
  uploadTT() { ui.ttMsg = 'Reading timetables needs the backend: QuoRoom will read the uploaded timetable (OCR if it is a photo or scan) and fill these days for you to check. Add classes by hand below for now.'; render(); },
  removeSlot(el) { const c = ctx(); const s = timetableSlots(c).filter((_, i) => i !== +el.dataset.i); B.setTimetable(c.prog, c.yr, s); render(); },
  addClass() {
    const c = ctx(); if (!ui.tTime) return;
    B.setTimetable(c.prog, c.yr, timetableSlots(c).concat([{ day: ui.tDay, time: ui.tTime, course: ui.tCourse || (c.course ? c.course.name : ''), room: ui.tRoom.trim() || '[Venue]' }]));
    ui.tTime = ''; ui.tRoom = ''; render();
  },
  async sendAnn() {
    const t = ui.aTitle.trim(), b = ui.aBody.trim();
    if (!t || !b) { ui.aErr = 'Add a title and a message.'; ui.aMsg = ''; return render(); }
    await B.sendAnnouncement({ title: t, body: b, aud: ui.aAud, push: !!ui.aPush });
    Object.assign(ui, { aTitle: '', aBody: '', aErr: '', aMsg: 'Sent. Students see it on their Home screen' + (ui.aPush ? ' (phone notifications start once the push service is connected).' : '.') }); render();
  },
  invite() {
    const e = ui.iEmail.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { ui.iErr = 'Enter a valid email address.'; return render(); }
    B.inviteAdmin({ email: e, role: ui.iRole, scope: ui.iScope }); ui.iEmail = ''; ui.iErr = ''; render();
  },
  removeMember(el) { if (confirm('Remove this person\'s admin access?')) { B.removeTeamMember(el.dataset.key); render(); } }
};

function replan() {
  const b = bulkCtx(ctx());
  ui.bkRows.filter((r) => !r.done).forEach((r) => {
    const t = planFiles([{ path: r.path }], b.courses, (id) => B.getTopics(id))[0];
    r.courseId = t.courseId; r.topicNo = t.topicNo || (r.kind === 'Slides' ? null : 'all'); r.topicName = t.topicName; r.error = '';
  });
}
function guessMime(name) {
  const e = name.split('.').pop().toLowerCase();
  return { pdf: 'application/pdf', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ppt: 'application/vnd.ms-powerpoint',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    html: 'text/html', htm: 'text/html', csv: 'text/csv', json: 'application/json' }[e] || '';
}
/** Import one question file into a course (sections become topics). Returns a short result line. */
async function bulkImport(r, course) {
  const p = parseQuestionFile(await r.file.text(), r.file.name);
  if (!p.rows.length) throw new Error(p.errors[0] || 'No questions found in this file.');
  const names = B.getTopics(course.id).slice();
  const max = Math.max(...p.rows.map((x) => x.topic));
  if (max > names.length) {
    if (!ui.bkCreate && !Object.keys(p.sections || {}).length) throw new Error('Uses topic ' + max + ' but the course has ' + names.length + ' topics.');
    for (let n = names.length + 1; n <= max; n++) names.push((p.sections || {})[n] || 'Topic ' + n);
    await B.setTopics(course.id, names);
  }
  const have = new Set(B.questionsFor(course.id).filter((q) => q.state !== 'removed').map(dupKey));
  const fresh = p.rows.filter((x) => !have.has(dupKey(x)));
  if (fresh.length) await B.importQuestions(course.id, fresh, { review: !!ui.bkReview });
  return fresh.length + ' questions added' + (p.rows.length - fresh.length ? ', ' + (p.rows.length - fresh.length) + ' already there' : '') + (p.errors.length ? ', ' + p.errors.length + ' rows skipped' : '');
}

/** Turn the tables in a .pptx into CSV-like lines (one line per table row). Text outside tables becomes one line per paragraph. */
async function pptxTableText(buf) {
  const JSZip = (await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm')).default;
  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
  const txt = (x) => (x.match(/<a:t>([^<]*)<\/a:t>/g) || []).map((t) => t.slice(5, -6)).join('')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/\s*,\s*/g, ' ').trim();
  const lines = [];
  for (const n of names) {
    const xml = await zip.file(n).async('string');
    for (const tr of xml.match(/<a:tr[\s>][\s\S]*?<\/a:tr>/g) || []) lines.push((tr.match(/<a:tc[\s>][\s\S]*?<\/a:tc>/g) || []).map(txt).join(','));
    for (const para of xml.replace(/<a:tbl>[\s\S]*?<\/a:tbl>/g, '').match(/<a:p>[\s\S]*?<\/a:p>/g) || []) lines.push(txt(para));
  }
  return lines.filter(Boolean).join('\n');
}

/** Turn a PDF table into CSV-like lines: text on the same row joined with commas, cells left to right. */
async function pdfTableText(buf) {
  const base = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
  const pdfjs = await import(base + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
  const lines = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const items = (await (await doc.getPage(n)).getTextContent()).items.filter((it) => it.str && it.str.trim());
    const rows = [];
    for (const it of items) {
      const y = it.transform[5], x = it.transform[4];
      let r = rows.find((k) => Math.abs(k.y - y) < 3);
      if (!r) rows.push((r = { y, cells: [] }));
      r.cells.push({ x, t: it.str.trim().replace(/\s*,\s*/g, ' ') });
    }
    rows.sort((a, b) => b.y - a.y).forEach((r) => lines.push(r.cells.sort((a, b) => a.x - b.x).map((c) => c.t).join(',')));
  }
  return lines.join('\n');
}

function parseCsv(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = [];
  for (const line of lines) {
    const cells = [];
    let cur = '', q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === ',' && !q) { cells.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    cells.push(cur.trim());
    // Accept "name, credits, sem" or "code, name, credits, sem"
    const nums = cells.map((x) => (/^\d+(\.\d+)?$/.test(x) ? +x : null));
    const crIdx = nums.findIndex((n) => n != null && n > 0 && n <= 12);
    if (crIdx < 1) continue; // header row or no credits column
    const name = cells.slice(0, crIdx).filter(Boolean).join(' · ');
    const sem = nums[crIdx + 1] === 2 ? 2 : 1;
    if (name) out.push({ name, cr: nums[crIdx], sem });
  }
  return out;
}

// Keep question edits in memory so a refresh from another tab doesn't wipe them.
root.addEventListener('input', (ev) => {
  const el = ev.target, d = ui.draft;
  if (!d || !el.dataset || !el.dataset.draft) return;
  if (el.dataset.draft === 'opt') d.opts[+el.dataset.i] = el.value; else d[el.dataset.draft] = el.dataset.draft === 'ans' ? +el.value : el.value;
});
root.addEventListener('change', (ev) => { const el = ev.target; if (ui.draft && el.dataset && el.dataset.draft === 'ans') ui.draft.ans = +el.value; });

async function loadStats() {
  ui.statsErr = '';
  try { ui.stats = await B.adminStats(); } catch (e) { ui.statsErr = 'Couldn\'t load the numbers: ' + e.message; }
  render();
}

// Any failed save shows up as a message instead of failing silently.
window.addEventListener('unhandledrejection', (ev) => {
  ui.err = (ev.reason && ev.reason.message) || 'Something went wrong. Reload the page and try again.';
  render();
});

await B.init();
// Signed in already (e.g. from the student app)? Check for admin access or an invite.
if (LIVE && B.adminState().signedIn && !B.adminState().role) await B.adminClaim();
delegate(root, actions, () => ui);
B.onChange(render);
render();
root.dataset.started = '1';
