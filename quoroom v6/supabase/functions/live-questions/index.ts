// live-questions: a student has used up the approved questions for a topic,
// so Claude writes fresh ones on the spot. They are saved as "live" for that
// student only, not reviewed, and the student can report them.
// Body: { topic_id, count (1-10) }
import { withSupabase, json, fail, errorResponse, QUESTION_SCHEMA, QUESTION_RULES, cleanQuestions, sourceText, DraftQ } from '../_shared/http.ts';
import { askJSON } from '../_shared/claude.ts';

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    try {
      const uid = ctx.userClaims?.id;
      if (!uid) return fail('Sign in first.', 401);
      const db = ctx.supabaseAdmin;
      const { topic_id, count } = await req.json();
      const n = Math.max(1, Math.min(10, +count || 10));

      // Only students with a profile, and a daily limit per student to keep costs down.
      const { data: prof } = await db.from('profiles').select('id').eq('id', uid).maybeSingle();
      if (!prof) return fail('Finish signing up first.', 403);
      const { data: settings } = await db.from('settings').select('daily_live_cap').eq('id', 1).single();
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const { count: today } = await db.from('questions').select('id', { count: 'exact', head: true }).eq('created_for', uid).gte('created_at', since);
      if ((today ?? 0) + n > (settings?.daily_live_cap ?? 200)) return json({ error: 'daily_limit' }, 429);

      const { data: topic } = await db.from('topics').select('id, name, position, course_id, courses(name)').eq('id', topic_id).single();
      if (!topic) return fail('Topic not found.', 404);
      const ids = ((await db.from('material_topics').select('material_id').eq('topic_id', topic_id)).data ?? []).map((r: { material_id: string }) => r.material_id);
      const src = await sourceText(db, ids, 300_000);
      if (!src.text) return json({ error: 'no_material' }, 409);

      // Avoid repeating what this topic already has.
      const { data: existing } = await db.from('questions').select('question').eq('topic_id', topic_id).neq('state', 'removed').order('created_at', { ascending: false }).limit(150);
      const bank = (existing ?? []).map((q: { question: string }) => '- ' + q.question).join('\n') || '(none yet)';

      const out = await askJSON<{ questions: DraftQ[] }>({
        system: 'You write practice exam questions for KNUST university students in Ghana. You are accurate and you only use the source material given.',
        effort: 'low',
        maxTokens: 16000,
        schema: QUESTION_SCHEMA,
        content: [
          { type: 'text', text: 'SOURCE FILES\n' + src.text, cache_control: { type: 'ephemeral' } },
          {
            type: 'text',
            text: `Course: ${(topic as { courses?: { name?: string } }).courses?.name ?? ''}
Topic ${topic.position}: ${topic.name}

Write ${n} new multiple choice questions (4 options each) on this topic only, at a mix of difficulty.

${QUESTION_RULES}

Already in the bank for this topic:
${bank}`,
          },
        ],
      });

      const qs = cleanQuestions(out.questions).slice(0, n);
      if (!qs.length) return fail('Could not write questions right now. Try again.');
      const rows = qs.map((q) => ({
        course_id: topic.course_id, topic_id, question: q.question.trim(), options: q.options.map((o) => o.trim()),
        answer: q.answer_index, explanation: q.explanation ?? '', source: 'Live question · ' + (q.source ?? ''),
        state: 'live', is_live: true, created_for: uid,
      }));
      const { error } = await db.from('questions').insert(rows);
      if (error) throw error;
      return json({ inserted: rows.length });
    } catch (e) {
      return errorResponse(e);
    }
  }),
};
