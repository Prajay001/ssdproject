// Browser data layer. Everything is stored in Supabase, not localStorage.
// The browser only has the public anon key; Row Level Security in the database
// decides which rows each signed-in user can read or change.
import { AnalysisReport, UserProfile, HistoryItem } from "@/types";
import { getBrowserSupabase } from "./browser";
import { rowToProfile, USER_COLUMNS, type UserRow } from "@/lib/profile";
export type { HistoryItem };

export async function getSavedReports(): Promise<AnalysisReport[]> {
  const { data, error } = await getBrowserSupabase()
    .from("reports")
    .select("report_json")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error || !data) return [];
  return data.map((r) => r.report_json as AnalysisReport);
}

export async function getReportById(id: string): Promise<AnalysisReport | null> {
  const { data } = await getBrowserSupabase()
    .from("reports")
    .select("report_json")
    .eq("id", id)
    .maybeSingle();
  return (data?.report_json as AnalysisReport) ?? null;
}

export async function deleteReport(reportId: string): Promise<void> {
  const supabase = getBrowserSupabase();
  await supabase.from("reports").delete().eq("id", reportId);
  await logHistoryAction({ actionType: "Deleted", description: `Deleted analysis report ID: ${reportId}` });
}

export async function duplicateReport(reportId: string): Promise<AnalysisReport | null> {
  const original = await getReportById(reportId);
  if (!original) return null;

  const copy: AnalysisReport = JSON.parse(JSON.stringify(original));
  copy.id = crypto.randomUUID();
  copy.createdAt = new Date().toISOString();
  copy.updatedAt = copy.createdAt;
  copy.ideaInput.name = `${original.ideaInput.name} (Copy)`.slice(0, 100);

  // user_id is filled in by the database (DEFAULT app_user_id()) and checked by RLS.
  const { error } = await getBrowserSupabase().from("reports").insert({
    id: copy.id,
    startup_name: copy.ideaInput.name,
    overall_score: Math.round(copy.overallScore),
    report_json: copy,
  });
  if (error) return null;
  await logHistoryAction({
    actionType: "Duplicated",
    description: `Duplicated report ${original.ideaInput.name} -> ${copy.ideaInput.name}`,
    reportId: copy.id,
  });
  return copy;
}

export async function getUserProfile(): Promise<UserProfile | null> {
  const { data, error } = await getBrowserSupabase().from("users").select(USER_COLUMNS).maybeSingle();
  if (error || !data) return null;
  return rowToProfile(data as UserRow);
}

// Goes through the server API, which only accepts name, theme and notifications.
export async function updateUserProfile(
  updates: Partial<Pick<UserProfile, "name" | "theme" | "notificationsEnabled">>
): Promise<UserProfile | null> {
  const res = await fetch("/api/user", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(updates),
  });
  if (!res.ok) return null;
  const json = await res.json();
  return json.user as UserProfile;
}

export async function getHistory(): Promise<HistoryItem[]> {
  const { data, error } = await getBrowserSupabase()
    .from("history")
    .select("id, created_at, action_type, description, report_id")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error || !data) return [];
  return data.map((h) => ({
    id: h.id,
    createdAt: h.created_at,
    actionType: h.action_type,
    description: h.description,
    reportId: h.report_id ?? undefined,
  }));
}

export async function logHistoryAction(item: Omit<HistoryItem, "id" | "createdAt">): Promise<void> {
  await getBrowserSupabase().from("history").insert({
    action_type: item.actionType,
    description: item.description.slice(0, 500),
    report_id: item.reportId ?? null,
  });
}

export async function signOut(): Promise<void> {
  await getBrowserSupabase().auth.signOut();
}
