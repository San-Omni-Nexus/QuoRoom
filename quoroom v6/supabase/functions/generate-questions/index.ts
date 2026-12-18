// generate-questions: admin asks Claude for new draft questions on one topic.
// Drafts are saved as "pending" and wait in the review queue.
// Body: { topic_id, count (1-10), style, difficulty, material_ids: [] }
import { withSupabase, json, fail, adminRole, errorResponse, QUESTION_SCHEMA, QUESTION_RULES, cleanQuestions, sourceText, DraftQ } from '../_shared/http.ts';
import { askJSON } from '../_shared/claude.ts';

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    try {
      if (!(await adminRole(ctx))) return fail('Admins only.', 403);
      const { topic_id, count, style, difficulty, material_ids } = await req.json();
      const n = Math.max(1, Math.min(10, +count || 10));
      const db = ctx.supabaseAdmin;

      const { data: topic } = await db.from('topics').select('id, name, position, course_id, courses(name)').eq('id', topic_id).single();
      if (!topic) return fail('Topic not found.', 404);
      const ids: string[] = Array.isArray(material_ids) && material_ids.length ? material_ids
        : ((await db.from('material_topics').select('material_id').eq('topic_id', topic_id)).data ?? []).map((r: { material_id: string }) => r.material_id);
      const src = await sourceText(db, ids);
      if (!src.text) return fail('None of the files for this topic have readable text yet. Wait for them to finish reading, or upload slides first.');

      const { data: existing } = await db.from('questions').select('question').eq('topic_id', topic_id).neq('state', 'removed').order('created_at', { ascending: false }).limit(200);
      const bank = (existing ?? []).map((q: { question: string }) => '- ' + q.question).join('\n') || '(none yet)';

      const out = await askJSON<{ questions: DraftQ[] }>({
        system: 'You write practice exam questions for KNUST university students in Ghana. You are accurate and you only use the source material given.',
        effort: 'medium',
        maxTokens: 24000,
        schema: QUESTION_SCHEMA,
        content: [
          // The files come first and are cached, so repeat requests for the same topic cost less.
          { type: 'text', text: 'SOURCE FILES\n' + src.text, cache_control: { type: 'ephemeral' } },
          {
            type: 'text',
            text: `Course: ${(topic as { courses?: { name?: string } }).courses?.name ?? ''}
Topic ${topic.position}: ${topic.name}

Write ${n} new questions on this topic only.
Style: ${style || 'Multiple choice, 4 options'}. (For true/false questions use exactly the options ["True", "False"].)
Difficulty: ${difficulty || 'Mixed'}.
If past questions are in the files, match their level and style.

${QUESTION_RULES}

Already in the bank for this topic:
${bank}`,
          },
        ],
      });

      const qs = cleanQuestions(out.questions).slice(0, n);
      if (!qs.length) return fail('Claude did not return usable questions. Try again.');
      const rows = qs.map((q) => ({
        course_id: topic.course_id, topic_id, question: q.question.trim(), options: q.options.map((o) => o.trim()),
        answer: q.answer_index, explanation: q.explanation ?? '', source: q.source ?? '', state: 'pending', created_by: ctx.userClaims?.id,
      }));
      const { error } = await db.from('questions').insert(rows);
      if (error) throw error;
      return json({ inserted: rows.length });
    } catch (e) {
      return errorResponse(e);
    }
  }),
};
