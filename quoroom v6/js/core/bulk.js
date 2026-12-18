// Bulk upload: work out which course, topic and kind each dropped file is for,
// from its folder and file name. Nothing here touches the network.
//
// Good names (any of these work):
//   EE 151 Circuit Theory/Week 3 - Nodal analysis.pdf
//   Circuit Theory/Lecture 03 Nodal analysis.pptx
//   EE151_L3_Nodal.pdf
//   Circuit Theory/Past questions 2023.pdf        (whole course)
//   Circuit Theory/Quiz.html                      (question file: imported)

const QUESTION_EXT = /\.(html?|csv|json)$/i;
const FILE_EXT = /\.(pdf|pptx?|docx?|jpe?g|png)$/i;
const STOP = new Set(['and', 'the', 'of', 'to', 'in', 'for', 'with', 'on', 'an', 'a', 'i', 'ii', 'iii', 'iv', 'intro', 'introduction', 'principles', 'basic', 'fundamentals']);

export const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const squash = (s) => norm(s).replace(/ /g, '');
const words = (s) => norm(s).split(' ').filter((w) => w.length > 1 && !STOP.has(w));

/** Split "a/b/c.pdf" into folders and the file's own name without extension. */
export function splitPath(path) {
  const parts = String(path || '').split(/[\\/]+/).filter(Boolean);
  const file = parts.pop() || '';
  const dot = file.lastIndexOf('.');
  return { folders: parts, base: dot > 0 ? file.slice(0, dot) : file, ext: dot > 0 ? file.slice(dot + 1).toLowerCase() : '', file };
}

/** Best course for a path, or null. courses: [{id, name, code?}] */
export function matchCourse(path, courses) {
  const { folders, base } = splitPath(path);
  const hay = norm(folders.concat([base]).join(' '));
  const hayS = hay.replace(/ /g, '');
  const hayW = new Set(hay.split(' '));
  let best = null, bestScore = 0, tie = false;
  for (const c of courses) {
    let score = 0;
    const codes = [c.code, (String(c.name).match(/\b[A-Za-z]{2,5}\s?-?\d{3}\b/) || [])[0]].filter(Boolean).map(squash);
    if (codes.some((k) => k.length >= 5 && hayS.includes(k))) score = 1000 + codes[0].length;
    else {
      const n = norm(String(c.name).replace(/\(.*?\)/g, ''));
      if (n && (' ' + hay + ' ').includes(' ' + n + ' ')) score = 500 + n.length;
      else {
        const w = words(n);
        const have = w.filter((x) => hayW.has(x)).length;
        if (w.length && have === w.length) score = 200 + have;
        else if (w.length >= 2 && have / w.length >= 0.6) score = 100 + have;
      }
    }
    if (score > bestScore) { best = c; bestScore = score; tie = false; }
    else if (score && score === bestScore) tie = true;
  }
  return tie ? null : best;
}

/** What kind of file is it? 'Questions' | 'Past questions' | 'Reference material' | 'Slides' | null (skip) */
export function guessKind(path) {
  const { folders, base, ext } = splitPath(path);
  if (QUESTION_EXT.test('.' + ext)) return 'Questions';
  if (!FILE_EXT.test('.' + ext)) return null;
  const t = ' ' + norm(folders.concat([base]).join(' ')) + ' ';
  if (/ (past|pq|pqs|pastquestions|exam|exams|examination|end of sem|eos) /.test(t) || / past ?questions? /.test(t)) return 'Past questions';
  if (/ (ref|reference|references|textbook|book|books|notes|handout|handouts|reading|readings|chapter notes) /.test(t)) return 'Reference material';
  return 'Slides';
}

const TOPIC_RE = /(?:^|[^a-z])(?:week|wk|lecture|lect|lec|topic|chapter|chap|ch|unit|session|module|mod|part|l|t|w)[\s._-]*0*(\d{1,2})(?![0-9])/i;

/**
 * Topic number (1-based) and a name for it, from the file's own name first, then
 * its folders. topics: the course's current topic names. Returns { no, name } or null.
 */
export function guessTopic(path, topics, course) {
  const { folders, base } = splitPath(path);
  const strip = (s) => {
    let t = ' ' + s + ' ';
    if (course) {
      if (course.code) t = t.replace(new RegExp(String(course.code).replace(/[^A-Za-z0-9]/g, '').split('').join('[\\s._-]*'), 'ig'), ' ');
      const cm = (String(course.name).match(/\b[A-Za-z]{2,5}\s?-?\d{3}\b/) || [])[0];
      if (cm) t = t.replace(new RegExp(cm.replace(/[^A-Za-z0-9]/g, '').split('').join('[\\s._-]*'), 'ig'), ' ');
    }
    return t;
  };
  for (const s of [base].concat(folders.slice().reverse())) {
    const t = strip(s);
    const m = TOPIC_RE.exec(t) || /^\s*0*(\d{1,2})[\s._)-]+(?=[A-Za-z])/.exec(t);
    if (m) {
      const no = +m[1];
      if (no < 1 || no > 60) continue;
      let name = (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/[_]+/g, ' ').replace(/\s*[-–:·.]+\s*/g, ' ').replace(/\s+/g, ' ').trim();
      if (course) { const cn = norm(course.name); if (norm(name).startsWith(cn)) name = name.slice(course.name.length).trim(); }
      if (/^(slides?|notes?|pdf|ppt|lecture|lec)$/i.test(name)) name = '';
      return { no, name: name ? name.charAt(0).toUpperCase() + name.slice(1) : '' };
    }
  }
  // No number: a topic whose name appears in the file name.
  const hay = norm(base);
  let hit = -1, len = 0;
  (topics || []).forEach((tn, i) => { const n = norm(tn); if (n.length > len && n.length >= 4 && (' ' + hay + ' ').includes(' ' + n + ' ')) { hit = i; len = n.length; } });
  return hit >= 0 ? { no: hit + 1, name: topics[hit] } : null;
}

/** One plan row per file. courses: [{id, name, code, year}] in the chosen programme. */
export function planFiles(entries, courses, topicsOf) {
  return entries.map(({ path, file }) => {
    const kind = guessKind(path);
    const row = { path, file, kind, courseId: null, topicNo: null, topicName: '', skip: !kind, note: '' };
    if (!kind) { row.note = 'Not a file QuoRoom uses (PDF, PowerPoint, Word, image, or a question file)'; return row; }
    const c = matchCourse(path, courses);
    if (c) row.courseId = c.id;
    if (kind !== 'Questions' && c) {
      const t = guessTopic(path, topicsOf(c.id), c);
      if (t) { row.topicNo = t.no; row.topicName = t.name; }
    }
    return row;
  });
}
