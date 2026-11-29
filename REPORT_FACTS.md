# Netwok UI/UX Project Report — Verified Facts

> Source checked: `PROJECT_SPEC.md`, repository source/configuration, package lock/dependency tree, and a production client build. Live checks were run against `http://localhost:5173/` with the API and MongoDB running and seeded demo data loaded. “Implemented” means present in source; observations distinguish runtime checks from code inspection.

## 1. OVERVIEW

| Item | Fact |
|---|---|
| App name | Netwok (`netwok-referrals` workspace package) |
| Purpose | Connect students seeking job referrals with verified, approved professionals who review requests and can refer them. |
| Roles | Student, referrer, admin |
| Live URL | Not found in repository configuration; deployment not verified. |
| Repository URL | https://github.com/Ana-Hasan/netwok.git (configured `origin`) |

### Screens and routes

| Route | Access | Purpose |
|---|---|---|
| `/` | Public | Landing page; describes student/referrer paths and trust cues. |
| `/login` | Guest | Sign in. |
| `/signup` | Guest | Create student or referrer account. |
| `/forgot-password` | Guest | Request password-reset link. |
| `/reset-password` | Guest | Set a password using a reset token. |
| `/verify-email` | Public/token | Verify email from a link. |
| `/home` | Authenticated; content by role | Student, referrer, or admin dashboard. |
| `/profile` | Authenticated | Current user’s profile. |
| `/profile/edit` | Authenticated | Step-based profile editor. |
| `/people/:id` | Authenticated | Another user’s profile, subject to visibility rules. |
| `/settings` | Authenticated | Account, privacy, notification, theme and password settings; account deletion. |
| `/discover` | Student | Search/filter and save referrers; recommendations. |
| `/requests/new/:referrerId` | Student | Compose and preview a referral request. |
| `/requests/:id/edit` | Student | Revise a request after more information is requested. |
| `/requests` | Student | Request list, status and timeline. |
| `/requests/:id` | Student or referrer participant | Request details, timeline and permitted actions. |
| `/inbox` | Referrer | Incoming request inbox. |
| `/inbox/:id` | Referrer | Review a request and take an action. |
| `/admin/referrers` | Admin | Review and approve/reject referrer applications. |
| Dashboard tabs | Admin, embedded at `/home` | Overview, users, reports and audit views. |
| Notification popover | Authenticated, embedded in shell | View/read notifications; no standalone route. |

## 2. ARCHITECTURE

| Layer | Implementation |
|---|---|
| Client | React SPA built by Vite; React Router routes; fetch wrapper sends credentialed API requests. |
| API | Express app under `server/src`; JSON API mounted at `/api/*`. |
| Database | MongoDB via Mongoose; configured by environment. |
| File storage | Profile media stored under server profile-media directory and served at `/api/media/profiles`; resumes stored in a separate private directory. Local storage only; cloud adapter not present. |
| Email | Nodemailer SMTP when configured; otherwise mailer logs links. Send failures are logged asynchronously. |
| Scheduled jobs | In-process interval scheduler (`requestScheduler.js`) checks expiry/reminders and capacity-month transitions; not an external cron service. |
| Hosting | No deployed host/configuration found. |

**Login flow:** client POSTs credentials to `/api/auth/login` → Express validation/rate limit → user lookup and password comparison → signed JWT set in httpOnly cookie → client stores returned user in auth context and routes to `/home`.

**Referral request flow:** student submits form → client POSTs `/api/requests` with cookie → server checks role, verified email, job validity, active-request limit, duplicate/cooldown, referrer approval/availability/cap/inbox rules → request, timeline/audit and counters are written → notifications are created and email is attempted asynchronously. Referrer reviews through inbox actions; accept reserves a monthly slot atomically.

### Repository top-level structure (two levels)

```text
.
├── client/
│   ├── public/            # PWA manifest, service worker, icon
│   ├── src/               # SPA, views, styles, API and toast helpers
│   ├── index.html
│   └── vite.config.js
├── server/
│   └── src/               # Express app, config, routes, models, jobs, services, scripts
├── compose.yaml           # MongoDB service only
├── package.json           # npm workspaces and scripts
├── package-lock.json
├── PROJECT_SPEC.md
└── README.md
```

