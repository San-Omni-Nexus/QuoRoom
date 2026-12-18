// Badges: what each one is for, and how it looks (a metal medal on a ribbon,
// drawn as SVG with gradients so it reads as a real, shiny medal).

const METALS = {
  bronze:   { hi: '#FBD9B5', mid: '#D08A4E', lo: '#7A3F14', edge: '#5C2E0C', ink: '#5C2E0C' },
  silver:   { hi: '#FFFFFF', mid: '#C9D1DB', lo: '#6B7684', edge: '#4B5563', ink: '#374151' },
  gold:     { hi: '#FFF6C7', mid: '#F2BE2E', lo: '#A76B05', edge: '#7C4A03', ink: '#7C4A03' },
  platinum: { hi: '#FFFFFF', mid: '#DCE7F2', lo: '#7F93AA', edge: '#52657B', ink: '#334155' }
};

// Emblems on a 24 x 24 grid.
const EMBLEMS = {
  star: 'M12 2.2l2.95 6.1 6.7.85-4.9 4.6 1.25 6.65L12 17.15 5.99 20.4l1.25-6.65-4.9-4.6 6.7-.85z',
  bolt: 'M13.5 1.8L4.6 13.6h6.3l-1.3 8.6 9.6-12.6h-6.6z',
  up: 'M12 2.5l7.8 8.6h-4.6V21H8.8v-9.9H4.2z',
  comeback: 'M12 4.5a7.5 7.5 0 1 1-7.1 9.9h3.3A4.4 4.4 0 1 0 12 7.6v3.2L6.8 6.1 12 1.4z',
  flame: 'M12.4 1.8c1.2 3.6 6.4 6.1 6.4 11.6a6.8 6.8 0 0 1-13.6.2c0-3.3 1.8-5.4 3.3-7 .1 2.4 1.2 3.9 2.6 4.2-.6-3.3-.2-6.3 1.3-9z',
  book: 'M3.5 4.5h7a3 3 0 0 1 1.5.4 3 3 0 0 1 1.5-.4h7v14.5h-7.2a1.8 1.8 0 0 0-1.3.6 1.8 1.8 0 0 0-1.3-.6H3.5z',
  crown: 'M2.8 7.5l5 4.2L12 4.2l4.2 7.5 5-4.2-2 11.8H4.8z',
  trophy: 'M7 2.8h10v2.6h3.4a3.6 3.6 0 0 1-3.7 5.5 5.6 5.6 0 0 1-3.6 3.2v2.8h3.4v3.3H7.5v-3.3h3.4v-2.8a5.6 5.6 0 0 1-3.6-3.2 3.6 3.6 0 0 1-3.7-5.5H7z'
};

