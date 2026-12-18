// Picks the backend: the real one (Supabase) when js/config.js is filled in,
// otherwise the in-browser demo. Both export the same functions.
import { SUPABASE_URL, SUPABASE_KEY, AI_ENABLED, EMAIL_CODES } from '../config.js';

const mod = SUPABASE_URL && SUPABASE_KEY ? await import('./supabase.js') : await import('./local.js');
const B = { ...mod, aiEnabled: !!AI_ENABLED, emailCodes: !!EMAIL_CODES };
export default B;