`compose.yaml` defines MongoDB 7 with a named volume. No Dockerfiles, CI workflow, Atlas deployment config, or production hosting manifests were found.

## 3. TECH STACK

Versions below are resolved from the installed dependency tree/lockfile unless called out as a runtime or image version.

| Area | Library/tool | Version | Use |
|---|---|---:|---|
| Frontend | React / React DOM | 18.3.1 | UI and SPA rendering. |
| Frontend build | Vite | 6.4.6 | Dev server and production bundling. |
| Routing | React Router DOM | 6.30.6 | Client routes and role guards. |
| Icons | lucide-react | 0.468.0 | UI icon set. |
| Backend | Node.js | 24.14.1 observed in prior local API output | JavaScript runtime. |
| Backend | Express | 4.22.3 | HTTP API. |
| Database | Mongoose | 8.24.11 | MongoDB models and queries. |
| Database service | MongoDB image | 7 (`mongo:7`) | Local Compose database. |
| Authentication | jsonwebtoken / bcryptjs / cookie-parser | 9.0.3 / 2.4.3 / 1.4.7 | JWT, password hashes, cookie parsing. |
| Validation | Zod | 3.25.76 | Request and settings validation. |
| Security | Helmet / express-rate-limit / cors | 8.3.0 / 7.5.1 / 2.8.6 | Headers, throttling and CORS. |
| Email | Nodemailer | 10.6.1 | SMTP mailer. |
| Environment | dotenv | 16.6.1 | Environment configuration. |
| Dev orchestration | concurrently | 9.2.5 | Runs API and client together. |
| Styling | CSS, Google Fonts imports | DM Sans, Manrope (remote font imports) | Global styles/design tokens and responsive layouts. |
| Tests | — | — | No test framework/test files found. |
| CI / deployment | — | — | No workflow or deployment configuration found. |

## 4. DATA MODEL

MongoDB collection names are Mongoose model names/pluralizations; relationships use ObjectId references unless noted.

| Collection | Key fields and types | Relations / constraints |
|---|---|---|
| User | `name`, `email`, `passwordHash` strings; `role` enum; email/company verification and referrer approval timestamps; theme; notification preference Map; privacy settings | Identity root. Email unique; role student/referrer/admin. |
| Profile | `userId` ObjectId; `role`; `data` Mixed; optional resume metadata object | `userId → User`, unique. Resume binary stored separately. |
| ReferralRequest | student/referrer ObjectIds; job strings/IDs/URLs; pitch; links array; resume metadata; status enum; timestamps; `statusTimeline[]` | `studentId/referrerId → User`; sparse seed key; partial uniqueness by student/referrer/active job key. |
| MonthlyCapacity | referrer ObjectId; UTC `monthKey`; accepted count; cap number (default 5, min 1, max 20) | `referrerId → User`; unique referrer/month. |
| CapacityWaitlist | student/referrer ObjectIds; notified timestamp | Both → User; unique pair. |
| Notification | user ObjectId; type/title/message; optional request ObjectId; read timestamp | `userId → User`, `requestId → ReferralRequest`. |
| OneTimeToken | user ObjectId; token hash; purpose enum; expiry date | `userId → User`; token hash unique; expiry TTL index. |
| RequestAudit | request ObjectId; from/to status; actor ObjectId/role; note | Request → ReferralRequest; actor → User. |
| RequestCounter | user ObjectId; student active and referrer open counts | User unique. |
| SavedReferrer | student/referrer ObjectIds | Both → User; unique pair. |
| HelpfulFeedback | student/referrer/request ObjectIds; positive boolean; seed key | References User/ReferralRequest; unique student/request. |
| ModerationReport | reporter ObjectId; target type/id; reason/details/status; reviewer/resolution | Reporter/reviewer → User; target may be user or request. |
| SystemState | key string; value Mixed | Unique key; scheduler state. |
| UserBlock | blocker/blocked ObjectIds | Both → User; unique pair. |

## 5. API

All paths below are relative to `/api`. “Authenticated” means valid session cookie; individual handlers additionally enforce role or participant ownership as described.