// id -> look and wording. Repeatable badges show a count (x4).
export const BADGES = {
  bronze:   { name: 'Bronze', how: 'Score 70% or more on a quiz of 20+ questions.', metal: 'bronze', emblem: 'star', ribbon: ['#B45309', '#FDBA74'], group: 'Scores' },
  silver:   { name: 'Silver', how: 'Score 80% or more on a quiz of 20+ questions.', metal: 'silver', emblem: 'star', ribbon: ['#334155', '#CBD5E1'], group: 'Scores' },
  gold:     { name: 'Gold', how: 'Score 90% or more on a quiz of 20+ questions.', metal: 'gold', emblem: 'star', ribbon: ['#1D4ED8', '#FACC15'], group: 'Scores' },
  perfect:  { name: 'Perfect', how: 'Score 100% on a quiz of 20+ questions.', metal: 'gold', emblem: 'star', label: '100', ribbon: ['#7C3AED', '#FACC15'], group: 'Scores' },
  quick:    { name: 'Quick', how: 'Timed quiz: 70%+ in half the time or less.', metal: 'silver', emblem: 'bolt', enamel: ['#60A5FA', '#1D4ED8'], ribbon: ['#1E3A8A', '#93C5FD'], group: 'Speed' },
  lightning:{ name: 'Lightning', how: 'Timed quiz: 70%+ in a third of the time or less.', metal: 'gold', emblem: 'bolt', enamel: ['#3B82F6', '#1E3A8A'], ribbon: ['#0B0D10', '#FACC15'], group: 'Speed' },
  climber:  { name: 'Climber', how: '10+ points better than your last try on the same topic.', metal: 'silver', emblem: 'up', enamel: ['#4ADE80', '#15803D'], ribbon: ['#166534', '#86EFAC'], group: 'Improvement' },
  comeback: { name: 'Comeback', how: 'From under 50% to 70% or more on the same topic.', metal: 'gold', emblem: 'comeback', enamel: ['#A78BFA', '#6D28D9'], ribbon: ['#4C1D95', '#C4B5FD'], group: 'Improvement' },
  streak3:  { name: '3-day streak', how: 'Practise 3 days in a row.', metal: 'bronze', emblem: 'flame', enamel: ['#FB923C', '#C2410C'], label: '3', ribbon: ['#9A3412', '#FDBA74'], group: 'Streaks' },
  streak7:  { name: '7-day streak', how: 'Practise 7 days in a row.', metal: 'silver', emblem: 'flame', enamel: ['#FB923C', '#C2410C'], label: '7', ribbon: ['#9A3412', '#FED7AA'], group: 'Streaks' },
  streak14: { name: '14-day streak', how: 'Practise 14 days in a row.', metal: 'gold', emblem: 'flame', enamel: ['#F97316', '#B91C1C'], label: '14', ribbon: ['#991B1B', '#FDE68A'], group: 'Streaks' },
  streak30: { name: '30-day streak', how: 'Practise 30 days in a row.', metal: 'gold', emblem: 'flame', enamel: ['#EF4444', '#7F1D1D'], label: '30', ribbon: ['#7F1D1D', '#FACC15'], group: 'Streaks' },
  streak100:{ name: '100-day streak', how: 'Practise 100 days in a row.', metal: 'platinum', emblem: 'flame', enamel: ['#F43F5E', '#881337'], label: '100', ribbon: ['#0B0D10', '#E2E8F0'], group: 'Streaks' },
  master:   { name: 'Course master', how: 'Best score 80%+ on every topic of a course.', metal: 'gold', emblem: 'crown', enamel: ['#1E40AF', '#0B1B4D'], ribbon: ['#0B1B4D', '#FACC15'], group: 'Big goals' },
  slayer:   { name: 'Mistake slayer', how: 'Master 25 questions in your Mistake Notebook.', metal: 'silver', emblem: 'book', enamel: ['#2DD4BF', '#0F766E'], ribbon: ['#115E59', '#99F6E4'], group: 'Big goals' },
  champ:    { name: 'Room champ', how: 'Win a live quiz with 4 or more players.', metal: 'gold', emblem: 'trophy', enamel: ['#F87171', '#991B1B'], ribbon: ['#991B1B', '#FDE68A'], group: 'Big goals' }
};
export const BADGE_ORDER = Object.keys(BADGES);

/** Turn the server's badge rows into one entry per badge id ("master:<course>" rows count as Course master). */
export function shelf(rows) {
  const got = {};
  (rows || []).forEach((r) => {
    const id = String(r.id).startsWith('master:') ? 'master' : r.id;
    if (!BADGES[id]) return;
    const g = got[id] || (got[id] = { id, count: 0, first: r.first, last: r.last });
    g.count += r.count || 1;
    if (r.first && (!g.first || r.first < g.first)) g.first = r.first;
    if (r.last && (!g.last || r.last > g.last)) g.last = r.last;
  });
  return got;
}

let seq = 0;
/**
 * A medal as an SVG string. opts.locked greys it out; opts.label overrides the number.
 * Decorative: pass a title through the surrounding element for screen readers.
 */
