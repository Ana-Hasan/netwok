# Netwok

**A people-first referral network for students, graduates, alumni, and working professionals.** Netwok helps students find relevant, verified referrers and send thoughtful requests tied to a real role. Referrers can decide who and when they help, while both sides can follow the request through to an outcome.

Profiles are central to the experience: a student shares their goals and work, and a referrer shares their experience, preferences, availability, and track record. Referrals happen on the company’s own application process; Netwok makes the introduction and keeps the people involved informed.

## How it fits together

```mermaid
flowchart LR
    Student[Student] -->|Searches and saves| Directory[Verified referrer directory]
    Directory -->|Recommended matches| Student
    Student -->|Role, pitch, profile and resume| Request[Referral request]
    Request -->|Review and decision| Referrer[Referrer]
    Referrer -->|Accept, decline or ask for details| Request
    Referrer -->|Marks referral submitted| Request
    Student -->|Updates interview or outcome| Request
    Request -->|Trust signals and notifications| Both[Student and referrer]
    Admin[Admin] -->|Approves referrers and moderates| Directory
```

## Product areas

### Student experience

- Build a structured profile with education, experience, projects, skills, links, goals, photo, and banner.
- Find approved referrers using search, company, role, batch, domain, availability, and response-time filters. Sort by match, response speed, or referrals; save people and see recommendations based on target roles and companies.
- Submit a role-specific referral request with a short pitch, job link or ID, optional links, and a private resume. Review it before sending, then track its status and timeline.
- Respond to requests for more information, withdraw before acceptance, join a waitlist when capacity is full, and update interview or final outcomes.
- See profile-strength suggestions, saved referrers, recommendations, request history, and progress from the dashboard.

### Referrer experience

- Present work history, education, domains, referral preferences, verification, availability, and capacity on a public profile.
- Review incoming requests with the job details, student profile, pitch, and resume shared for that request.
- Accept, decline with a preset reason, or ask for more information. After acceptance, mark the referral submitted and follow student-reported outcomes.
- Set availability and a monthly referral cap. Slots are consumed on acceptance; open inbox size is limited to prevent overload.
- View real activity signals such as response time, requests handled, referrals made, interviews, offers, and positive “helpful” feedback.

### Admin and community safety

- Review referrer applications and approve or reject them. Only email-verified, approved referrers appear in discovery.
- View platform activity, manage accounts, inspect reports, and review the request audit trail.
- Report or block users and report requests. Resume access is limited to the referrer connected to a student’s request and uses short-lived signed links.

## Request lifecycle

```mermaid
stateDiagram-v2
    [*] --> Pending: Student submits
    Pending --> Viewed: Referrer opens request
    Viewed --> Accepted: Accept
    Viewed --> Declined: Decline with reason
    Viewed --> MoreInfo: Ask for details
    Pending --> Accepted: Accept
    Pending --> Declined: Decline with reason
    Pending --> MoreInfo: Ask for details
    MoreInfo --> Pending: Student edits and resubmits
    Accepted --> Referred: Referrer submits referral
    Referred --> Interview: Student reports interview
    Interview --> Offer: Student reports offer
    Interview --> Rejected: Student reports rejection
    Pending --> Expired: No response in 14 days
    Viewed --> Expired: No response in 14 days
```

Every status change is recorded in the request timeline and audit log. Server-side rules enforce active-request limits, duplicate prevention, decline cooldowns, inbox limits, capacity, and race-safe slot acceptance. In-app notifications and configurable email delivery keep both sides up to date.

## Platform overview

```mermaid
flowchart TB
    Browser[React application\nVite · responsive UI · PWA]
    API[Node.js and Express API\nvalidation · auth · business rules]
    Mongo[(MongoDB\nMongoose models)]
    Private[Private resume storage\nsigned, time-limited access]
    Public[Public profile media\nphoto and banner files]
    Mailer[Mailer abstraction\nSMTP or development logging]
    Jobs[Scheduled request jobs\nreminders · expiry · capacity reset]
    Browser <-->|JSON API · httpOnly session cookie| API
    API <--> Mongo
    API --> Private
    API --> Public
    API --> Mailer
    Jobs --> Mongo
    Jobs --> Mailer
```

## Technology

- **Frontend:** React, Vite, React Router, shared responsive design system, light and dark themes, accessible focus and loading states.
- **Backend:** Node.js, Express, Mongoose, schema validation, role guards, rate limiting, Helmet, and centralized error handling.
- **Authentication:** JWT sessions in httpOnly cookies, email verification, password reset, and role-based access for students, referrers, and admins.
- **Email:** Nodemailer through an SMTP-configured mailer abstraction, with console-link fallback for local development.
- **Files:** Private PDF resume storage is separate from publicly served profile photos and banners. Uploads are type- and size-checked.

## Design principles

- Put the most useful information first, and keep onboarding progressive.
- Make trust and availability visible before a student sends a request.
- Let referrers evaluate a request on one screen, with the context they need.
- Keep private information private, make status changes explicit, and make empty, loading, and error states understandable.
- Use the shared cream, red, and near-black visual palette throughout the app.
