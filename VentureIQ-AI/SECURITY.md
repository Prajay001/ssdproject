# VentureIQ AI: security notes (v2.0, hardened)

This release fixes all ten findings from the December 2026 ethical hacking
assessment (Dhruv Patel, Priyank Vora, Meet Sevani).

| ID | Finding | Fix | Where |
|----|---------|-----|-------|
| SC-01 | Login never checked credentials | Supabase Auth (email/password, Google OAuth); middleware checks the session on every protected page and API call | `middleware.ts`, `app/(auth)/*`, `app/auth/callback` |
| SC-02 | Credits/reports trusted from localStorage | All data in Supabase; credits only change through `consume_ai_credits()` on the server | `lib/supabase/client.ts`, `app/api/analyze`, `database/schema.sql` |
| SC-03 | CSV formula injection | Cells starting with `= + - @` (or tab/CR) get a `'` prefix | `lib/export/csv.ts` |
| SC-04 | Wildcard remote image hosts | `images.remotePatterns` removed (app uses no remote images) | `next.config.ts` |
| SC-05 | API routes without auth/validation/limits | Auth check, strict Zod schemas, 16 KB body cap, 5 requests/min/user, generic errors | `app/api/*`, `lib/security/*` |
| DB-01 | `USING (true)` policies | Owner-only policies on all 11 tables | `database/schema.sql` |
| DB-02 | Plaintext customer OpenAI keys | Column and UI removed; server-only key | `database/schema.sql`, settings page |
| DB-03 | 7 tables without RLS | RLS enabled with parent-ownership policies | `database/schema.sql` |
| OP-01 | No security headers | CSP, HSTS, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, COOP | `next.config.ts` |
| OP-02 | No dependency audit | Next.js 15.1.7 → 15.5.29, PostCSS override, `npm audit` gate in CI | `package.json`, `.github/workflows/security.yml` |

## How to verify

```bash
npm ci
npm run audit:prod   # 0 high/critical vulnerabilities
npm run typecheck
npm test             # unit tests + database RLS tests
npm run build
```

## Reporting a problem

Email the maintainers instead of opening a public issue.
