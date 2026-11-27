# Netwok

Referral platform monorepo. Implemented blocks: the shared React app shell, account/authentication, and student/referrer profile systems from `PROJECT_SPEC.md`.

## Requirements

- Node.js 20+
- MongoDB 6+ (local or Atlas)

## Run locally

1. Copy `.env.example` to `.env` and set `JWT_SECRET`, `ADMIN_PASSWORD`, and `MONGODB_URI` if needed (the default is local MongoDB at `127.0.0.1:27017`).
2. Run `npm install` from the repository root.
3. Start Docker Desktop, then run `npm run dev:db` to start the local MongoDB container. If you already run MongoDB locally or use Atlas, skip this step and set `MONGODB_URI` accordingly.
4. Run `npm run dev`; the client runs at `http://localhost:5173` and the API at `http://127.0.0.1:4100`. The Vite client proxies `/api` to the backend, so cookies and sign-in work on `localhost`, `127.0.0.1`, or a local network address.

The API seeds the admin account from `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` if there is no admin yet. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, and `CLIENT_URL` to send email with Nodemailer; if SMTP settings are incomplete, verification and reset links are logged to the API terminal. Notification emails follow the user's in-app notification preferences. Configure `COLLEGE_EMAIL_DOMAINS` as a comma-separated list (defaults to `thapar.edu`). Use `COOKIE_SECURE=true` behind HTTPS in production.

Students and referrers can edit their profiles through a stepped onboarding flow and view a formatted profile page. Student resumes are PDF-only (5 MB limit), stored in `server/private-uploads` by default (or `PRIVATE_STORAGE_DIR`), and served only through five-minute signed links after a matching referral-request relationship exists. The referral request workflow will create that relationship in its build block.

Student discovery is at `/discover`: search/filter/sort, recommendations from student profile targets, and persistent saved referrers are backed by the API. Referrer trust signals aggregate referral activity and positive helpful feedback. Only email-verified, admin-approved referrers enter the directory.

To load demo data, start MongoDB and run `npm run seed`. The seed adds 25 approved referrers, 15 students, and realistic request/outcome activity; seeded accounts share the password `NetwokDemo2026!` unless `DEMO_PASSWORD` is set. Demo emails use `@demo.netwok.app` and `@students.demo.netwok.app`.

## Structure

- `client/`: Vite + React app, role-aware navigation, guarded routes, auth flows, theme, toasts, and settings.
- `server/`: Express API, Mongoose models, auth middleware, validation, rate limiting, and mailer adapter.
