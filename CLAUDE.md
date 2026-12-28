# TUBC 2027 Tracker

Task tracker for the TUBC 2027 organizing committee (Thammasat Undergraduate Business Challenge, plus The Challenger / CLG).
Owner: Puripat (President, GitHub `RealPhiller`). Reply to Puripat in Thai unless he writes in English; keep UI text in English.

- Live site: https://tubcinternal.page/ (domain and DNS at Cloudflare; the old realphiller.github.io/tubc-2027 address redirects; GitHub Pages, deploys from `main`, about 1 minute after a push)
- Firebase project: `tubc-2027` (Auth with Google sign-in + Firestore). No build server, no npm dependencies.
- Users: about 30 committee members, many on iPhone Safari and the LINE in-app browser.

## Files

| Path | What it is |
|---|---|
| `src/head.html` | `<head>`, all CSS (one `<style>` block), and all page markup (every view and dialog) |
| `src/app.js` | The whole app: one ES module (Firebase from the gstatic CDN) |
| `src/tail.html` | Closing tags |
| `index.html` | **Generated.** `head + <script type="module">\n + app.js + </script> + tail`. Commit it: Pages serves it as is |
| `tools/build.mjs` | `node tools/build.mjs` builds index.html; `--check` syntax-checks only; `--split` recreates `src/` from index.html |
| `assets.css` | Extra styles loaded before the inline `<style>` (gate/login art, fonts) |
| `sw.js` | Service worker: shows tag notifications and opens the task when one is tapped |
| `manifest.json`, `icon.svg` | Web app manifest + icon (needed for iPhone Add to Home Screen notifications) |
| `firestore.rules` | Firestore security rules. **Source of truth is this file**; deploy with `firebase deploy --only firestore:rules` |
| `line-bot/` | LINE bot on Google Apps Script (`Code.gs`, `appsscript.json`, setup steps in `README.md`). Answers `/tasks`, `/overdue`, `/today` in registered LINE groups (one per department, plus ALL and HEADS groups) using reply messages; the only push is opt-in announcements. Not part of the site build |
| `firebase.json`, `.firebaserc` | Firebase CLI config (rules only; hosting is GitHub Pages, not Firebase) |

First time in a fresh clone: if `src/` does not exist yet, run `node tools/build.mjs --split` and commit `src/`.

## Workflow (every change)

1. Edit `src/head.html` / `src/app.js`. Never hand-edit `index.html`.
2. **Bump `const BUILD="b2026MMDDx"`** near the top of `src/app.js` (date + letter). Open tabs poll index.html and reload themselves when BUILD changes; if you forget, users keep the old version.
3. `node tools/build.mjs` (fails on a syntax error).
4. Test locally: `python3 -m http.server` then open `http://localhost:8000/`. Google sign-in may not work from localhost (the auth helper lives on tubcinternal.page), so for logged-in UI stub Firebase (see "Local preview" below) or check on the live site after pushing.
5. Commit `src/` + `index.html` together, push to `main`, wait ~1 min, hard-refresh the live site and check the console for errors.
6. If `firestore.rules` changed: `firebase deploy --only firestore:rules` (needs `firebase login` once as Puripat).

Commit messages: short imperative English summary.

## Architecture of src/app.js

Plain DOM, no framework. `$(id)` = getElementById, `esc()` HTML-escapes every interpolated value (always use it). Sections are marked `// ---------- name ----------`, in this order: auto-update, mobile menu, views, auth, render, calendar, calendar editing (drag/resize/click-to-add), calendar events, task details bottom sheet (phones), edit + drag, permissions matrix, access requests, calendar export, Google Calendar, owner picker, activity log, countdown, my tasks, structure, access, task steps, task links, comments + @mentions, PVP overview, sponsors, bottom bar + FAB, sponsor access, profile, avatar menu + theme, sliding underline, stagger-in + count-up, search (Ctrl/⌘K), quick answers bubble, notifications.

