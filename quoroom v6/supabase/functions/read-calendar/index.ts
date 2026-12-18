// read-calendar: read dates out of an uploaded academic calendar (PDF or photo)
// and save them as draft events for an admin to confirm.
// Body: { media_type, data }
import { withSupabase, json, fail, adminRole, errorResponse } from '../_shared/http.ts';
import { askJSON, fileBlock } from '../_shared/claude.ts';

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['events'],
  properties: {
    events: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['date', 'title', 'type'],
        properties: {
          date: { type: 'string', description: 'YYYY-MM-DD' },
          title: { type: 'string' },
          type: { type: 'string', enum: ['Semester', 'Exams', 'Holiday', 'Deadline'] },
        },
      },
    },
  },
};

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    try {
      const role = await adminRole(ctx);
      if (role !== 'owner' && role !== 'editor') return fail('Only owners and content editors can change the calendar.', 403);
      const { media_type, data } = await req.json();
      if (!data || !media_type) return fail('Missing file.');

      const out = await askJSON<{ events: { date: string; title: string; type: string }[] }>({
        system: 'You read university academic calendars accurately. Never guess a date that is not in the document.',
        effort: 'low',
        maxTokens: 16000,
        schema: SCHEMA,
        content: [
          fileBlock(media_type, data),
          {
            type: 'text',
            text: `List every dated item in this academic calendar.
- For a range (e.g. exams 14 to 25 December) give one event on the start date and put the range in the title.
- Use type "Semester" for semester or lecture start/end items. Write the title like "First semester lectures begin" or "Second semester lectures begin" so the app can tell which semester it is.
- "Exams" for exams, "Holiday" for holidays and breaks, "Deadline" for registration, fees and other deadlines.
- Dates as YYYY-MM-DD.`,
          },
        ],
      });

      const rows = (out.events ?? [])
        .filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.title?.trim())
        .map((e) => ({ date: e.date, title: e.title.trim(), type: ['Semester', 'Exams', 'Holiday', 'Deadline'].includes(e.type) ? e.type : 'Deadline', aud: 'All students', draft: true }));
      if (!rows.length) return fail('No dates found in that file.');
      const { data: saved, error } = await ctx.supabaseAdmin.from('events').insert(rows).select();
      if (error) throw error;
      return json({ events: saved });
    } catch (e) {
      return errorResponse(e);
    }
  }),
};
