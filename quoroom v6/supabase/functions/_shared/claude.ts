// Shared Claude helper for QuoRoom's server functions.
// The API key lives only here, as the Supabase secret ANTHROPIC_API_KEY.
import Anthropic from 'npm:@anthropic-ai/sdk@1.17.0';

const client = new Anthropic(); // reads ANTHROPIC_API_KEY from the function's secrets

// Change with:  supabase secrets set CLAUDE_MODEL=<model id>
export const MODEL = Deno.env.get('CLAUDE_MODEL') ?? 'claude-opus-5-5';

type Effort = 'low' | 'medium' | 'high';

/** Ask Claude for JSON that matches `schema`. Throws a readable error if it can't. */
export async function askJSON<T>(opts: {
  system: string;
  content: Anthropic.Beta.Messages.BetaContentBlockParam[];
  schema: Record<string, unknown>;
  effort?: Effort;
  maxTokens?: number;
}): Promise<T> {
  const msg = await client.beta.messages
    .stream({
      model: MODEL,
      max_tokens: opts.maxTokens ?? 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: opts.effort ?? 'medium', format: { type: 'json_schema', schema: opts.schema } },
      system: opts.system,
      messages: [{ role: 'user', content: opts.content }],
    })
    .finalMessage();

  if (msg.stop_reason === 'refusal') throw new Error('Claude declined to work on this file.');
  if (msg.stop_reason === 'max_tokens') throw new Error('The answer was too long and got cut off. Try fewer pages or fewer questions at a time.');
  const block = msg.content.find((b) => b.type === 'text');
  if (!block || block.type !== 'text') throw new Error('Claude returned no answer.');
  return JSON.parse(block.text) as T;
}

/** A file sent from the browser as base64, as a content block Claude can read. */
export function fileBlock(mediaType: string, data: string): Anthropic.Beta.Messages.BetaContentBlockParam {
  if (mediaType === 'application/pdf') {
    return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } };
  }
  const ok = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
  if (!ok.includes(mediaType)) throw new Error('Unsupported file type: ' + mediaType);
  return { type: 'image', source: { type: 'base64', media_type: mediaType as 'image/png', data } };
}