- **Views** are `<div class="view" id="v-NAME">`, routed by `location.hash` in `route()` → `show(v)`. Views: mine (the Tasks page; old `#tracker` links fall back to it), overview, calendar, sponsors, structure (Team › Committee), who (Team › Who to ask), profile, access, login, noaccess. `#team` maps to `structure`.
- **Data** arrives through `onSnapshot` listeners set up after sign-in; each listener updates a module variable (`tasks`, `comments`, `people`, `heads`, `sponsors`, …) and calls a `render*()` function. `render()` re-renders the calendar, Tasks page (`renderMine`), tasks and overview.
- **Constants**: `PH` = the 6 phases (Kickoff, Setup, Recruitment, Planning, The Challenger, TUBC) with date ranges; `SLOTS` = departments and head counts; `OWNERS` = which PVP looks after each department; `DCOL` = department colours; `DEPTS = ["PVP", ...Object.keys(SLOTS)]`; `SEED` = starter task list (admin "seed" button when tasks is empty).
- **Animations** respect `prefers-reduced-motion` via `motion()`. Page change slides by tab order (`VORDER`, 1 s), cards stagger in (`staggerIn`), numbers count up (`countUp`/`animNum`), bars and Overview rings animate from their previous value (`animBars`, `animRings`).
- **Theme**: `data-theme` on `<html>` (light/auto/dark, saved in localStorage `tubc-theme`). Colours come from CSS variables (`--bg`, `--ink`, `--red`, `--line`, `--mute`, `--panel`, `--gold`, `--dc` = department colour).
- Breakpoints: top nav becomes a drawer + bottom bar under 1240px; phone layouts under 760px / 600px.

## Roles and who sees what

`members/{email}` = `{role: "admin"|"head"|"viewer", dept}`. UI label for viewer is **Member**. `BOOT_ADMINS` in app.js and `bootAdmin()` in rules must match (puripat_rob67@tbs.tu.ac.th).

| Thing | Who |
|---|---|
| Overview tab | `seeOverview()` = admin, head, or anyone in dept PVP |
| Kickoff phase (and its tasks everywhere) | `seeKickoff()` = admin or dept PVP. **UI-only filter**: tasks are still readable in Firestore |
| Team › Committee | PVP-grouped tree for `seeOverview()` users; flat "PVP → every department" grid for other members (`applyStructView`) |
| Team › Who to ask | `isHeadUp()` = admin or head |
| Sponsors | admin, or departments ticked on Access (`settings/sponsors` `{see:[], edit:[]}`, default ER, PVP, Treasurer) |
| Access page | admin only (in the avatar menu) |
| Task status / edit / move / heads | Permission switches on Access (`settings/permissions`), defaults `head: statusOwn, headsOwn`; helpers `can()`, `canTask`, `canEdit`, `canMove`, `canHeads`. Rules enforce the same switches |

New sign-ups create `requests/{email}`; an admin approves on Access (default role Member) which writes `members` and `people`.

## Firestore collections

`tasks` (title, start (optional, multi-day when start < due), due, owner, depts[], status todo|prog|dn ("blk"/Blocked was removed 2026-11-25; old values read as prog), phase 0–5 (derived from due date, see below), note, order, checks[], links[], updatedBy, updatedAt) · `comments` (task, text, by, email, at, mentions[] of emails or `dept:NAME`) · `log` (activity feed; action includes `comment`) · `people/{email}` (name, dept, nick, line, phone, batch, bio) · `heads/{dept}` ({list:[{name,line}]}) · `sponsors` · `members` · `requests` · `events` (title, start, end, color, note, updatedBy, updatedAt: calendar bands; everyone reads, admins write) · `presence/{email}` (name, dept, at: last seen; each member writes only their own) · `settings/permissions`, `settings/sponsors`, `settings/event` (`dates: [{id, name, date, depts[], heads}]` key dates for the countdown; older `challenger`/`tubc` fields are the fallback) · `settings/announce` (text, level info|urgent, link, depts[], heads, by, at, id).

Rules validate field names and sizes on writes; when you add a field to a collection, update `firestore.rules` too or writes fail with permission-denied.

## Features worth knowing before you touch them