| Feature | Method | Path | Access | Purpose |
|---|---|---|---|---|
| Health | GET | `/health` | Public | Liveness response. |
| Auth | POST | `/auth/signup` | Public | Create student/referrer. |
| Auth | POST | `/auth/login` | Public, rate-limited | Sign in and set cookie. |
| Auth | POST | `/auth/logout` | Public | Clear cookie. |
| Auth | GET | `/auth/me` | Authenticated | Current user. |
| Auth | POST | `/auth/verify-email` | Public/token | Verify email. |
| Auth | POST | `/auth/resend-verification` | Authenticated | Resend verification. |
| Auth | POST | `/auth/forgot-password` | Public | Request reset link. |
| Auth | POST | `/auth/reset-password` | Public/token | Reset password. |
| Auth | POST | `/auth/change-password` | Authenticated | Change password. |
| Auth | PATCH | `/auth/settings` | Authenticated | Theme/preferences/privacy settings. |
| Auth | DELETE | `/auth/account` | Authenticated | Delete own account. |
| Admin | GET | `/admin/referrers` | Admin | List pending review applications. |
| Admin | PATCH | `/admin/referrers/:id` | Admin | Approve/reject referrer. |
| Admin | GET | `/admin/overview` | Admin | Platform counts. |
| Admin | GET | `/admin/users` | Admin | List users. |
| Admin | DELETE | `/admin/users/:id` | Admin | Remove user and related records. |
| Admin | GET | `/admin/reports` | Admin | List reports. |
| Admin | PATCH | `/admin/reports/:id` | Admin | Update report review status. |
| Admin | GET | `/admin/audit` | Admin | Request audit events. |
| Dashboard | GET | `/dashboard` | Authenticated; role-specific | Dashboard aggregates. |
| Profiles | GET | `/profiles/mine` | Authenticated | Own profile. |
| Profiles | PUT | `/profiles/mine` | Authenticated | Save own profile. |
| Profiles | POST/DELETE | `/profiles/mine/media/:kind` | Authenticated | Upload/remove photo or banner. |
| Profiles | POST/DELETE | `/profiles/mine/resume` | Student | Upload/remove private PDF resume. |
| Profiles | GET | `/profiles/:id` | Authenticated; privacy/role filtered | View profile. |
| Profiles | GET | `/profiles/:id/resume-link` | Approved referrer with access | Issue short-lived resume link. |
| Profiles | GET | `/profiles/:id/resume` | Authenticated; signed/authorized | Fetch private resume. |
| Profiles | POST | `/profiles/:id/helpful` | Student | Submit positive helpful feedback. |
| Discovery | GET | `/discovery/filters` | Student | Filter values. |
| Discovery | GET | `/discovery/saved` | Student | Saved referrers. |
| Discovery | POST/DELETE | `/discovery/saved/:id` | Student | Save/unsave referrer. |
| Discovery | GET | `/discovery/recommended` | Student | Target-based recommendations. |
| Discovery | GET | `/discovery` | Student | Search, filter, sort, paginate approved referrers. |
| Requests | GET | `/requests/eligibility/:referrerId` | Student | Check request eligibility/cap. |
| Requests | POST/DELETE | `/requests/waitlist/:referrerId` | Verified student | Join/leave slot-reopen waitlist. |
| Requests | POST | `/requests` | Verified student | Create request. |
| Requests | GET | `/requests/mine` | Student | Own requests. |
| Requests | GET | `/requests/inbox` | Referrer | Incoming requests with filters. |
| Requests | GET | `/requests/:id` | Participant | Detail; can mark pending request viewed. |
| Requests | POST | `/requests/:id/accept` | Owning referrer | Accept and reserve slot. |
| Requests | POST | `/requests/:id/decline` | Owning referrer | Decline with preset reason. |
| Requests | POST | `/requests/:id/more-info` | Owning referrer | Request more information. |
| Requests | POST | `/requests/:id/referred` | Owning referrer | Mark referral submitted. |
| Requests | PATCH | `/requests/:id/resubmit` | Owning student | Resubmit requested details. |
| Requests | POST | `/requests/:id/withdraw` | Owning student | Withdraw eligible request. |
| Requests | PATCH | `/requests/:id/outcome` | Owning student | Update outcome. |
| Requests | POST | `/requests/:id/resume-link` | Owning referrer | Request resume access link. |
| Requests | GET | `/requests/:id/resume` | Authorized participant/signed | Fetch request resume. |
| Notifications | GET | `/notifications` | Authenticated | List notifications. |
| Notifications | PATCH | `/notifications/read-all` | Authenticated | Mark all read. |
| Notifications | PATCH | `/notifications/:id/read` | Authenticated | Mark one read. |
| Safety | GET | `/safety/blocks` | Authenticated | List own blocks. |
| Safety | POST/DELETE | `/safety/blocks/:id` | Authenticated | Block/unblock user. |
| Safety | POST | `/safety/reports` | Authenticated | Report user/request. |

