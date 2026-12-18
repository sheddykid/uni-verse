# UNI-VERSE

UNI-VERSE is an independently operated learning platform for Covenant University students. It brings course resources and study tools together in one place; it is not an official university service.

- **Live site:** [uni-verse.site](https://uni-verse.site)
- **Repository:** [github.com/sheddykid/uni-verse](https://github.com/sheddykid/uni-verse)

## Features

- Student registration, email verification, sign-in, and password recovery
- Department-based course browsing, notes, and past questions
- Quizzes, flashcards, and saved study summaries
- Uploaded course videos and YouTube tutorials
- Administrator tools for managing courses, resources, and student accounts

AI summary generation may be temporarily unavailable; saved summaries remain accessible.

## Tech stack

- HTML, CSS, and JavaScript ES modules
- Supabase Auth, Postgres, and Storage
- Vercel serverless functions for APIs
- Cloudflare R2 for uploaded videos

## Run locally

The static site can be served locally with Python:

```bash
git clone https://github.com/sheddykid/uni-verse.git
cd uni-verse
python -m http.server 5500
```

Open [http://localhost:5500](http://localhost:5500). A local web server is required for JavaScript modules.

To run or modify the Vercel API functions, install Node.js 22 and the project dependencies:

```bash
npm install
```

## Configuration

The Supabase project URL and publishable key are configured in `assets/js/supabase.js`. Backend integrations require their respective secrets in the hosting provider's environment settings. Never commit service-role keys, storage credentials, or AI provider keys.

## Deployment

The site is deployed to [Vercel](https://uni-verse.site) and [GitHub Pages](https://sheddykid.github.io/uni-verse/). Vercel is required for serverless API features; GitHub Pages serves the static frontend.

GitHub Actions deploys the site to GitHub Pages when changes are pushed to `main`. The repository also includes JavaScript syntax checks and a full-site Lighthouse workflow.

## Project structure

```text
assets/       Frontend styles and JavaScript modules
api/          Vercel serverless API functions
supabase/     Database migrations and Edge Functions
scripts/      Development and audit scripts
.github/      Deployment, checks, and audit workflows
```

## Security

Frontend role checks are for navigation only. Enforce access with Supabase Row Level Security and storage policies, and keep private credentials in server-side environment settings.
