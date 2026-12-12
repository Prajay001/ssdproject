import { NextResponse } from "next/server";
import { requireUser } from "@/lib/supabase/server";
import { profileUpdateSchema } from "@/lib/security/validation";
import { rowToProfile, USER_COLUMNS, type UserRow } from "@/lib/profile";

export async function GET() {
  const { supabase, user } = await requireUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  // RLS returns only the caller's own row.
  const { data, error } = await supabase.from("users").select(USER_COLUMNS).single();
  if (error || !data) return NextResponse.json({ error: "Profile not found." }, { status: 404 });
  return NextResponse.json({ user: rowToProfile(data as UserRow) });
}

export async function PATCH(req: Request) {
  const { supabase, user } = await requireUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Only name, theme and notifications can be changed." }, { status: 400 });
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) updates.full_name = parsed.data.name;
  if (parsed.data.theme !== undefined) updates.theme = parsed.data.theme;
  if (parsed.data.notificationsEnabled !== undefined) updates.notifications_enabled = parsed.data.notificationsEnabled;

  const { data, error } = await supabase
    .from("users")
    .update(updates)
    .eq("auth_id", user.id)
    .select(USER_COLUMNS)
    .single();
  if (error || !data) return NextResponse.json({ error: "Could not update profile." }, { status: 500 });
  return NextResponse.json({ success: true, user: rowToProfile(data as UserRow) });
}
