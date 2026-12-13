import { z } from "zod";

// Hard limits on what the AI endpoint accepts. Anything outside these is
// rejected before any credits are spent or any AI call is made.
export const MAX_BODY_BYTES = 16 * 1024;

const text = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    // no control characters except normal whitespace
    .refine((v) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(v), "Invalid characters");

export const analyzeRequestSchema = z
  .object({
    name: text(1, 100),
    oneSentenceIdea: text(10, 300),
    problem: text(10, 2000),
    targetAudience: text(3, 500),
    country: text(2, 80).default("United States"),
    stage: z.enum(["Idea", "MVP", "Early Users", "Growing"]).default("Idea"),
  })
  .strict(); // unknown fields (e.g. userApiKey) are refused

// Fields a user may change on their own profile. Credits and plan are not here:
// only the database function consume_ai_credits() can change credits.
export const profileUpdateSchema = z
  .object({
    name: text(1, 80).optional(),
    theme: z.enum(["dark", "light", "system"]).optional(),
    notificationsEnabled: z.boolean().optional(),
  })
  .strict();

export const reportIdSchema = z.string().uuid();
