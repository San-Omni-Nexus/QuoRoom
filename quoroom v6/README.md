> **New in v6:** CWA Tools (Predictor + Planner that works back from a target class), Mistake Notebook tab (wrong answers saved automatically, drills with spaced review), Study Rooms (programme lounge, study groups up to 30, chat, live quizzes, report/mute, admin Room reports; messages deleted after 30 days), badges as 3D medals plus daily streaks, "Want to try too?" quiz links, Data-light mode, and offline saving of slides and topic quizzes (answers marked when back online). Reference material and past questions have their own filters in Resources. Live sites: run `supabase/v6-features.sql` once (see the top of SETUP.md).

> **New in v5:** fill-in-the-blank and case study questions (typed answers, marked by the database), Previous / jump between questions, an optional test timer, **Bulk upload** of whole folders of slides and question files, and "Can manage" limits for course reps. Live sites: run `supabase/v5-fill-in.sql` once (see the top of SETUP.md). The AI prompt for writing these questions is `docs/ai-prompt-fill-in.txt`; the file format is in `docs/question-format.txt`.

# QuoRoom

Lecture slides, topic quizzes and a CWA predictor for KNUST students, plus an admin side for managing content.
Plain HTML, CSS and JavaScript. No build step, no npm.

## Run it with VS Code Live Server

1. Unzip `quoroom.zip` somewhere easy, e.g. your Desktop.
2. In VS Code: **File → Open Folder…** and pick the `quoroom` folder (the one that has `index.html` directly inside it).
3. Install the **Live Server** extension (by Ritwick Dey) if you don't have it.
4. Right-click `index.html` → **Open with Live Server**. The student app opens at `http://127.0.0.1:5500/`.
5. The admin side is at `http://127.0.0.1:5500/admin/` (or right-click `admin/index.html` → Open with Live Server).

Open both in the same browser: they share the same data, so questions you approve or remove in admin show up in the student app straight away.

Tip: use your browser's phone view (F12, then the phone icon) to see the student app at phone size.

Don't double-click `index.html` to open it as a file. Browsers block the app's JavaScript modules on `file://` pages, so it must be served (Live Server does that).

### Trying it on your phone

With Live Server running, your phone can open `http://<your-computer's-IP>:5500` on the same Wi-Fi. The app works there, but phones only allow a real "Install app" (and offline mode) on an `https://` address or on `localhost`. Full install testing happens once it's hosted (e.g. GitHub Pages), which is part of the launch plan.

## What works now

**Student app** (`index.html`)
- Sign-up with all required fields (name, email, Ghana number, college, programme, current year) and validation.
- Email code verification. Email isn't connected yet, so the code is shown on screen.
- Install popup for iPhone and Android after sign-up (Android uses the real install prompt when the browser offers it).
- Home, Resources (slides by year → course, highest credit hours first), Practice Quizzes (topic only = 20; cumulative 20/30/40/50/60 with 60% from the chosen topic; continue or restart; unseen approved questions first; report a question), results with answers and explanations, CWA Predictor (credit-weighted, unlocks when every course this semester has a practice test), Progress, Academic Calendar (current week, upcoming dates, reminders).

**Admin side** (`admin/index.html`)
- Overview, Programmes & courses (credit hours, programme length, CSV credit-hour sheet import), Slides & materials (topic order, real file uploads tagged to topics), AI question builder, Review queue (waiting / reported by students / approved / removed, edit, drop-and-recalculate), Calendar & timetable, Announcements (shown on student Home), Students & stats (sample numbers), Admins & roles.
- "Reset sample data" in the sidebar puts everything back to the starting sample.

## What is simulated (no backend yet)

All of this lives in **one file: `js/services/backend.js`**. Search it for `SIMULATED`.

| Piece | Now | Later |
|---|---|---|
| Data | Browser localStorage on this computer | Database + API |
| Uploaded files | IndexedDB on this computer | File storage |
| AI question writing, OCR, calendar reading | Placeholder questions/dates after a short delay | Real AI calls |
| Email codes | Code shown on screen | Email service |
| Phone notifications | Logged to the console | Web push |
| Admin sign-in | None | Real accounts and roles |

The student app and admin side only call functions exported from `backend.js`, so a real backend replaces the insides of that file without touching the screens.

## Sample content

- Courses are placeholders ("Year 2 · Course 3") except **Circuit Theory (sample)** in Computer Engineering Year 2, which has real sample topics and questions.
- The college/programme list, the 6-year programmes (Medicine, Dental Surgery, Pharmacy) and the calendar dates are drafts to confirm.

## Folder map

```
quoroom/
  index.html              student app (installable PWA)
  admin/index.html        admin side
  manifest.webmanifest    app name, colours, icons for installing
  sw.js                   service worker (offline + install)
  icons/                  app icons (Android, iPhone, favicon)
  css/base.css            shared colours and fonts
  css/student.css         student app styles
  css/admin.css           admin styles
  js/core/html.js         tiny rendering helpers
  js/core/rules.js        quiz sizing, CWA, dates, sign-up checks
  js/core/marking.js      tolerant marking of typed answers (same rules as the SQL)
  js/core/questions.js    reading question files (HTML, CSV, JSON)
  js/core/bulk.js         matching bulk-uploaded files to courses and topics
  docs/                   AI prompt and question file format
  supabase/v5-fill-in.sql v5 add-on for live databases (run once)
  supabase/v6-features.sql v6 add-on for live databases (run once, after v5)
  js/core/medals.js       badge catalogue and 3D medal drawings
  js/core/planner.js      CWA Planner maths (target class from credit hours)
  js/student/offline.js   offline slides, offline quiz sets, answers waiting to be marked
  js/services/backend.js  ALL data access + simulated AI/email/push (swap for a real backend)
  js/services/seed.js     sample data
  js/student/app.js       student screens
  js/admin/app.js         admin screens
```
