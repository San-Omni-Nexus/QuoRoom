// Tiny rendering helpers: safe HTML templates and event delegation.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s));

function part(v) {
  if (v == null) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(part).join('');
  return esc(v);
}

/** Tagged template: interpolated values are escaped unless they are html`` results or raw(). */
export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += part(vals[i]) + strings[i + 1];
  return new Raw(out);
}

export const when = (cond, fn) => (cond ? fn() : '');

/**
 * Wire up delegated events on a root element.
 *   data-click="action"            -> actions.action(el, event)
 *   data-submit="action"           -> forms; default is prevented
 *   data-change="action"           -> selects, checkboxes, files
 *   data-bind="key"                -> stores the input's value in state[key] without re-rendering
 */
export function delegate(root, actions, state) {
  root.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-click]');
    if (!el || !root.contains(el) || el.disabled) return;
    const fn = actions[el.dataset.click];
    if (fn) { ev.preventDefault(); fn(el, ev); }
  });
  root.addEventListener('submit', (ev) => {
    const el = ev.target.closest('[data-submit]');
    if (!el) return;
    ev.preventDefault();
    const fn = actions[el.dataset.submit];
    if (fn) fn(el, ev);
  });
  root.addEventListener('input', (ev) => {
    const el = ev.target;
    if (el.dataset && el.dataset.bind) state()[el.dataset.bind] = el.type === 'checkbox' ? el.checked : el.value;
  });
  root.addEventListener('change', (ev) => {
    const el = ev.target;
    if (el.dataset && el.dataset.bind) state()[el.dataset.bind] = el.type === 'checkbox' ? el.checked : el.value;
    const t = el.closest('[data-change]');
    if (t && actions[t.dataset.change]) actions[t.dataset.change](t, ev);
  });
}

export const sel = (cur, val) => (String(cur) === String(val) ? ' selected' : '');

/** Small inline SVG icon set (stroke icons, decorative). */
const P = {
  back: '<path d="M15 18l-6-6 6-6"></path>',
  chevron: '<path d="M9 6l6 6-6 6"></path>',
  check: '<path d="M5 12l5 5 9-10"></path>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="M3 7l9 6 9-6"></path>',
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"></path>',
  slides: '<rect x="3" y="4" width="18" height="13" rx="2"></rect><path d="M8 21h8M12 17v4"></path>',
  quiz: '<path d="M9 11l2 2 4-4"></path><rect x="4" y="3" width="16" height="18" rx="2"></rect>',
  chart: '<path d="M3 20h18"></path><path d="M6 16l4-5 4 3 5-7"></path>',
  clock: '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M3 10h18M8 3v4M16 3v4"></path>',
  file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"></path><path d="M14 3v5h5"></path>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path>',
  flag: '<path d="M5 21V4h11l-1.5 4L16 12H5"></path>',
  share: '<path d="M12 3v12"></path><path d="M8 7l4-4 4 4"></path><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"></path>',
  plusbox: '<rect x="3" y="3" width="18" height="18" rx="4"></rect><path d="M12 8v8M8 12h8"></path>',
  download: '<path d="M12 4v11"></path><path d="M7 10l5 5 5-5"></path><path d="M5 20h14"></path>',
  up: '<path d="M6 15l6-6 6 6"></path>',
  down: '<path d="M6 9l6 6 6-6"></path>',
  x: '<path d="M6 6l12 12M18 6L6 18"></path>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"></path>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"></path>',
  book: '<path d="M4 4h10a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4z"></path><path d="M8 9h6M8 13h4"></path>',
  users: '<circle cx="9" cy="8" r="3.5"></circle><path d="M2.5 20a6.5 6.5 0 0 1 13 0"></path><circle cx="17" cy="9" r="2.5"></circle><path d="M16 14.5a5 5 0 0 1 5.5 5"></path>',
  medal: '<circle cx="12" cy="15" r="6"></circle><path d="M8 3l4 6 4-6"></path><path d="M12 12.5l1 2 2 .3-1.5 1.4.4 2-1.9-1-1.9 1 .4-2L9 14.8l2-.3z"></path>',
  flame: '<path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-5 1-8z"></path>',
  repeat: '<path d="M17 2l4 4-4 4"></path><path d="M3 11V9a3 3 0 0 1 3-3h15"></path><path d="M7 22l-4-4 4-4"></path><path d="M21 13v2a3 3 0 0 1-3 3H3"></path>',
  send: '<path d="M22 2L11 13"></path><path d="M22 2l-7 20-4-9-9-4z"></path>',
  wifi: '<path d="M2 9a15 15 0 0 1 20 0"></path><path d="M5 12.5a10 10 0 0 1 14 0"></path><path d="M8.5 16a5 5 0 0 1 7 0"></path><path d="M3 3l18 18"></path>',
  leaf: '<path d="M5 19c0-9 6-14 15-14 0 9-5 15-14 15"></path><path d="M5 19l7-7"></path>',
  target: '<circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="5"></circle><circle cx="12" cy="12" r="1"></circle>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"></path>',
  mute: '<path d="M11 5L6 9H2v6h4l5 4z"></path><path d="M23 9l-6 6M17 9l6 6"></path>',
  more: '<circle cx="5" cy="12" r="1.5"></circle><circle cx="12" cy="12" r="1.5"></circle><circle cx="19" cy="12" r="1.5"></circle>',
  trend: '<path d="M4 17l6-6 4 4 7-7"></path><path d="M15 8h6v6"></path>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"></rect><path d="M5 15V5a2 2 0 0 1 2-2h8"></path>',
  saved: '<path d="M12 4v11"></path><path d="M7 10l5 5 5-5"></path><path d="M5 20h14"></path><circle cx="19" cy="5" r="3" fill="currentColor" stroke="none"></circle>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><path d="M16 17l5-5-5-5M21 12H9"></path>'
};
export function icon(name, size = 20, extra = '') {
  return raw(`<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${P[name] || ''}</svg>`);
}
