import { NextResponse } from "next/server";
import { requireUser } from "@/lib/supabase/server";
import { reportIdSchema } from "@/lib/security/validation";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { supabase, user } = await requireUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { id } = await params;
  if (!reportIdSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }
  // RLS: another user's report looks exactly like a missing one.
  const { data } = await supabase.from("reports").select("report_json").eq("id", id).maybeSingle();
  if (!data) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  return NextResponse.json({ report: data.report_json });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { supabase, user } = await requireUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { id } = await params;
  if (!reportIdSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }
  const { data, error } = await supabase.from("reports").delete().eq("id", id).select("id");
  if (error) return NextResponse.json({ error: "Could not delete report." }, { status: 500 });
  if (!data || data.length === 0) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  await supabase.from("history").insert({ action_type: "Deleted", description: `Deleted report ${id}` });
  return NextResponse.json({ success: true });
}
