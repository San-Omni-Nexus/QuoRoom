// process-material: read the text out of part of an uploaded file.
// The admin page splits PDFs into small page ranges in the browser and sends
// each range here (base64). Claude reads it, including scans and photos, and
// the text is saved in material_chunks for question writing.
// Body: { material_id, start_page, end_page, media_type, data }
import { withSupabase, json, fail, adminRole, errorResponse } from '../_shared/http.ts';
import { askJSON, fileBlock } from '../_shared/claude.ts';

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['pages'],
  properties: {
    pages: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['page', 'text', 'unclear'],
        properties: { page: { type: 'integer' }, text: { type: 'string' }, unclear: { type: 'boolean' } },
      },
    },
  },
};

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    try {
      const role = await adminRole(ctx);
      if (role !== 'owner' && role !== 'editor') return fail('Only owners and content editors can upload files.', 403);
      const { material_id, start_page, end_page, media_type, data } = await req.json();
      if (!material_id || !data || !media_type) return fail('Missing file data.');
      const start = Math.max(1, +start_page || 1);
      const end = Math.max(start, +end_page || start);

      const { data: mat } = await ctx.supabaseAdmin.from('materials').select('id, name, kind').eq('id', material_id).single();
      if (!mat) return fail('That file no longer exists.', 404);

      const out = await askJSON<{ pages: { page: number; text: string; unclear: boolean }[] }>({
        system: 'You transcribe university lecture material for a study app. Be faithful and complete. Never invent text.',
        effort: 'low',
        maxTokens: 32000,
        schema: SCHEMA,
        content: [
          fileBlock(media_type, data),
          {
            type: 'text',
            text: `This is "${mat.name}" (${mat.kind}), pages ${start} to ${end}.
For each page, give all of its text in reading order as plain text. Keep headings, bullet points and numbering.
Write formulas in plain text (V = IR, x^2). Describe any diagram, graph or table briefly in [square brackets] with the values it shows.
For past question papers keep each question with its options and number.
page is the real page number (the first page here is page ${start}).
Set unclear to true for a page you could not read with confidence (blurry, cut off, handwriting you are unsure of).`,
          },
        ],
      });

      const pages = (out.pages ?? []).filter((p) => p && typeof p.text === 'string');
      const text = pages.map((p) => `--- Page ${p.page} ---\n${p.text}`).join('\n\n');
      const unclear = pages.filter((p) => p.unclear).map((p) => p.page);
      const { error } = await ctx.supabaseAdmin.from('material_chunks')
        .upsert({ material_id, start_page: start, end_page: end, text, unclear });
      if (error) throw error;
      return json({ pages: pages.length, unclear });
    } catch (e) {
      return errorResponse(e);
    }
  }),
};