Count from route declarations: 59 method handlers (combined slash alternatives above represent separate handlers where applicable). The application does not provide generated OpenAPI documentation.

## 6. BUSINESS RULES AS IMPLEMENTED

| Rule | Source behavior |
|---|---|
| Statuses | `pending → viewed → accepted / declined / more-info`; accepted → referred → interview → offer or rejected. `pending/viewed/more-info` may expire (where applicable); pending/viewed/more-info can be withdrawn by student. Resubmit from more-info returns to pending. Terminal declined/expired/withdrawn states do not advance. |
| Slot consumption | Monthly accepted counter is incremented with conditional atomic update only while below cap; cap range 1–20, default 5, cannot be set below accepted count. |
| Open inbox limit | 15 open (`pending`, `viewed`, `more-info`) requests per referrer. |
| Student active limit | 5 active requests, counting pending/viewed/more-info/accepted/referred/interview. |
| Duplicate/cooldown | One active request per student/job/referrer; after decline, same referrer/job is blocked for 14 days. |
| Expiry/reminder | Pending/viewed requests expire after 14 days; referrer reminder is sent at 12 days. Scheduler polls once per minute. |
| Monthly reset | Capacity is keyed by UTC month; scheduler observes month change and initializes the new period/reopening notifications. It is not a day-of-month cron trigger. |
| Profile strength | Profile endpoints/view use 10 equal-weight categories (10% each), rounded to integer. Student: photo, headline, college, about, education, experience, projects, skills, links, certifications. Referrer: photo, headline, company, current role, about, work history, education, domains, referral roles, “what I look for”. |
| Dashboard strength | Dashboard API uses a different 9-field student calculation (headline, about, college, education, projects, skills, experience, target roles, target companies), equally weighted. It does not match the profile strength calculation. |
| Strength nudge | Suggests next 10-point threshold, capped at 100%, using the next category. |
| Trust metrics | Response time averages `respondedAt-createdAt` for records with a response timestamp, converted to days and rounded to one decimal; UI uses coarse “within a day” labels. Handled counts include accepted/declined/more-info/referred/interview/offer/rejected. Acceptance rate uses accepted-or-later statuses divided by handled. Referrals submitted count referred/interview/offer/rejected; interview includes interview/offer; offers count offer. Helpful count is positive-only feedback. |
| Directory sorting | Best match score: target-company match ×5 + target-role match ×3 + referrals submitted (max contribution 10 ×0.05) + helpful count ×0.1; ties use response time then submitted referral count. Fastest responder sorts response time ascending/null last. Most referrals sorts submitted count descending then response. |
| Recommendation | Student target company/role matches; only positive-match candidates are recommended, ordered by the same match score. |

## 7. SECURITY

