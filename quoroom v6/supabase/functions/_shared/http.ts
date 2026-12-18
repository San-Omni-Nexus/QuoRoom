// Small helpers shared by QuoRoom's server functions.
import { withSupabase } from 'npm:@supabase/server@1';
export { withSupabase };

export const json = (body: unknown, status = 200) => Response.json(body, { status });
export const fail = (message: string, status = 400) => Response.json({ error: message }, { status });

/** The caller's admin role ('owner' | 'editor' | 'reviewer') or null. Uses the caller's own permissions. */
// deno-lint-ignore no-explicit-any
export async function adminRole(ctx: any): Promise<string | null> {
  const { data } = await ctx.supabase.rpc('my_admin_role');
  return (data as string) ?? null;
}

/** Turn any thrown error into a JSON error the app can show. */
export function errorResponse(e: unknown) {
  console.error(e);
  const msg = e instanceof Error ? e.message : String(e);
  if (/credit balance|billing/i.test(msg)) return fail('The AI account has run out of credit. Top it up in the Claude Console.', 402);
  if (/api[_ -]?key|authentication/i.test(msg)) return fail('The AI key is missing or wrong. Set ANTHROPIC_API_KEY in Supabase secrets.', 500);
  if (/overloaded|rate/i.test(msg)) return fail('The AI service is busy. Try again in a minute.', 503);
  return fail(msg, 500);
}

/** Questions as Claude returns them. */
export const QUESTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['questions'],
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['question', 'options', 'answer_index', 'explanation', 'source'],
        properties: {
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          answer_index: { type: 'integer' },
          explanation: { type: 'string' },
          source: { type: 'string' },
        },
      },
    },
  },
};

export type DraftQ = { question: string; options: string[]; answer_index: number; explanation: string; source: string };

/** Drop anything malformed before it reaches the database. */
export function cleanQuestions(list: DraftQ[]): DraftQ[] {
  return (list ?? []).filter((q) =>
    q && typeof q.question === 'string' && q.question.trim().length > 3 &&
    Array.isArray(q.options) && q.options.length >= 2 && q.options.length <= 6 &&
    q.options.every((o) => typeof o === 'string' && o.trim()) &&
    Number.isInteger(q.answer_index) && q.answer_index >= 0 && q.answer_index < q.options.length);
}

/** Text of the files behind a topic, labelled with file names and pages, capped in size. */
// deno-lint-ignore no-explicit-any
export async function sourceText(db: any, materialIds: string[], maxChars = 500_000) {
  if (!materialIds.length) return { text: '', kinds: [] as string[] };
  const { data: mats } = await db.from('materials').select('id, name, kind').in('id', materialIds);
  const { data: chunks } = await db.from('material_chunks').select('material_id, start_page, text').in('material_id', materialIds).order('start_page');
  // Past questions first so they set the style, then slides, then reference material.
  const rank: Record<string, number> = { 'Past questions': 0, 'Slides': 1, 'Reference material': 2 };
  const ordered = (mats ?? []).sort((a: { kind: string }, b: { kind: string }) => rank[a.kind] - rank[b.kind]);
  let text = '';
  for (const m of ordered) {
    const body = (chunks ?? []).filter((c: { material_id: string }) => c.material_id === m.id).map((c: { text: string }) => c.text).join('\n');
    if (!body.trim()) continue;
    text += `\n\n===== FILE: ${m.name} (${m.kind}) =====\n${body}`;
    if (text.length > maxChars) { text = text.slice(0, maxChars) + '\n[...rest of the files cut for length]'; break; }
  }
  return { text: text.trim(), kinds: ordered.map((m: { kind: string }) => m.kind) };
}

export const QUESTION_RULES = `Rules for every question:
- Base it only on the source files given. Do not use outside facts.
- Exactly one option is correct. Wrong options must be plausible to a student who half-knows the topic.
- answer_index is the 0-based position of the correct option. Vary where the correct answer sits.
- explanation: one or two sentences saying why the answer is right, in plain words.
- source: the file name and page or slide number it came from, for example "Week 3 slides.pdf, slide 12".
- Write maths in plain text (e.g. V = IR, x^2, sqrt(2)). No LaTeX.
- Never repeat or closely reword a question from the "already in the bank" list.`;
