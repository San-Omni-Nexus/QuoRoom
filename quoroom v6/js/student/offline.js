// Offline saving for the student app.
//  - Slide files: kept in the browser's Cache Storage, opened from there with no data.
//  - Quiz sets: a saved copy of the topic's question set (no answers inside).
//    Answers given offline wait here and are marked by the server when the
//    phone is back online.
//  - Mistake drills done offline wait here too.
// Nothing here ever holds quiz answers before an attempt is marked.

const KEY = 'quoroom.offline.v1';
const FILES = 'quoroom-files-v1';
const fileReq = (id) => new Request(new URL('./__saved/' + encodeURIComponent(id), location.href).href);

let st = load();
function load() {
  const base = { files: {}, sets: {}, queue: [], drills: [] };
  try { return Object.assign(base, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { return base; }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { console.warn('QuoRoom: offline list not saved', e); } }

export const online = () => navigator.onLine !== false;
/** Errors that mean "no connection" rather than a real problem. */
export const isNetworkError = (e) => !online() || /connection|Failed to fetch|NetworkError|network|Load failed/i.test((e && e.message) || '');

// ---------- Slide files ----------
export const fileSaved = (id) => !!st.files[id];
export const savedFiles = () => Object.keys(st.files).map((id) => ({ id, ...st.files[id] }));
export async function saveFile(B, upload) {
  if (!('caches' in window)) throw new Error('This browser can\'t save files for offline use.');
  const url = await B.fileUrl(upload.id);
  if (!url) throw new Error('This file isn\'t stored online yet.');
  const res = await fetch(url);
  if (!res.ok) throw new Error('Download failed (' + res.status + ').');
  const blob = await res.blob();
  const cache = await caches.open(FILES);
  await cache.put(fileReq(upload.id), new Response(blob, { headers: { 'Content-Type': blob.type || 'application/octet-stream' } }));
  st.files[upload.id] = { name: upload.name, size: blob.size, courseId: upload.courseId, at: Date.now() };
  save();
  return blob.size;
}
export async function openSaved(id) {
  if (!st.files[id] || !('caches' in window)) return null;
  const r = await (await caches.open(FILES)).match(fileReq(id));
  return r ? URL.createObjectURL(await r.blob()) : null;
}
export async function removeFile(id) {
  if ('caches' in window) await (await caches.open(FILES)).delete(fileReq(id));
  delete st.files[id]; save();
}

// ---------- Quiz sets (topic only, one per topic) ----------
const setKey = (courseId, topic) => courseId + '#' + topic;
export const getSet = (courseId, topic) => st.sets[setKey(courseId, topic)] || null;
export const setCount = (courseId) => Object.keys(st.sets).filter((k) => !courseId || k.startsWith(courseId + '#')).length;
export function putSet(quiz) {
  const copy = JSON.parse(JSON.stringify(quiz));
  delete copy.deadline; // offline quizzes are untimed
  st.sets[setKey(quiz.courseId, quiz.topic)] = copy; save();
}
/** Keep the saved copy's answers in step while it is being answered. */
export function updateSet(quiz) {
  const k = setKey(quiz.courseId, quiz.topic);
  if (st.sets[k] && st.sets[k].id === quiz.id) { st.sets[k].answers = JSON.parse(JSON.stringify(quiz.answers)); st.sets[k].q = quiz.q; save(); }
}
export function dropSet(courseId, topic, id) {
  const k = setKey(courseId, topic);
  if (st.sets[k] && (!id || st.sets[k].id === id)) { delete st.sets[k]; save(); }
}

// ---------- Waiting to be marked ----------
export const pending = () => st.queue;
export function queueFinish(quiz) {
  st.queue = st.queue.filter((x) => x.quiz.id !== quiz.id).concat([{ quiz: JSON.parse(JSON.stringify(quiz)), answeredAt: Date.now() }]);
  dropSet(quiz.courseId, quiz.topic, quiz.id);
  save();
}
export function queueDrill(results) { st.drills = st.drills.concat(results); save(); }
export const pendingDrills = () => st.drills.length;

let flushing = false;
/** Send everything that waited for a connection. onMarked(result) runs for each marked quiz. */
export async function flush(B, onMarked) {
  if (flushing || !online()) return;
  flushing = true;
  try {
    for (const item of st.queue.slice()) {
      try {
        const r = await B.finishAttempt(item.quiz, { answeredAt: item.answeredAt });
        st.queue = st.queue.filter((x) => x !== item); save();
        if (onMarked) onMarked(r, item);
      } catch (e) {
        if (isNetworkError(e)) break;
        // Already finished on another device, or restarted: drop it.
        console.warn('QuoRoom: offline quiz not marked', e);
        st.queue = st.queue.filter((x) => x !== item); save();
      }
    }
    if (st.drills.length && online()) {
      const list = st.drills.slice();
      try { await B.drillFinish(list); st.drills = st.drills.slice(list.length); save(); } catch (e) { if (!isNetworkError(e)) { st.drills = []; save(); } }
    }
  } finally { flushing = false; }
}

/** Bytes this site stores on the phone (all caches and saved data), if the browser says. */
export async function storageUsed() {
  try { const e = await navigator.storage.estimate(); return e.usage || 0; } catch (e) { return null; }
}
export async function clearAll() {
  for (const id of Object.keys(st.files)) await removeFile(id);
  st.sets = {}; save();
}
export const mb = (bytes) => (bytes == null ? '–' : bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB');