export function medalSvg(id, size = 64, opts = {}) {
  const b = BADGES[id] || BADGES.bronze;
  const m = METALS[b.metal];
  const k = 'md' + (++seq);
  const label = opts.label != null ? opts.label : b.label;
  const [r1, r2] = b.ribbon;
  const enamel = b.enamel;
  const em = EMBLEMS[b.emblem];
  // Emblem: 24-grid scaled into the medal face (centre 50,80).
  const es = label ? 1.35 : 1.75;
  const ex = 50 - 12 * es, ey = (label ? 70 : 80) - 12 * es;
  const emblemTf = `translate(${ex} ${ey}) scale(${es})`;
  const ink = enamel ? '#FFFFFF' : m.ink;
  return `<svg class="medal${opts.locked ? ' locked' : ''}" width="${size}" height="${Math.round(size * 1.2)}" viewBox="0 0 100 120" aria-hidden="true">
<defs>
<linearGradient id="${k}r1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${r1}"/><stop offset=".55" stop-color="${r1}"/><stop offset=".56" stop-color="${r2}"/><stop offset=".7" stop-color="${r2}"/><stop offset=".71" stop-color="${r1}"/></linearGradient>
<linearGradient id="${k}r2" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="${r1}"/><stop offset=".55" stop-color="${r1}"/><stop offset=".56" stop-color="${r2}"/><stop offset=".7" stop-color="${r2}"/><stop offset=".71" stop-color="${r1}"/></linearGradient>
<linearGradient id="${k}fold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></linearGradient>
<radialGradient id="${k}face" cx=".36" cy=".3" r=".85"><stop offset="0" stop-color="${m.hi}"/><stop offset=".45" stop-color="${m.mid}"/><stop offset="1" stop-color="${m.lo}"/></radialGradient>
<linearGradient id="${k}rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${m.hi}"/><stop offset=".5" stop-color="${m.mid}"/><stop offset="1" stop-color="${m.edge}"/></linearGradient>
<linearGradient id="${k}bevel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${m.edge}"/><stop offset=".5" stop-color="${m.mid}"/><stop offset="1" stop-color="${m.hi}"/></linearGradient>
${enamel ? `<radialGradient id="${k}en" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="${enamel[0]}"/><stop offset="1" stop-color="${enamel[1]}"/></radialGradient>` : ''}
<linearGradient id="${k}em" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${enamel ? '#FFFFFF' : m.hi}"/><stop offset="1" stop-color="${enamel ? m.mid : m.lo}"/></linearGradient>
<linearGradient id="${k}shine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<clipPath id="${k}clip"><circle cx="50" cy="80" r="33"/></clipPath>
<filter id="${k}sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="2.5" stdDeviation="2.2" flood-color="#000" flood-opacity=".35"/></filter>
</defs>
<path d="M18 0h24l16 50H34z" fill="url(#${k}r1)"/><path d="M18 0h24l16 50H34z" fill="url(#${k}fold)"/>
<path d="M82 0H58L42 50h24z" fill="url(#${k}r2)"/><path d="M82 0H58L42 50h24z" fill="url(#${k}fold)"/>
<rect x="42" y="44" width="16" height="9" rx="3" fill="url(#${k}rim)" stroke="${m.edge}" stroke-width=".8"/>
<g filter="url(#${k}sh)">
<circle cx="50" cy="80" r="33" fill="url(#${k}rim)"/>
<circle cx="50" cy="80" r="29.5" fill="url(#${k}bevel)"/>
<circle cx="50" cy="80" r="27" fill="${enamel ? `url(#${k}en)` : `url(#${k}face)`}"/>
${enamel ? `<circle cx="50" cy="80" r="27" fill="none" stroke="${m.edge}" stroke-opacity=".5" stroke-width="1"/>` : ''}
<path d="${em}" transform="${emblemTf} translate(.35 .7)" fill="#000" opacity="${enamel ? '.3' : '.45'}"/>
<path d="${em}" transform="${emblemTf}" fill="url(#${k}em)" stroke="${enamel ? 'rgba(255,255,255,.55)' : m.edge}" stroke-width="${((enamel ? 0.9 : 1.4) / es).toFixed(2)}" stroke-linejoin="round"/>
${label ? `<text x="50" y="${label.length > 2 ? 100 : 101}" text-anchor="middle" font-family="'Space Grotesk',Inter,sans-serif" font-weight="700" font-size="${label.length > 2 ? 11.5 : 14}" fill="${ink}" stroke="${enamel ? 'rgba(0,0,0,.25)' : 'rgba(255,255,255,.35)'}" stroke-width=".5">${label}</text>` : ''}
<g clip-path="url(#${k}clip)"><ellipse cx="38" cy="62" rx="30" ry="17" transform="rotate(-25 38 62)" fill="url(#${k}shine)" opacity=".8"/></g>
</g>
</svg>`;
}