| Control | Implemented behavior |
|---|---|
| Authentication | JWT in httpOnly cookie; 7-day max age. Cookie uses `SameSite=Lax`, path `/`, and secure flag configurable/production-enabled. |
| Passwords | bcryptjs hashes passwords (12 rounds in auth flow; seed script uses its own seed behavior). |
| Rate limiting | Auth mount: 100 requests / 15 minutes; login: 10 / 15 minutes. |
| Headers/CORS | Helmet enabled; CORS uses configured client URL with credentials; `X-Powered-By` disabled. |
| Validation/errors | Zod on key request payloads; centralized error middleware; JSON body limit 8 MB. Validation coverage is route-specific, not established as universal. |
| Uploads | Resume PDF only, max 5 MB, PDF signature checked. Profile images accept JPEG/PNG/WebP signatures; photo 2 MB, banner 5 MB. |
| Resume privacy | Private storage; short-lived HMAC-signed links (300 seconds); request relationship/approved-referrer checks. |
| Profile media | Public static route with long immutable cache headers; separate from private resumes. |
| Approval | Referrers require account email verification and company email verification or LinkedIn URL, plus admin approval to appear in directory. |
| Abuse controls | Authenticated users can report a user/request and block/unblock users; admin can review reports and delete user profiles. |

## 8. DESIGN SYSTEM

Effective shared CSS variables at the end of the stylesheet (the stylesheet also retains earlier overridden values and hardcoded component exceptions).

| Token | Light | Dark |
|---|---|---|
| `--bg` | `#f1ece2` | `#090909` |
| `--surface` | `#fbf8f1` | `#171515` |
| `--surface-soft` | `#e8e0d5` | `#211d1e` |
| `--ink` | `#35191b` | `#f4ece7` |
| `--muted` | `#6d5655` | `#c7b8b4` |
| `--line` | `#d6c6bc` | `#47383a` |
| `--navy` | `#45171c` | `#090909` |
| `--navy-2` | `#67262c` | `#1b1516` |
| `--orange` (legacy token name) | `#942631` | `#c3323d` |
| `--orange-bright` | `#ae303a` | `#d3444e` |
| `--shadow` | `0 10px 27px rgba(69,23,28,.11)` | `0 14px 34px rgba(0,0,0,.45)` |

| Design item | Implementation |
|---|---|
| Fonts | DM Sans body; Manrope brand/headings; Google Fonts imported remotely. |
| Type sizes | Literal CSS sizes rather than a documented type scale; body 14px, many headings responsive with `clamp()`/media overrides. |
| Spacing/radius | Literal per-component values; no central spacing or radius token scale found. Common card radius around 10–16px, controls 7–10px. |
| Shadows | Shared light/dark shadow token above, plus component-specific shadows. |
| Reusable UI | App shell/sidebar/topbar; brand; buttons/inputs; auth layout; profile cards/sections/editor; directory/recommendation cards; request cards/timeline/action panel; notification bell/popover; dashboards/stat panels; empty/loading/error states; toasts; safety actions. |
| Theme switching | `data-theme` on document root; preference in localStorage and, when signed in, saved via settings API. |
| Breakpoints | Multiple component breakpoints: 1050, 900, 850, 800, 760, 680, 620, 600, 560, 520, 500, 430px. |
| Icons | lucide-react. |

## 9. UX FEATURES IMPLEMENTED

| Feature | Screen(s) | Evidence/status |
|---|---|---|
| Student/referrer onboarding | `/profile/edit` | Student 5 steps; referrer 4 steps, progressive disclosure. |
| Profile strength/nudges | Editor and dashboard | Equal 10-category checklist and next threshold nudge. |
| Live pitch feedback | `/requests/new/:referrerId` | Live count and specificity/job ID feedback. |
| Request preview | Request form | Preview step before submission. |
| Skeleton/loading states | Dashboard, directory, profiles, requests, admin queue | Implemented in source. |
| Toasts | App shell and actions | `aria-live` toast region with timed dismissal. |
| Empty/error states | Directory, inbox, request lists, admin | Implemented in source with retry/error messages in several views. |
| Notification preferences | `/settings`; bell popover | Per-type preferences; bell/read actions. Email delivery depends on SMTP configuration. |
| Request timeline | Request detail/list | Status history shown with timestamps. |
| Student dashboard | `/home` student | Active requests/status, recommended/saved referrers, profile strength, history/outcomes and counts. Four-card KPI strip was removed; dashboard still shows other data. |
| Referrer dashboard | `/home` referrer | Inbox, capacity/slots, work in progress, past outcomes and impact metrics, availability controls. |
| Admin dashboard | `/home` admin | Platform overview, users, reports and audit tabs. |
| PWA | Client public assets | Manifest, icon and service worker exist; registration is production-only. Offline install behavior not tested. |