- **@mentions**: people (`people` collection) and whole departments (`@Oper` → stored as `dept:Oper`). `tagsMe()` decides what lands in the Mentions box and notifications.
- **Notifications**: only while the site/app is open or in the background (service worker + Notification API, toggled in the avatar menu; iPhone needs Add to Home Screen). True push when closed needs Firebase Blaze + Cloud Functions + FCM: not built yet.
- **Google Calendar**: per-department calendars named `TUBC2027 - DEPT`, events upserted by a stable id from the task id (re-clicking updates instead of duplicating). Each add also PATCHes the calendarList entry to `hidden:false, selected:true` (`showCal`, once per calendar per page load), because API-made calendars can end up hidden and then nothing shows (found 2026-11-25: PVP and Oper were hidden). The toast names the Google account the events went to. It does **not** remove events for deleted/undated/moved tasks yet.
- **Search palette**: Ctrl/⌘K or the magnifier; scores title prefix > word prefix > contains > owner > notes. Rows are two lines (title + status, then date), titles clamp to 2 lines, colour bar is a `::before` pill.
- **Auto-update**: `checkUpdate()` compares BUILD in the fetched index.html.
- **Opening tasks**: a page-wide click handler opens any element with `data-task="<id>"` via `openTask()`. Give new task rows that attribute; don't add a second handler (the task would open twice).
- **Quick answers bubble** (💬 bottom-left, `#hb` / `#hp`, functions `hb*`): tap-only, no AI and no typing. Three choices: My tasks (own department + `All`, plus `All heads` for heads/admins; overdue + next 7 days), Overdue (all departments), Today & tomorrow. It reads the `tasks` array, which is already Kickoff-filtered by `phVis()`, so it never shows more than the user can see. Caps: `HB_MAX` = 5 tasks per answer (groups share the budget) with a "See all" link, `HB_LOG` = 5 chat bubbles, panel max 460px. Shows "• • •" for 450 ms before each answer (skipped under reduced motion). Shown/hidden from `updateFab()` → `updateBot()`.
- **Calendar editing** (grid only, ≥700px; phones get the agenda list): each week is its own CSS grid (row 1 day numbers, one row per overlapping bar or event band, then single-day chips). Drag a chip/bar to move it, drag a bar's right edge (`.rsz`) to resize, click an empty spot to add a task with that date (`openNewOn`). Pointer events, so it works with mouse and touch (touch needs a 350 ms press). Saves only `due`/`start`(/`order`) and logs "dates X → Y". Who: `canEdit(t)` for tasks, `can("add")` for click-to-add, `isAdmin()` for events; heads need the "Edit their department's tasks" / "Add new tasks" switches on (off by default). `spans(t)`, `rng(a,b)`, `when(t)` format ranges everywhere (tracker, my tasks, task dialog, exports).
- **Calendar events**: admins use "+ Event" (or click a band) to add/edit/delete; 6 colours (`EVC`). Members tapping a band get a toast with dates and note.
- **Announcement banner**: admins post on Access → Announcement (`settings/announce`). Card under the countdown with attention animations (sheen, ringing icon, glow; urgent adds a shake and red pulse). Closing is remembered per device by announcement `id`, so a new post shows again.
- **Audiences ("who sees it")**: key dates and the announcement carry `depts[]` (empty = everyone) and `heads` (heads/admins only); `canSee()` filters them. Display only: members can still read the documents, so nothing secret goes there.
- **Who's online**: `beat()` writes `presence/{email}` every 3 min while the tab is visible; online = seen in the last 6 min. Pill in the top bar (`#onl` phones, `#onl2` desktop) opens `#onlpop`.
- **First-time tour**: `startTour()` runs once per account (localStorage `tubc-tour-v1:<email>`), replay via avatar menu → Take the tour. Steps skip what the role or device doesn't have; the dim layer is an SVG even-odd cut-out (huge box-shadows didn't render reliably).
- **Edit box = one draft, one Save** (`openEdit(id, from)`, state `ed`): everything except status is changed in `#ed` (name, dates, owner, notes, steps, links; the phase follows the due date). Steps/links are edited in a local draft (add, rename, tick, remove, drag ⋮⋮ to reorder); nothing is written until Save. `edChanges()` lists the changes, Save shows "Save (n)" and stays disabled with no changes or with `edErrors()` (inline `.ferr`). ✕/Cancel/Esc/backdrop with changes shows the discard bar (`#ebar`). `edSave()` sends a single `updateDoc` with only the changed fields and logs one line; if someone else saved the task meanwhile (`updatedAt` changed, other `updatedBy`) it shows a conflict bar first. Opened from the task box (`#tde`), it returns there after saving. The task box itself is view-only except status and ticking steps. Immediate shortcuts stay on purpose: double-click rename, calendar drag, LINE bot.
- **Closing animations**: `HTMLDialogElement.prototype.close` is patched near the top of app.js: it adds `.dout` (fade + drop on desktop, slide down for `#td`/`#ed` on phones), then closes on `animationend` (320 ms fallback). `closeNow()` closes instantly (used by the phone sheet drag), `showModal()` cancels a pending close, and a `cancel` listener at the end of app.js routes Esc through the animation unless a dialog handles Esc itself. Dialogs also pop in (`dlgin`). The side menu slides out (visibility delayed until the transform ends) and the scrim fades (`.scrim.on`). Reduced motion skips all of it.
- **Tasks page** (`#v-mine`, `renderMine`): Tracker and My tasks merged on 2026-11-25, simplified for new members on 2026-11-26. Scope chips `#mscope` (Mine = own department incl. "All" tasks, Everyone = `*`) plus a small `#mdept` "Other dept…" picker. The phase strip `#line` is folded behind one `#phnow` line ("Now: Setup · … done"; open state in localStorage `tubc-ph`; tile tap = jump to `#mph{i}`, opening it if shut). Then Overdue → Due in the next 7 days → each phase with month headers (`.mmon`) → No date → Done. Every list shows 3 tasks then "Show more" (`mOpen` keys `over`/`week`/`nod`/`p{i}`). Only the first later phase starts open; others are a header button `[data-mph]` (toggle key `h{i}` in `mOpen`). Pills: `pills(t,{dept,ph})` hides the department being viewed and, inside phase sections, the phase. No drag-between-phases.
- **Phase from due date**: `phaseFor(due, owner, fallback)`; applied on read in the tasks snapshot and written on add/edit. A task in the Kickoff dates counts as Kickoff only if owned only by PVP/President (`pvpOnly`), otherwise Setup. The LINE bot uses the same rule (`phaseFor(due, owner)` in Code.gs). No Topic picker anywhere.
- **Add task** = the Edit box in new mode (`openEdit(null, from, {due})`, `openNew(due)`; FAB, `#madd`, calendar click). One `addDoc` with note/steps/links on "Add task". On phones it runs in 2 steps (`edStep`: Basics → Details). **Delete task** lives in the Edit box (`#edel`, confirm bar) for `can("del")`.
- **Bottom bar** (phones): tapping the page you're on scrolls to the top (1 s instant fallback).
- **Announcements to LINE**: the Announcement form has opt-in boxes (`#anlall`, `#anlheads`) that save `line: ["ALL"|"HEADS"]` on `settings/announce`. The bot's `checkAnnounce()` (1-minute time-driven trigger, added by hand in Apps Script) pushes each new announcement once (`LAST_ANN`) to groups registered as ALL (`/setup <code>`) or HEADS (`/setup <code> heads`), then writes `lineId`, `lineSent`, `lineErr`, `lineAt` back; the form shows that status (`#annls`). Pushes use the LINE OA quota (one per group member).
- **Task details on phones (≤760px)**: `#td` becomes a bottom sheet with a `.grab` bar. Close by dragging the grab bar/header down more than 90px (pointer events), tapping the backdrop above it, ✕ or Esc; all go through `closeTd()`, which slides it out. Desktop keeps the centred dialog. Not yet checked with the iPhone keyboard open.

