import { NextResponse } from "next/server";
import { generateStartupAnalysis } from "@/lib/openai/client";
import { requireUser } from "@/lib/supabase/server";
import { analyzeRequestSchema, MAX_BODY_BYTES } from "@/lib/security/validation";
import { checkRateLimit } from "@/lib/security/rate-limit";

const ANALYSIS_COST = 20;

export async function POST(req: Request) {
  // 1. Who is calling? (middleware also blocks anonymous calls; this is defence in depth)
  const { supabase, user } = await requireUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  // 2. Rate limit: 5 analyses per minute per user
  const limit = checkRateLimit(`analyze:${user.id}`, 5, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait and try again." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
    );
  }

  // 3. Size cap, then strict schema validation
  const raw = await req.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Request is too large." }, { status: 413 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = analyzeRequestSchema.safeParse(body);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => i.path.join(".") || "body"))];
    return NextResponse.json({ error: "Invalid input.", fields }, { status: 400 });
  }

  // 4. Spend credits on the server, atomically, before any AI work happens
  const { data: remaining, error: creditError } = await supabase.rpc("consume_ai_credits", {
    amount: ANALYSIS_COST,
  });
  if (creditError) {
    console.error("consume_ai_credits failed:", creditError.code);
    return NextResponse.json({ error: "Could not check your credits." }, { status: 500 });
  }
  if (remaining === null || remaining < 0) {
    return NextResponse.json({ error: "Not enough AI credits." }, { status: 402 });
  }

  // 5. Run the analysis and save it as the signed-in user (RLS sets/checks the owner)
  try {
    const report = await generateStartupAnalysis(parsed.data);
    const { error: insertError } = await supabase.from("reports").insert({
      id: report.id,
      startup_name: report.ideaInput.name,
      overall_score: Math.round(report.overallScore),
      report_json: report,
    });
    if (insertError) {
      console.error("report insert failed:", insertError.code);
      return NextResponse.json({ error: "Could not save the report." }, { status: 500 });
    }
    await supabase.from("history").insert({
      report_id: report.id,
      action_type: "Created",
      description: `Generated analysis for ${report.ideaInput.name}`,
    });
    return NextResponse.json({ success: true, report, remainingCredits: remaining });
  } catch {
    // Never return internal error details to the browser.
    console.error("API /api/analyze failed");
    return NextResponse.json({ error: "Failed to perform AI analysis." }, { status: 500 });
  }
}