## 10. ACCESSIBILITY

| Check | Finding |
|---|---|
| Keyboard navigation | Native links/buttons and form controls; skip link in authenticated shell. Full keyboard-only walkthrough was not performed. |
| Focus states | Global `:focus-visible` outlines exist; color is currently red-themed. |
| ARIA | Labels/roles/expanded/current/live attributes appear on menus, notification/toast regions, loaders, and controls. Coverage not independently audited. |
| Alt text | Profile images use names in some views; several avatar/decorative images use empty alt. No complete inventory verified. |
| Skip links | Present in authenticated app shell; not confirmed on every public page. |
| Reduced motion | `prefers-reduced-motion: reduce` CSS rules present. |
| Automated axe audit | Ran `axe-core` WCAG 2.0/2.1/2.2 A/AA tags in Edge on landing, login, signup, and authenticated student directory with live app data. Results are below. |

**Automated axe results** (violations count is rule count; “affected nodes” is the number of elements flagged):

| Page | Violations | Passes | Incomplete/manual review | Findings |
|---|---:|---:|---:|---|
| Landing | 0 | 16 | 2 | No automated violation on the tested light-theme state. |
| Login | 2 | 19 | 1 | `color-contrast` (2 nodes); `target-size` (1 node). |
| Signup | 1 | 19 | 1 | `color-contrast` (1 node). |
| Student directory | 1 | 20 | 2 | `color-contrast` (7 nodes); sample sidebar text `#777f77` on `#fbf8f1` measured 3.89:1. |

**Computed WCAG contrast** (relative luminance formula using final CSS tokens; ratios are calculations separate from axe results):

| Pair | Ratio | WCAG AA normal text (4.5:1) |
|---|---:|---|
| Light main text `#35191b` / page `#f1ece2` | 13.65:1 | Pass |
| Light white button text `#ffffff` / primary `#942631` | 8.14:1 | Pass |
| Light link `#942631` / page `#f1ece2` | 6.91:1 | Pass |
| Light accent `#942631` / navy `#45171c` | 1.85:1 | Fail |
| Dark main text `#f4ece7` / page `#090909` | 17.07:1 | Pass |
| Dark white button text `#ffffff` / primary `#c3323d` | 5.46:1 | Pass |
| Dark link `#c3323d` / page `#090909` | 3.64:1 | Fail for normal text; passes large-text threshold only. |
| Dark accent `#c3323d` / navy surface `#1b1516` | 3.30:1 | Fail for normal text; below 3:1 non-text threshold too. |

## 11. PERFORMANCE

| Measurement | Result |
|---|---|
| Landing Lighthouse performance/accessibility/best-practices/SEO | 90 / 100 / 96 / 91, respectively; Edge/Lighthouse against the running Vite development server at 1440×1000. |
| Directory Lighthouse performance/accessibility/best-practices/SEO | 52 / 89 / 100 / 91, respectively; Edge/Lighthouse against the running Vite development server with authenticated student session. |
| Landing Lighthouse observations | Total blocking time 420 ms; max potential FID 310 ms; CLS 0.039; TTI 19.1 s; transfer weight 3,415 KiB. Lighthouse reported console errors and invalid `robots.txt` (8 errors). |
| Directory Lighthouse observations | LCP 20.0 s; TBT 460 ms; CLS 0.221; TTI 20.0 s; transfer weight 3,448 KiB. Lighthouse flagged contrast, unlabeled selects, invalid `robots.txt` (8 errors), and dev-build payload/unused code. |
| Production client build | `npm run build` succeeded with Vite 6.4.6. |
| Emitted bundle | JS 303.59 kB (87.93 kB gzip); CSS 106.60 kB (20.59 kB gzip); HTML 0.73 kB (0.43 kB gzip). These are emitted asset sizes, not total transfer/runtime measurements. |

## 12. TESTING AND CI

