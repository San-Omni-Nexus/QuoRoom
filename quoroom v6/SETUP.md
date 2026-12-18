# QuoRoom: going live

QuoRoom works in two modes:

* **Demo mode.** `js/config.js` is empty, so everything stays in the browser. Use this with VS Code Live Server.
* **Live mode.** `js/config.js` has your Supabase details, which gives you real accounts, a shared database, file uploads and Claude writing the questions.

Follow the steps in order. Each step happens in a website dashboard, except step 5.

> **Already live with v5? Updating to v6 takes two steps, in this order:**
> 1. Supabase: **SQL Editor > New query**, paste all of `supabase/v6-features.sql`, click **Run**. It should say "Success". It only adds things (Mistake Notebook, badges and streaks, CWA plans, Study Rooms, live quizzes, "Want to try too?" links). Your courses, files, questions and scores stay as they are. Do **not** run the main schema again. Running it twice does no harm. It also includes the rule that lets students see **Reference material and Past questions**, so you don't need `student-references.sql` separately.
> 2. Cloudflare: upload the **quoroom v6** folder as a new version of your Worker (quoroom.spirix.workers.dev), **without the `supabase` folder** (its `.ts` files block the uploader). Tell students to close and reopen the app once.
>
> If you deploy before running the SQL, the site still opens, but the Notebook, badges and Study Rooms stay empty until the SQL runs.
>
> **Study Rooms and the free plan:** chat uses Supabase Realtime only while a room is open (and not at all in Data-light mode, which refreshes every 20 seconds instead). The free plan allows about 200 people connected at once and 2 million messages a month, which is plenty to start. Chat messages are deleted automatically after 30 days, and students are told this in every room.
>
> (Coming from v4? Run `supabase/v5-fill-in.sql` first, then the v6 file.)

## 1. Create the Supabase project

1. Go to supabase.com, click **New project**, name it `quoroom` and pick the region closest to Ghana (e.g. EU West). Save the database password somewhere safe.
2. When it's ready, open **SQL Editor > New query**. Paste all of `supabase/migrations/20261207000000_quoroom.sql` and click **Run**. It should say "Success".
3. Make another new query. Paste `supabase/seed.sql` (the colleges and programmes) and run it.
4. Make another new query and run `supabase/v5-fill-in.sql` (fill-in and case study questions, the test timer, and course-rep permissions). Then run `supabase/v6-features.sql` the same way (Notebook, badges, Study Rooms, challenge links, reference material for students).
5. Optional: run `supabase/demo-content.sql` to add a sample course (Circuit Theory, Computer Engineering Year 2) with 14 questions, so you can try a quiz straight away.
6. Make yourself the owner. Run this, with your own email:
   ```sql
   insert into admin_invites (email, role) values ('your-email@example.com', 'owner');
   ```

## 2. Connect the website to Supabase

1. In Supabase, open **Project Settings > API Keys**. Copy the **Project URL** and the **publishable** key (it starts `sb_publishable_`). If you only see a legacy "anon" key, use that.
2. Open `js/config.js` and paste them:
   ```js
   export const SUPABASE_URL = 'https://xxxx.supabase.co';
   export const SUPABASE_KEY = 'sb_publishable_...';
   ```
   These two are safe to publish. **Never** put the secret or service_role key, or your Claude key, in any website file.
3. Run it with Live Server. The admin side shows "Live: connected to the database".

4. **Turn off email confirmation.** For now people sign up and sign in with **email + password**, and no email is sent. In Supabase open **Authentication > Sign In / Providers > Email** and turn **off** "Confirm email", then Save. (If you skip this, sign-up says Supabase is asking for email confirmation.)
5. **Your admin login:** open `/admin`, type the email you put in `admin_invites` and choose a password. The first time, that password becomes yours.

**Note:** with no emails, a forgotten password can't be reset by the student yet. You can delete the user in Supabase (**Authentication > Users**) so they can sign up again. Their quiz history goes with it.

## 3. (Later, optional) Turn on AI

AI is **off** for now (`AI_ENABLED = false` in `js/config.js`), so nothing costs money. Add questions on the admin side under **Questions → Import questions**: upload your HTML quiz files (like *CSM 151 Quiz.html*), or a CSV. Each quiz section becomes a topic. Skip the rest of this step until you want Claude to read files and write questions, then set `AI_ENABLED = true` and continue below.

### Give the server functions your Claude key

