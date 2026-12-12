import { NextResponse } from "next/server";
import { requireUser } from "@/lib/supabase/server";

// Reports are created only by /api/analyze (which charges credits).
export async function GET() {
  const { supabase, user } = await requireUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { data, error } = await supabase
    .from("reports")
    .select("report_json")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return NextResponse.json({ error: "Could not load reports." }, { status: 500 });
  return NextResponse.json({ reports: (data ?? []).map((r) => r.report_json) });
}
