import { UserProfile } from "@/types";

export type UserRow = {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  theme: string | null;
  ai_credits: number;
  notifications_enabled: boolean | null;
  plan_tier: string | null;
};

export const USER_COLUMNS =
  "id, email, full_name, avatar_url, theme, ai_credits, notifications_enabled, plan_tier";

export function rowToProfile(row: UserRow): UserProfile {
  return {
    id: row.id,
    name: row.full_name || row.email.split("@")[0],
    email: row.email,
    avatarUrl: row.avatar_url || undefined,
    theme: (row.theme as UserProfile["theme"]) || "dark",
    aiCredits: row.ai_credits,
    notificationsEnabled: row.notifications_enabled ?? true,
    plan: (row.plan_tier as UserProfile["plan"]) || "Free",
  };
}
