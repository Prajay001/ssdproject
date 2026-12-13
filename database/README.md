# Database

- `schema.sql`: run once in a **new** Supabase project (SQL Editor). It creates the
  tables, owner-only Row Level Security, the sign-up trigger and `consume_ai_credits()`.
- `seed.sql`: explains how to create demo users (through Supabase Auth, not SQL).

The rules in `schema.sql` are tested by `tests/rls.test.ts` (`npm test`), which runs the
file in an in-memory PostgreSQL with a stand-in for Supabase's `auth` schema and roles.
