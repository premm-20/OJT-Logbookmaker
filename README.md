# OJT Logbook Maker

Makes a filled-in OJT (On-the-Job Training) logbook PDF. Upload a PRD to have every working day
written by AI, or paste your own daily notes to have them sorted into the logbook sections. There is
no sign-in; instead the whole site is behind a PIN (`SITE_PIN`), so only people who know it can use it.

## Features

- **Write from a PRD** — one entry per working day between the start and end dates, Monday to
  Saturday. The logbook has 75 day pages; when the dates have more working days than that, a few
  Saturdays (spread evenly) are skipped so the logbook still ends on the end date.
- **Sort pasted notes** — your own daily notes are mapped into the five logbook sections.
- **Edit every day** before downloading.
- **Edit pages** — thumbnails of every page; delete pages, add images as new pages, drag pages to
  reorder. Preview and Download include these edits.
- **Cover details** — location, industry partner and department start filled in with the defaults
  in `src/lib/logbook-defaults.ts`, and can be changed.
- **Your own AI key** — optional; used when the site's keys hit their limit. Kept in the browser only.
- **Admin portal** (`/admin`) — password only. Lists every request (details, instructions, PRD or notes).

## Tech Stack

| Layer     | Technology                                   |
| --------- | -------------------------------------------- |
| Framework | Next.js 16 (App Router, `proxy.ts`)          |
| Language  | TypeScript                                   |
| Styling   | Tailwind CSS v4                              |
| Database  | Neon Serverless PostgreSQL                   |
| AI        | Google Gemini, OpenRouter free models        |
| PDF       | pdf-lib (building), pdf.js (page thumbnails) |

## Setup

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
```

### Environment variables

```env
SITE_PIN=1234                             # asked for before anything else; nobody gets in when unset
ADMIN_PASSWORD=long_unique_password       # admin portal; admin login is refused when unset
AUTH_SECRET=long_random_string            # optional: signs the admin token
DATABASE_URL=postgresql://user:password@ep-xyz.neon.tech/neondb?sslmode=require
GEMINI_API_KEYS=key_one,key_two           # one or more, comma separated
OPENROUTER_API_KEYS=key_one               # optional backup pool
```

The app builds without any of these, but the site stays locked until `SITE_PIN` is set. Without `DATABASE_URL` requests are not saved (the logbook is
still made); without AI keys, users paste their own key on the page.

### Database

Create a database at [neon.tech](https://neon.tech) and put its connection string in `DATABASE_URL`.
The app creates its tables on first use:

| Table | Holds |
|---|---|
| `logbook_submissions` | Every request: details, instructions, PRD or notes |
| `guest_profiles` | Name, university email and cover details; deleted 7 days after last use |
| `prd_uploads` | The latest PRD per guest profile (file up to 3.5 MB and its text) |
| `app_users`, `edited_pdfs` | Accounts and saved PDFs from when the app had sign-in; shown in the admin portal |

Logbook PDFs are built in the browser from `public/templates/OJT_Logbook.pdf` (slimmed with
`node scripts/slim-template.mjs`), so they never pass through a Vercel function.

### AI keys

AI requests are spread across a pool of keys (`src/lib/ai.ts`). When a key hits its rate limit it
rests and the next key takes over. Gemini keys are tried first, then OpenRouter.

1. Gemini: create keys at [Google AI Studio](https://aistudio.google.com/app/apikey). Free quota is
   per Google Cloud project, so create each key in its own project.
2. OpenRouter (optional): create a key at [openrouter.ai/keys](https://openrouter.ai/keys). Only
   models ending in `:free` are used, so you are never charged.

Logbooks are written in 8-day chunks at the same time, so even 75 days take about 15-25 seconds.

## Project Structure

```
src/
├── app/
│   ├── page.tsx                  # Home: the logbook maker (try/page.tsx)
│   ├── try/page.tsx              # Logbook maker: details, PRD or notes, dates, result
│   ├── pin/page.tsx              # PIN screen shown before anything else
│   ├── admin/page.tsx            # Admin portal
│   ├── api-key/page.tsx          # Add your own AI key
│   └── api/                      # generate-from-prd, extract-logbook, submissions, prd, admin/*
├── components/
│   ├── pdf-page-editor.tsx       # Edit pages: thumbnails, delete, add images, drag to reorder
│   ├── admin-panel.tsx           # Admin portal UI
│   └── api-key-card.tsx          # Optional AI key box
├── lib/
│   ├── working-days.ts           # Working days, skipping Saturdays to fit the pages
│   ├── logbook-defaults.ts       # Default location, industry partner, department
│   ├── pdf-generator.ts          # Builds the logbook PDF in the browser
│   ├── logbook-stamp.ts          # Stamps details and entries onto the template
│   ├── pdf-page-plan.ts          # Applies page edits to the PDF
│   ├── pdf-render.ts             # Page thumbnails
│   ├── auth/                     # Admin token, rate limiting, email checks
│   └── ai.ts                     # AI key pool
└── proxy.ts                      # PIN gate for every page and API; old links go home
```

## Deployment

Deployed on [Vercel](https://vercel.com). Add the environment variables above under
Settings > Environment Variables. Every push to `main` redeploys.

## License

MIT
