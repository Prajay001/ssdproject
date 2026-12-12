/**
 * Database security tests. Runs the real database/schema.sql in an in-memory
 * PostgreSQL (PGlite) with a small stand-in for Supabase's auth schema and
 * roles, then checks every Row Level Security rule as different users.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const A = "11111111-1111-1111-1111-111111111111"; // auth user A
const B = "22222222-2222-2222-2222-222222222222"; // auth user B
let db: PGlite;

// Stand-in for the parts of Supabase the schema depends on.
const SUPABASE_STUB = `
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (id UUID PRIMARY KEY, email TEXT, raw_user_meta_data JSONB DEFAULT '{}');
  CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS
    $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
  GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
  -- Supabase's default: every new table/function is granted to both roles.
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
`;

async function as(role: "anon" | "authenticated", sub: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${sub ?? ""}', false); SET ROLE ${role};`);
  try {
    return await db.query<any>(sql, params);
  } finally {
    await db.exec("RESET ROLE;");
  }
}

async function denied(p: Promise<unknown>) {
  try {
    await p;
    return false;
  } catch {
    return true;
  }
}

const report = (name: string) => JSON.stringify({ ideaInput: { name } });

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUB);
  await db.exec(readFileSync(process.env.SCHEMA_FILE || join(__dirname, "..", "database", "schema.sql"), "utf8"));
  // Sign-ups (the trigger creates each profile with 500 credits)
  await db.exec(`INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
    ('${A}', 'a@test.dev', '{"full_name":"Alice"}'), ('${B}', 'b@test.dev', '{"full_name":"Bob"}');`);
  await as("authenticated", A, `INSERT INTO public.reports (startup_name, report_json) VALUES ('Alpha', $1)`, [report("Alpha")]);
  await as("authenticated", B, `INSERT INTO public.reports (startup_name, report_json) VALUES ('Bravo', $1)`, [report("Bravo")]);
}, 60_000);

describe("sign-up trigger", () => {
  it("creates a profile with 500 credits for each new account", async () => {
    const r = await db.query<any>("SELECT email, full_name, ai_credits FROM public.users ORDER BY email");
    expect(r.rows).toEqual([
      { email: "a@test.dev", full_name: "Alice", ai_credits: 500 },
      { email: "b@test.dev", full_name: "Bob", ai_credits: 500 },
    ]);
  });
});

describe("logged-out (anon) access", () => {
  it("cannot read users or reports", async () => {
    expect(await denied(as("anon", null, "SELECT * FROM public.users"))).toBe(true);
    expect(await denied(as("anon", null, "SELECT * FROM public.reports"))).toBe(true);
  });
  it("cannot write reports", async () => {
    expect(await denied(as("anon", null, `INSERT INTO public.reports (startup_name, report_json) VALUES ('x', '{}')`))).toBe(true);
  });
  it("cannot call consume_ai_credits", async () => {
    expect(await denied(as("anon", null, "SELECT public.consume_ai_credits(20)"))).toBe(true);
  });
  it("cannot read any of the 7 report detail tables", async () => {
    for (const t of ["competitors", "swot", "investor_scores", "market_analysis", "revenue_models", "business_canvas", "startup_ideas"]) {
      expect(await denied(as("anon", null, `SELECT * FROM public.${t}`)), t).toBe(true);
    }
  });
});

describe("signed-in users only see their own data", () => {
  it("user A sees only A's profile", async () => {
    const r = await as("authenticated", A, "SELECT email FROM public.users");
    expect(r.rows).toEqual([{ email: "a@test.dev" }]);
  });
  it("user A sees only A's reports", async () => {
    const r = await as("authenticated", A, "SELECT startup_name FROM public.reports");
    expect(r.rows).toEqual([{ startup_name: "Alpha" }]);
  });
  it("user A cannot delete user B's report", async () => {
    const r = await as("authenticated", A, "DELETE FROM public.reports WHERE startup_name = 'Bravo' RETURNING id");
    expect(r.rows).toHaveLength(0);
    const still = await db.query<any>("SELECT count(*)::int AS n FROM public.reports WHERE startup_name = 'Bravo'");
    expect(still.rows[0].n).toBe(1);
  });
  it("user A cannot create a report owned by user B", async () => {
    const bId = (await db.query<any>(`SELECT id FROM public.users WHERE auth_id = '${B}'`)).rows[0].id;
    expect(
      await denied(as("authenticated", A, `INSERT INTO public.reports (user_id, startup_name, report_json) VALUES ($1, 'Fake', '{}')`, [bId]))
    ).toBe(true);
  });
  it("user A cannot add detail rows to user B's report", async () => {
    const bReport = (await db.query<any>("SELECT id FROM public.reports WHERE startup_name = 'Bravo'")).rows[0].id;
    expect(await denied(as("authenticated", A, `INSERT INTO public.competitors (report_id, name, type) VALUES ($1, 'x', 'Direct')`, [bReport]))).toBe(true);
  });
  it("user A cannot log history against user B's report", async () => {
    const bReport = (await db.query<any>("SELECT id FROM public.reports WHERE startup_name = 'Bravo'")).rows[0].id;
    expect(
      await denied(as("authenticated", A, `INSERT INTO public.history (report_id, action_type, description) VALUES ($1, 'Deleted', 'x')`, [bReport]))
    ).toBe(true);
  });
});

describe("credits cannot be edited by users", () => {
  it("user A cannot set their own ai_credits", async () => {
    expect(await denied(as("authenticated", A, "UPDATE public.users SET ai_credits = 999999"))).toBe(true);
  });
  it("user A cannot change their own plan", async () => {
    expect(await denied(as("authenticated", A, "UPDATE public.users SET plan_tier = 'Enterprise'"))).toBe(true);
  });
  it("user A can change their own name", async () => {
    const r = await as("authenticated", A, "UPDATE public.users SET full_name = 'Alice R' RETURNING full_name");
    expect(r.rows).toEqual([{ full_name: "Alice R" }]);
  });
  it("user A cannot rename user B", async () => {
    const r = await as("authenticated", A, `UPDATE public.users SET full_name = 'hacked' WHERE auth_id = '${B}' RETURNING id`);
    expect(r.rows).toHaveLength(0);
  });
});

describe("consume_ai_credits()", () => {
  it("subtracts 20 credits from the caller only", async () => {
    const r = await as("authenticated", A, "SELECT public.consume_ai_credits(20) AS remaining");
    expect(r.rows[0].remaining).toBe(480);
    const b = await db.query<any>(`SELECT ai_credits FROM public.users WHERE auth_id = '${B}'`);
    expect(b.rows[0].ai_credits).toBe(500);
  });
  it("refuses negative or huge amounts (no minting credits)", async () => {
    expect(await denied(as("authenticated", A, "SELECT public.consume_ai_credits(-1000)"))).toBe(true);
    expect(await denied(as("authenticated", A, "SELECT public.consume_ai_credits(0)"))).toBe(true);
    expect(await denied(as("authenticated", A, "SELECT public.consume_ai_credits(101)"))).toBe(true);
  });
  it("never goes below zero and returns -1 when credits run out", async () => {
    let last = 0;
    for (let i = 0; i < 30; i++) {
      last = (await as("authenticated", A, "SELECT public.consume_ai_credits(20) AS r")).rows[0].r;
    }
    expect(last).toBe(-1);
    const a = await db.query<any>(`SELECT ai_credits FROM public.users WHERE auth_id = '${A}'`);
    expect(a.rows[0].ai_credits).toBe(0);
  });
});

describe("schema hygiene", () => {
  it("no table stores customer API keys", async () => {
    const r = await db.query<any>(
      "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND (column_name ILIKE '%api_key%' OR column_name ILIKE '%openai%' OR column_name ILIKE '%secret%' OR column_name ILIKE '%token%')"
    );
    expect(r.rows).toHaveLength(0);
  });
  it("every public table has RLS enabled", async () => {
    const r = await db.query<any>(
      "SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND NOT c.relrowsecurity"
    );
    expect(r.rows).toEqual([]);
  });
  it("no policy is a blanket USING (true)", async () => {
    const r = await db.query<any>("SELECT policyname FROM pg_policies WHERE schemaname='public' AND (qual = 'true' OR with_check = 'true')");
    expect(r.rows).toEqual([]);
  });
});