1. Go to platform.claude.com, then **API keys > Create key**, and add some credit under **Billing**.
2. In Supabase, open **Edge Functions > Secrets** and add `ANTHROPIC_API_KEY` with your key as the value.
3. Optional: add a secret `CLAUDE_MODEL` to use a different model. The default is `claude-opus-5-5`, which is the most accurate. A cheaper model lowers the cost of live questions.
4. Deploy the four functions. This is the one step that uses a terminal. It needs Node.js (nodejs.org, LTS) installed. In VS Code, open a terminal in the QuoRoom folder and run:
   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF   # the xxxx in your Project URL
   npx supabase functions deploy process-material
   npx supabase functions deploy generate-questions
   npx supabase functions deploy live-questions
   npx supabase functions deploy read-calendar
   ```

## 4. Emails for everyone (custom SMTP)

*Skip this for now.* Do it when you have a domain and want 6-digit email codes back. After it's set up, set `export const EMAIL_CODES = true;` in `js/config.js` and turn "Confirm email" back on.

1. Get a domain from the Student Pack, e.g. `quoroom.me` through Namecheap.
2. In Resend, go to **Domains > Add domain**. Copy the DNS records it shows into Namecheap (**Domain List > Manage > Advanced DNS**). Wait until Resend says **Verified**, then create an API key.
3. In Supabase, open **Authentication > Emails > SMTP Settings** and turn on custom SMTP:
   * Host `smtp.resend.com`, port `465`, username `resend`
   * Password: your Resend API key
   * Sender email: e.g. `no-reply@quoroom.me`
   * Sender name: `QuoRoom`
4. Now open **Authentication > Emails > Templates**. Free projects can only edit these after custom SMTP is on. In both **Confirm sign up** and **Magic link**, replace the body with:
   ```html
   <h2>Your QuoRoom code</h2>
   <p>Enter this code in the app: <strong style="font-size:24px">{{ .Token }}</strong></p>
   <p>It expires in 1 hour. If you didn't ask for it, ignore this email.</p>
   ```
   The app asks for the 6-digit code, so the email must contain `{{ .Token }}`.
5. Under **Authentication > Rate Limits**, raise "emails per hour" (e.g. to 100) before launch day.

## 5. Put it online with Netlify

1. Make sure `js/config.js` has your Supabase URL and publishable key, and `EMAIL_CODES = false`.
2. Go to **app.netlify.com/drop** (sign in with GitHub) and drag the whole **quoroom v5** folder onto the page. Drag the folder itself, not the zip.
3. After a few seconds Netlify gives you an address like `https://random-name.netlify.app`. To change it, open **Site configuration > Change site name** (e.g. `quoroom` gives `https://quoroom.netlify.app`).
4. The student app is at that address. The admin side is at `/admin/`.
5. In Supabase, open **Authentication > URL Configuration** and set **Site URL** to your Netlify address.
6. **Updating later:** in Netlify open your site, go to **Deploys**, and drag the folder onto the drop area again. Tell students to close and reopen the app to get the new version.
7. Later, with your own domain: **Domain management > Add a domain** in Netlify, then follow its DNS steps at your registrar.

HTTPS (which Netlify gives you) is what lets phones and laptops install the app.

## 6. First test run

1. Open `/admin/`, enter your email, and type the code from your inbox. You're the owner.
2. In **Programmes & courses**, add courses and credit hours, or import a CSV.
3. In **Slides & materials**, add topics in teaching order, then upload slides or past questions and tag their topics. Each file shows "Reading text…" while Claude reads it page by page, then "Text ready". If some pages were hard to read, it shows "Check pages" with the page numbers.
4. In **AI question builder**, generate 10 to 20 questions for a topic. Then in **Review queue**, approve or fix them.
5. Open the student app, sign up with a second email, and take that topic's quiz.

## Costs and limits to know

* **Claude:** every file read and every batch of questions uses credit. Keeping about 60 approved questions per topic (the pool bar on the question builder) means students rarely trigger live questions. Live questions are capped at 200 per student per day (`settings.daily_live_cap`).
* **Supabase Free plan:**
  * 500 MB database and 1 GB file storage.
  * Uploads are limited to 50 MB per file.
  * A project with no activity for a week gets **paused**; un-pause it from the dashboard.
  * Move to Pro before real exams if you can.
* **Old `.ppt` / `.doc` files** can't be read. Save them as PDF first.
* **Phone push notifications** for announcements aren't built yet. Students see announcements on Home, and calendar reminders work while the app is open.