| Item | Result |
|---|---|
| Automated tests | No test files or test scripts/framework found (0 located). |
| CI | No `.github/workflows` or other CI configuration found. |
| Build check | Client production build passes. |
| API/integration tests | Not run; no test suite found. Live health endpoint returned HTTP 200 and API reported a MongoDB connection. |

## 13. IMPLEMENTATION STATS

| Metric | Count/method |
|---|---|
| Client source lines | Approximately 617 lines across JS/JSX/CSS files, `Measure-Object -Line`. |
| Server source lines | Approximately 1,312 lines across `server/src/**/*.js`, same method. |
| Named client components | Approximately 53 based on source declaration grep; includes small UI/helper components. |
| Client route declarations | 17 explicit route patterns plus protected wildcard; dashboard subviews are tabs, not routes. |
| API route handlers | 59 Express route declarations. |
| Mongoose collections/models | 14. |

## 14. SPEC COVERAGE

Status reflects source presence plus the live routes exercised during this inspection.

| PROJECT_SPEC feature | Status | Note |
|---|---|---|
| Student/referrer/admin roles | Done | Roles and UI/API guards present. |
| Signup/login/email verification/password reset/change/delete | Done | Implemented with cookie auth and mailer abstraction. |
| College email allowlist/default domain | Done | Environment-configurable; default configured in server settings. |
| Referrer company/LinkedIn verification and admin approval | Partial | Approval requires verified account email and company-email verification or LinkedIn URL; LinkedIn identity itself is not externally verified. |
| User settings/privacy/theme | Done | Preferences and theme settings routes/UI. |
| Student profile fields | Partial | Main sections/editor present; some optional spec fields are represented through flexible profile data, not all independently validated. |
| Referrer profile fields/preferences | Partial | Main sections/editor present; profile fields are flexible Mixed data. |
| Resume PDF privacy/access | Done | Local private storage and 5-minute signed access path in source. Runtime access not exercised. |
| Profile photo/banner upload | Done | Type/signature and size checks; public media storage. |
| Profile strength and nudges | Done | Ten equal-weight checklist categories, rounded percentage. |
| Directory search/filter/sort/pagination | Done | Query supports filters, sorting and pagination in source. |
| Saved/recommended referrers | Done | Persistence and target company/role scoring. |
| Referrer trust metrics | Done | Computed from request/feedback records; seeded request activity and aggregate values were visible on the live referrer dashboard. |
| Request form/preview/edit/resubmit/withdraw | Done | UI and API paths present. |
| Request status flow/audit/outcomes | Done | Status timeline/audit writes and student outcome update. |
| Atomic cap, monthly capacity, pause/availability | Done | Atomic accepted counter, capacity constraints and availability logic present. |
| Pending inbox limit/student limit/duplicate/cooldown | Done | Server-side checks present. |
| Expiry/reminder | Partial | In-process 60-second polling scheduler rather than durable external cron; no runtime test. |
| Notifications/email preferences | Done | In-app types/preferences; email attempted asynchronously when configured. |
| Admin approval/users/reports/stats/audit | Done | Admin views and API actions present. |
| Report/block | Done | Authenticated actions and admin report review. |
| Landing page | Done | Student/referrer value propositions and trust cues. |
| Responsive layout/dark theme | Done | CSS media rules and theme toggle present; screenshots verify selected desktop light/dark and 390px landing/directory views, not every route/device combination. |
| Skeleton/toast/empty/error states | Done | Source implementations in major flows; not every edge case was runtime inspected. |
| Accessibility requirements | Partial | Focus, skip link, reduced motion, and ARIA exist; axe/Lighthouse found contrast issues and Lighthouse found unlabeled selects. |
| PWA | Partial | Manifest/service worker and production registration exist; install/offline behavior unverified. |
| MongoDB Atlas/cloud file storage | Not implemented | Local MongoDB Compose and local disk storage only. |
| Dockerized app / deployment | Partial | Compose provides MongoDB only; no client/server containers or hosted deployment configuration. |
| GitHub Actions CI | Not implemented | No workflow present. |
| API/UI tests | Not implemented | No test suite found. |
| Error tracking | Not implemented | No error-tracking integration found. |