## Head of Department applications (`apply/`)
- Separate page, not built by `tools/build.mjs`. Edit the files directly and raise `?v=` in `apply/index.html` when `apply.js` or `apply.css` changes.
- `headApplications/{lowercase email}`: one per `@tbs.tu.ac.th` account. The person can read and edit their own until the deadline; only admins can list them.
- The deadline, department list, TBS domain and text limits are in **both** `apply/apply.js` and `firestore.rules`. The dates in the text are in `apply/index.html`. Change them together and publish the rules first.
- Admins can delete an application from the Applications tab; that also deletes its `cv` parts. There is no undo.
- Admins can edit any application and its CV from the Applications tab, also after the deadline. It is the same form (`editing` in `apply.js`); the rules allow admin `update`, never `create`, on someone else's application.
- Only Rank 1 is required. Rank 2 and Rank 3 are saved as `''` when empty, in the form and in the rules.
- Optional CV: one PDF up to 4 MB, kept in Firestore (Storage needs the paid plan) as `headApplications/{email}/cv/0` to `4`, 900,000 bytes each. `cvName` and `cvParts` on the application say what is there; both are saved in one transaction. **Deleting an application in the console does not delete its `cv` parts**, so delete those too.
- `Competition` can be chosen here but is not a department in the tracker's `SLOTS`.
- The page never signs anyone out, because the tracker shares the same sign-in.
- The main URL opens `apply/` while applications are open (top of `src/head.html`). The tracker is at `?tracker=1`.

