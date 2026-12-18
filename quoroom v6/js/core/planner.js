// CWA Planner: works backwards from a target CWA using credit hours.

export const TARGETS = [
  { id: 'first', name: 'First Class', min: 70, range: '70 and above' },
  { id: 'upper', name: '2nd Class Upper', min: 60, range: '60 to 69.99' },
  { id: 'lower', name: '2nd Class Lower', min: 50, range: '50 to 59.99' },
  { id: 'pass', name: 'Pass', min: 40, range: '40 to 49.99' }
];

/**
 * Average needed over the remaining credits.
 * target: CWA aimed for; prior: CWA so far (null in the first semester);
 * priorCr: credits already in it; nextCr: credits still to come.
 */
export function neededAverage(target, prior, priorCr, nextCr) {
  const pc = prior == null || !(priorCr > 0) ? 0 : priorCr;
  if (!(nextCr > 0)) return null;
  return (target * (pc + nextCr) - (pc ? prior * pc : 0)) / nextCr;
}

/** Best CWA still reachable if every remaining course scores 100. */
export function bestReachable(prior, priorCr, nextCr) {
  const pc = prior == null || !(priorCr > 0) ? 0 : priorCr;
  return (pc * (prior || 0) + 100 * nextCr) / (pc + nextCr);
}

/**
 * Per-course targets for this semester. courses: [{id, cr, score (quiz best or null)}].
 * locks: {courseId: score} set by the student. Returns {targets: {id: score}, planned, ok}.
 * Strong courses carry a little more, weak ones a little less, and the
 * credit-weighted total still reaches `need`.
 */
export function splitTargets(courses, need, locks = {}) {
  const list = courses.filter((c) => c.cr > 0);
  const total = list.reduce((s, c) => s + c.cr, 0);
  if (!total || need == null) return { targets: {}, planned: null, ok: false };
  const free = list.filter((c) => locks[c.id] == null);
  const lockedSum = list.filter((c) => locks[c.id] != null).reduce((s, c) => s + c.cr * locks[c.id], 0);
  const freeCr = free.reduce((s, c) => s + c.cr, 0);
  const t = {};
  list.forEach((c) => { if (locks[c.id] != null) t[c.id] = locks[c.id]; });
  if (freeCr) {
    const want = (need * total - lockedSum) / freeCr; // average the free courses need
    const scored = free.filter((c) => c.score != null);
    const mean = scored.length ? scored.reduce((s, c) => s + c.score, 0) / scored.length : 0;
    // Start from the average, nudged by how strong each course is (half the gap, at most 8 points).
    let raw = free.map((c) => ({ c, v: want + (c.score == null ? 0 : Math.max(-8, Math.min(8, (c.score - mean) / 2))) }));
    // Re-centre so the credit-weighted average equals want, keeping inside 0..100.
    for (let k = 0; k < 6; k++) {
      const avg = raw.reduce((s, x) => s + x.c.cr * x.v, 0) / freeCr;
      raw = raw.map((x) => ({ c: x.c, v: Math.max(0, Math.min(100, x.v + (want - avg))) }));
    }
    raw.forEach((x) => { t[x.c.id] = Math.ceil(x.v); });
  }
  const planned = list.reduce((s, c) => s + c.cr * t[c.id], 0) / total;
  const ok = list.every((c) => t[c.id] <= 100) && planned >= need - 0.005;
  return { targets: t, planned, ok };
}

/** Class name for a CWA. */
export function classFor(cwa) {
  const t = TARGETS.find((x) => cwa >= x.min);
  return t ? t.name : 'Fail';
}
