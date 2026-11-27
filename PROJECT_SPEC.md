# PROJECT_SPEC: Student–Referrer Referral Platform

Source of truth for the whole project. Read fully before any task.

## 1. Product summary

A web platform where students and recent graduates request referrals from alumni, seniors, and working professionals at specific companies. **Profiles are the core**: a request alone says little, but a request attached to a strong profile lets the referrer decide on a person, not a paragraph. Both sides "sell" something, as on Fiverr: the student sells their candidacy, the referrer sells their credibility and willingness to help.

- **Student**: looking for internships, placements, or entry-level roles at specific companies; wants a real person inside to vouch for them.
- **Referrer**: alumni, seniors, or professionals willing to refer juniors on their own terms (caps, preferences, availability).
- **Admin**: approves referrers, moderates, views platform stats.

Design principles: information hierarchy, progressive disclosure (small onboarding steps, never one giant form), trust cues, empty states. A student should be able to tell which referrer to approach within 10 seconds; a referrer should be able to judge a student quickly on one screen.

## 2. Tech stack and conventions

- Frontend: React (Vite), JavaScript. Backend: Node.js + Express. Database: MongoDB (Mongoose).
- Auth: JWT in httpOnly cookies. Input validation, rate limiting, helmet, centralized error handling.
- Email: use a Nodemailer mailer abstraction configured with `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, and `CLIENT_URL`. Send verification, password reset, and notification emails asynchronously; log failures without blocking requests. If SMTP settings are incomplete, fall back to logging links to the console. In-app notifications remain available.
- Resume storage: local private storage behind a storage abstraction (swappable for cloud later). PDF only, type and size checks, access only via short-lived signed links.
- Scheduled jobs (cron) for auto-expiry, expiry reminders, and monthly slot reset.
- Env-based config. Enforce all business rules **server-side**; the UI only mirrors them.
- Keep code structured but not over-engineered. Prefer working end-to-end flows over breadth.

## 3. Accounts and verification

Shared:
- Signup/login with role selection (Student or Referrer); admin is seeded.
- Email verification, password reset, change password, delete account.
- Role-based access on API and UI; each side only sees its own tools.
- Settings: notification preferences, privacy controls, theme (light/dark).

Students:
- College email required and verified (allowed domain list is configurable; default `thapar.edu`).
- Optional ID/enrollment check for extra trust.

Referrers:
- Verify via company email or LinkedIn link.
- Admin approval before going live in the directory; verified badge shown once approved.

## 4. Profiles

### Student profile
LinkedIn depth with a cleaner, campus-focused layout.
- **Header**: photo, name, headline (e.g. "3rd-year CSE student | ML + full-stack | Targeting analyst and SDE roles"), college, branch, graduation year, location, "Open to" tag (internships / full-time / both), target roles, target companies.
- **About**: short bio.
- **Education**: college, degree, branch, CGPA (optional to show), relevant coursework, school/other education (optional).
- **Experience**: company, role, dates, what they did.
- **Projects**: title, description, tech used, links (GitHub, demo), screenshots.
- **Skills**: grouped (languages, frameworks, tools), top few pinned.
- **Certifications**: name, issuer, date, credential link.
- **Achievements and positions**: hackathons, competitions, rankings, society roles, awards.
- **Links**: LinkedIn, GitHub, portfolio, coding profiles.
- **Resume**: uploaded PDF, private by default, shared only with referrers the student applies to.
- **Profile strength meter**: progress bar ("Profile 70% complete") with specific nudges ("Add a project to reach 80%").
- **Privacy**: resume, contact details, request history are private. Profile visibility is the student's choice: only referrers they've requested, or all verified referrers.

### Referrer profile
Fiverr seller page crossed with LinkedIn; credible and approachable.
- **Header**: photo, name, headline (e.g. "Software Engineer @ Goldman Sachs | TIET '23"), current company and role, location, verified badge, availability status (Accepting requests / Cap reached).
- **About**: what they do, what they enjoy helping with, what students they like to support.
- **Current role**: company, team, role, since when.
- **Work history**, **Education** (college, degree, batch, further studies), **Skills and domains** (backend, data, fintech, product…), **Certifications**, **Achievements** (awards, patents, talks, projects).
- **Referral preferences** (the Fiverr "gig" equivalent): roles/teams they can refer for; what they look for ("strong projects, a specific job ID, a clear pitch"); what they won't do ("no referrals without a resume"); monthly cap and slots left.
- **Trust signals (auto-computed from real data)**: response time ("Usually replies within 2 days"), requests handled, referrals submitted, acceptance rate, outcomes (interviews/offers when students update them), lightweight positive-only "helpful" feedback (no public ratings).

## 5. Student features

**Discovery**
- Referrer directory with search and filters: company, role, batch, domain, availability, response time.
- Sort: best match, fastest responder, most referrals made.
- Save/bookmark referrers; recommended referrers based on target companies and roles.
- Directory cards show company, role, verified badge, response time, slots left ("3 of 5 slots left") or "Cap reached". Only approved referrers are listed.

**Requesting**
- Structured form: job link or ID, resume (default or a different upload), pitch (300 chars), optional links. The student's profile is attached automatically.
- Live pitch feedback (length, specificity, job ID included). Request preview before submit.
- Edit and resubmit if the referrer asks for more info. Withdraw before it is accepted.
- If a referrer is at cap, the student can opt to be notified when slots reopen.

**Tracking**
- Dashboard with every request and a status timeline.
- Decline reasons visible, with a prompt to try another referrer.
- Update final outcome (interview, offer, rejected), which feeds the referrer's success record.
- History and personal stats (requests sent, response rate, outcomes).

**Student dashboard**: active requests with status, saved referrers, profile strength + suggestions, recommended referrers, past requests and outcomes, simple stats.

## 6. Referrer features

**Capacity controls (cap system)**
- Monthly cap: 1–20, default 5. Slots left shown on profile and in directory.
- **A slot is consumed when a request is Accepted, not when received.** Handle acceptance atomically (race-safe).
- Pending inbox limit: max open requests at once (default 15).
- Auto-close: when slots are full, profile shows "Cap reached" and the Request button is disabled.
- Monthly reset on the 1st; optional pause (exams, vacations); availability toggle to go offline anytime.
- Cap can change mid-month but never below the number already accepted.

**Reviewing requests**
- Request cards show job, pitch preview, student highlights; filters and sort (newest, role match, profile strength).
- One-screen review: job link, resume, full student profile.
- Actions: **Accept**, **Decline** (preset reason required), **Need more info** (one short note).
- **Mark Referred** after submitting on the company's own portal; this updates the student's tracker.

**Referrer dashboard**: incoming requests (sorted/filterable), slots left, accepted/in-progress referrals, past requests and outcomes, impact stats (students helped, referrals made, interviews, offers, acceptance rate), availability toggle.

## 7. Request lifecycle and rules

Status flow: `Pending → Viewed → Accepted / Declined / More info needed → Referred → Interview → Offer / Rejected`

**Student anti-spam limits**
- Max active requests at once: 5.
- One request per student per job per referrer.
- Cooldown after a decline before re-requesting the same referrer: 14 days.

**Decline reasons (preset)**: Role mismatch · Cap reached · Resume needs improvement · Not enough relevant experience · Not referring for this company or team right now.

**Auto-expiry**: if a referrer doesn't respond within 14 days, the request expires, the student is notified, and it no longer counts against their active limit. A gentle reminder goes to the referrer before expiry.

**Audit log**: every status change is recorded.

**Outcomes flow back to both sides**: students see results; referrers see impact. This motivates referrers to keep helping.

## 8. Notifications

- In-app bell (email via the logged mailer abstraction) for: new request, status change, more info requested, request expiring, slots reopened, profile approved.
- Per-type notification preferences. Optional weekly digest for referrers.

## 9. Admin and safety

- Admin panel: approve/reject referrers, manage users, view reports, platform stats, view audit log.
- Report a user or request; block a user; remove fake or abusive profiles.
- Resume access restricted to the referrer the student applied to, via expiring links.

## 10. Platform and UX polish

- Fully responsive, dark mode, installable PWA.
- Skeleton loaders, toasts, empty and error states.
- Accessibility: contrast, keyboard navigation, focus states, screen reader labels.
- Onboarding with progressive profile building.
- Landing page explaining the value for both sides.

## 11. Production and deployment

- MongoDB Atlas; cloud-swappable file storage for resumes.
- Input validation, rate limiting, upload type/size checks.
- Docker, GitHub Actions CI, basic API and UI tests (focus on cap/slot rules, request limits, cooldown, expiry).
- Error tracking and logging.
- Deployed frontend, backend, and database with env-based config.

## 12. Build priority (if limited on time)

1. Auth, roles, verification, admin approval
2. Profiles + onboarding + strength meter + resume
3. Directory, discovery, trust signals
4. Request engine + cap system + notifications
5. Dashboards + admin panel
6. UX polish (landing, a11y, PWA)
7. Docker, CI, tests, deployment
