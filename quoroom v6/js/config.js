// ===========================================================================
//  QuoRoom settings
// ===========================================================================
//  Leave both empty to run in DEMO mode: everything stays in this browser,
//  AI and email are simulated. Good for trying things with Live Server.
//
//  To use the real backend, paste your Supabase project's values here:
//    Supabase dashboard > Project Settings > API Keys
//      SUPABASE_URL  = the Project URL, e.g. https://abcdefgh.supabase.co
//      SUPABASE_KEY  = the "publishable" key (starts sb_publishable_) or the
//                      legacy "anon" key. Both are safe to put in a website.
//  NEVER put the secret / service_role key or your Claude API key here.
// ===========================================================================
export const SUPABASE_URL = 'https://mqyrbvkswgkotppuhded.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_VFK-HPglRo0vwQzDwqdZXg_EYOU6125';

// AI (Claude) reads uploaded files and writes questions. It needs paid API
// credit, so it is OFF for now: add questions with "Import questions" on the
// admin side instead. Turn on later with true (see SETUP.md step 3).
export const AI_ENABLED = false;

// Sign-in with a 6-digit email code needs an email sender (see SETUP.md step 4).
// Until then this is false: people sign up and sign in with email + password,
// and no email is sent. In Supabase, turn OFF "Confirm email" (Authentication >
// Sign In / Providers > Email) while this is false.
export const EMAIL_CODES = false;