## Interview booking (`interviews/`)
- Separate page, not built by `tools/build.mjs`. Edit the files directly and raise `?v=` in `interviews/index.html` when `booking.js` or `booking.css` changes.
- **Applicants** (no sign-in): choose a day, a time, enter name and email, then a confirmation with calendar links. The site sends no email.
- **Admins** (Admin sign-in, tracker admins only): tabs Bookings (email, move, edit, cancel), Times (add, remove) and Add booking.
- `interviewSlots/{start in ms}` is public: `start`, `booked`. `interviewBookings/{same id}` is admin-only: `name`, `email`, `start`, `createdAt`. A slot is `booked` only while its booking exists, so change both in one transaction. The rules enforce this.
- Names come from strangers: always set them as text (`el()` does), never as HTML.

## iPhone sign-in (do not break)

Safari blocks third-party storage, so Firebase Auth's helper is self-hosted on the same site:
- `authDomain` is `tubcinternal.page` in `src/app.js`, `apply/apply.js` and `interviews/booking.js` (not `tubc-2027.firebaseapp.com`).
- This repo serves the helper files in `__/auth/`. Refresh them with `node tools/sync-auth-helper.mjs`. `.nojekyll` must stay, or GitHub Pages hides folders that start with `_`.
- The Google Cloud OAuth client allows redirect `https://tubcinternal.page/__/auth/handler` and origin `https://tubcinternal.page`. The domain is also in Firebase Authentication > Settings > Authorized domains.
- LINE and other in-app browsers can't do Google sign-in; the login page detects them and tells people to open in Safari/Chrome.

## Local preview (logged-in UI without Firebase)

To screenshot logged-in screens locally, make a copy of index.html whose Firebase imports are replaced by stubs (`onAuthStateChanged` calls back with a fake user, `getDoc` returns `{role, dept}`, `onSnapshot` feeds sample arrays) and open it with Playwright/Chrome. Change the stubbed role/dept to check Admin, Head and Member views. Never commit the stub.

## Conventions

- Keep it a single module + single stylesheet unless Puripat agrees to split further; no frameworks, no bundler.
- Escape all user text with `esc()`. Never put personal data in URLs.
- Test Admin, Head and Member (and a PVP member) for anything permission-related, on desktop and a 390px phone width, light and dark.
- Department names are fixed in `SLOTS`; `PVP` and `President` both mean PVP; `All` / `All heads` are shared owners.

## Ideas not built yet (from earlier sessions)

Sync button that also deletes stale Google Calendar events · locking Kickoff in Firestore rules (needs a filtered tasks query) · closed-app push notifications (Blaze) · weekly summary for LINE · assign tasks to individual people · trash/undo for deleted tasks · task dependencies · approvals · recurring tasks · Gantt view · document library + handover export for next year's committee · swipe-to-done on phones · skeleton loading · confetti on milestones · hide the lone "Committee" sub-tab for members · `@All` / `@Heads` mentions · admin backup/export button (there is no backup today) · undo toast after a status change · overdue badge on the 💬 bubble · bigger (44px) bubble choices on phones · hide empty group headers in bubble answers · "Copy weekly summary" text for LINE · Add to Home Screen banner for iPhone · "New" dot on tasks changed since last visit.
