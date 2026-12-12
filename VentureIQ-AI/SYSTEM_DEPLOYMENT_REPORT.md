# System Deployment Report (v2.0, security-hardened)

**Project:** VentureIQ AI, a startup idea validation app
**Repository:** https://github.com/Prajay001/ssdproject
**Staging site:** https://foundryaii.netlify.app
**Stack:** Next.js 15.5 (App Router) · React 19 · TypeScript · Tailwind CSS · Supabase (Auth + PostgreSQL) · Netlify

> Version 1 of this document described a browser-only demo (localStorage data, any password accepted)
> and listed security controls that were not in the code. Version 2 matches the code in this repository.

## 1. Architecture

```
Browser (Next.js pages)
  │  public anon key only; every table protected by Row Level Security
  ▼
Netlify (Next.js server)
  ├─ middleware.ts ........ checks the Supabase session on every protected page and /api call
  ├─ /api/analyze ......... auth → rate limit → size cap → Zod validation → consume_ai_credits() → AI → save
  ├─ /api/user, /api/reports  auth + validation, RLS-scoped queries
  └─ OPENAI_API_KEY ....... server-only secret (optional; built-in engine used without it)
  ▼
Supabase
  ├─ Auth ................. email/password, Google OAuth, password reset
  └─ PostgreSQL ........... 11 tables, owner-only RLS, credits changed only by a SECURITY DEFINER function
```

## 2. Setting up a new environment

1. **Supabase:** create a project. In *SQL Editor*, run `database/schema.sql` once.
2. **Supabase Auth → URL Configuration:** Site URL = your Netlify URL; add
   `https://<your-site>/auth/callback` to Redirect URLs.
3. **Supabase Auth → Providers:** Email is on by default. Google is optional (needs a Google OAuth client).
4. **Netlify → Site configuration → Environment variables:** add
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and optionally `OPENAI_API_KEY`.
   Never add the Supabase `service_role` key.
5. **Deploy:** push to `main` (or *Deploys → Trigger deploy*).
6. **Demo accounts:** *Supabase → Authentication → Users → Add user* (tick *Auto Confirm User*).
   Each new account starts with 500 AI credits.

## 3. Local development

```bash
git clone https://github.com/Prajay001/ssdproject.git && cd ssdproject
npm ci
cp .env.example .env.local   # fill in the Supabase values
npm run dev                  # http://localhost:3000
```

## 4. Security controls in this release

See `SECURITY.md` for the finding-by-finding list. In short: real authentication with
server-side session checks, owner-only Row Level Security on all tables, server-side
credits, strict input validation with size and rate limits, CSV formula neutralisation,
security headers, no stored customer API keys, and a CI pipeline that fails on
high/critical dependency vulnerabilities.

## 5. Verification

```bash
npm run audit:prod   # 0 high/critical vulnerabilities
npm run typecheck    # 0 type errors
npm test             # unit + database RLS tests
npm run build        # production build
```
