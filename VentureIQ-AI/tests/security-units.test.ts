import { describe, it, expect, beforeEach } from "vitest";
import { sanitizeCsvCell, safeFileName } from "@/lib/export/csv";
import { analyzeRequestSchema, profileUpdateSchema, reportIdSchema } from "@/lib/security/validation";
import { checkRateLimit, resetRateLimits } from "@/lib/security/rate-limit";
import { safeNextPath } from "@/lib/security/redirect";

describe("CSV export (SC-03)", () => {
  it.each(["=1+1", "+1+1", "-1+1", "@SUM(A1)", "=HYPERLINK(\"http://evil\",\"x\")", "  =1+1", "\t=1+1"])(
    "neutralises formula %j",
    (v) => {
      expect(sanitizeCsvCell(v).startsWith(`"'`)).toBe(true);
    }
  );
  it("leaves normal text alone and escapes quotes", () => {
    expect(sanitizeCsvCell("Acme 2.0")).toBe('"Acme 2.0"');
    expect(sanitizeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(sanitizeCsvCell(null)).toBe('""');
  });
  it("builds safe file names", () => {
    expect(safeFileName("../../etc/passwd")).toBe("etc-passwd");
    expect(safeFileName("###")).toBe("report");
  });
});

const goodInput = {
  name: "DevPulse",
  oneSentenceIdea: "AI code review for small teams",
  problem: "Small teams ship bugs because reviews are slow",
  targetAudience: "Startup engineering teams",
  country: "Canada",
  stage: "MVP",
};

describe("AI request validation (SC-05)", () => {
  it("accepts a normal request", () => {
    expect(analyzeRequestSchema.safeParse(goodInput).success).toBe(true);
  });
  it("rejects missing fields", () => {
    expect(analyzeRequestSchema.safeParse({ name: "x" }).success).toBe(false);
  });
  it("rejects oversized fields", () => {
    expect(analyzeRequestSchema.safeParse({ ...goodInput, problem: "a".repeat(2001) }).success).toBe(false);
  });
  it("rejects unknown fields such as a user-supplied API key (DB-02)", () => {
    expect(analyzeRequestSchema.safeParse({ ...goodInput, userApiKey: "sk-test" }).success).toBe(false);
  });
  it("rejects an invalid stage", () => {
    expect(analyzeRequestSchema.safeParse({ ...goodInput, stage: "IPO'; DROP TABLE" }).success).toBe(false);
  });
  it("rejects control characters", () => {
    expect(analyzeRequestSchema.safeParse({ ...goodInput, name: "bad\u0000name" }).success).toBe(false);
  });
});

describe("profile updates cannot touch credits or plan (SC-02)", () => {
  it("rejects aiCredits", () => {
    expect(profileUpdateSchema.safeParse({ aiCredits: 999999 }).success).toBe(false);
  });
  it("rejects plan", () => {
    expect(profileUpdateSchema.safeParse({ plan: "Enterprise" }).success).toBe(false);
  });
  it("accepts name and notifications", () => {
    expect(profileUpdateSchema.safeParse({ name: "Jay", notificationsEnabled: false }).success).toBe(true);
  });
});

describe("report ids", () => {
  it("only UUIDs are accepted", () => {
    expect(reportIdSchema.safeParse("rep_abc").success).toBe(false);
    expect(reportIdSchema.safeParse("1 OR 1=1").success).toBe(false);
    expect(reportIdSchema.safeParse("6f1c2b8e-3a4d-4e5f-9a0b-1c2d3e4f5a6b").success).toBe(true);
  });
});

describe("rate limiting", () => {
  beforeEach(() => resetRateLimits());
  it("allows 5 calls a minute, then blocks", () => {
    const t = 1_000_000;
    for (let i = 0; i < 5; i++) expect(checkRateLimit("u1", 5, 60_000, t).allowed).toBe(true);
    const blocked = checkRateLimit("u1", 5, 60_000, t + 1000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBe(59);
  });
  it("resets after the window and keeps users separate", () => {
    const t = 2_000_000;
    for (let i = 0; i < 5; i++) checkRateLimit("u2", 5, 60_000, t);
    expect(checkRateLimit("u3", 5, 60_000, t).allowed).toBe(true);
    expect(checkRateLimit("u2", 5, 60_000, t + 60_000).allowed).toBe(true);
  });
});

describe("login redirect (open redirect protection)", () => {
  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/ok\r\nSet-Cookie: x"])(
    "blocks %j",
    (v) => expect(safeNextPath(v)).toBe("/dashboard")
  );
  it("keeps normal in-site paths", () => {
    expect(safeNextPath("/reports/123")).toBe("/reports/123");
  });
});