**Known limitations / sensible future work:** dashboard and profile strength use different field sets; add automated API/UI tests for race conditions and limits; add CI; fix low-contrast navigation text and unlabeled selects; improve Lighthouse performance in a production build (the live checks used Vite development mode); use durable scheduled jobs and hosted file storage for deployment; externally verify LinkedIn/company claims; add error tracking and deployment manifests.

## 15. DEMO DATA

| Data | Seed source | Count / marker |
|---|---|---|
| Referrers | `server/src/scripts/seed.js` | 25 seed definitions. |
| Students | Same script | 15 seed definitions. |
| Requests/activity | Same script | 90 deterministic activity/request definitions. |
| Helpful feedback | Same script | Up to 28 candidate records; only records meeting the script’s status conditions are created. |
| Admin | Admin seed/reset scripts | One configured admin account. |
| Flagging | User/request records | No dedicated `isDemo` field; demo accounts are identified by seeded email domains and records use deterministic `seedKey` values. |
| Seed execution | Performed during live audit | Script reported 25 referrers, 15 students, and 90 referral activity records. Existing local accounts/data also remained; not a total database count. |

## SCREENSHOTS

Demo data was loaded from `server/src/scripts/seed.js`. Full-page desktop captures use 1440px width; mobile captures use a 390×844 viewport. Student dashboard, request list/detail, referrer dashboard/inbox/review, and admin views were inspected live in authenticated sessions. Two attempted student screenshots captured an API outage skeleton and an expired login screen; those misleading files are removed and not represented as valid captures. The live student request list showed seeded activity; the inspected detail showed a viewed request with one timeline event.

| Requested screenshot | Status / what it would show |
|---|---|
| `landing-desktop-light.png` | Full landing page, desktop light theme. |
| `landing-desktop-dark.png` | Full landing page, desktop dark theme. |
| `login-desktop.png` | Sign-in page, desktop. |
| `login-error-state-desktop.png` | Sign-in error state after an invalid demo credential. |
| `signup-desktop.png` | Student signup form, desktop. |
| `signup-referrer-desktop.png` | Signup form with referrer role selected. |
| `student-dashboard-desktop-dark.png` | Student dashboard capture, dark theme, with seeded requests and recommendations. |
| `student-dashboard-desktop.png` | Not included: captured API-unavailable skeleton/toasts and was removed as invalid. Student dashboard was inspected live in the authenticated browser. |
| `student-onboarding-desktop.png` | Student profile editor/onboarding first step. |
| `student-profile-desktop.png` | Seeded student profile page. |
| `referrer-profile-desktop.png` | Seeded referrer public profile. |
| `directory-desktop.png` | Referrer directory with recommendations and filters. |
| `directory-desktop-dark.png` | Directory in dark theme. |
| `directory-empty-state-desktop.png` | Directory empty state after a no-match search. |
| `request-form-live-pitch-desktop.png` | Referral request form with sample pitch and live feedback. |
| `request-preview-desktop.png` | Request preview before sending; no request was submitted. |
| `notifications-desktop.png` | Student dashboard with notification popover open; two unread expired-request notifications were visible. |
| `landing-mobile-390.png` | Landing page, 390px mobile viewport. |
| `student-dashboard-mobile-390.png` | Not included: captured sign-in page, removed as invalid. Only landing and directory mobile screenshots are valid. |
| `directory-mobile-390.png` | Directory, 390px mobile viewport. |
| `referrer-dashboard-desktop.png` | Referrer overview with slots, incoming/in-progress requests, and impact metrics. |
| `referrer-inbox-desktop.png` | Referrer inbox with a pending student request. |
| `referrer-review-status-actions-desktop.png` | Referrer request review and accept/decline/more-info actions. |
| `request-status-timeline-desktop.png` | Not included: no valid screenshot file. A live request detail was inspected; timeline showed a viewed event. |
| `admin-dashboard-desktop.png` | Admin overview with live platform counts and report summary. |
| `admin-referrer-review-desktop.png` | Admin referrer review page; inspected page displayed approved referrer records. |
| `cap-reached-state-desktop.png` | Not included: captured sign-in screen and removed as invalid. Cap-reached state was not observed. |

