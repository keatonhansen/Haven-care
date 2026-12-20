/** Pure rules for the EMAR Clinical Review Agent: what it is sent and how its outcome is shown. */

export const MAX_DOSE_LINES = 800;
export const MAX_MANUAL_PER_DAY = 5;
export const MAX_LOOKBACK_DAYS = 14;

export type DoseLine = {
  resident: string;       // "Mary S." — first name and last initial only
  medication: string;     // "Metoprolol 25 mg (oral)"
  type: "scheduled" | "prn";
  controlled: boolean;
  timeWindow: string;     // "morning" | "noon" | "evening" | "bedtime" | "prn"
  status: "given" | "refused" | "held" | "na" | "pending" | "not_documented";
  administeredAt: string | null;
  detail: string | null;  // refusal reason, PRN reason/effectiveness, staff note
};

/** "Mary", "Smith" -> "Mary S." so full names never leave the app. */
export function shortName(first: string, last: string): string {
  const initial = last.trim().charAt(0).toUpperCase();
  return initial ? `${first.trim()} ${initial}.` : first.trim();
}

/** Scheduled windows with no charted row count as not documented. */
export function undocumentedWindows(timeWindows: readonly string[], charted: ReadonlySet<string>): string[] {
  return timeWindows.filter((w) => !charted.has(w));
}

const cell = (value: string | null) => (value ?? "").replace(/[|\n\r]+/g, " ").replace(/\s+/g, " ").trim() || "-";

/** The message sent to the agent: the community, the day, and one table row per dose. */
export function buildReviewPrompt(args: {
  communityName: string;
  day: string;
  timeZone: string;
  dayComplete: boolean;
  lines: readonly DoseLine[];
}): string {
  const shown = args.lines.slice(0, MAX_DOSE_LINES);
  const header = [
    `Review the medication administration record (EMAR) for ${args.communityName} on ${args.day} (${args.timeZone}).`,
    args.dayComplete
      ? "The day is over: any scheduled dose still pending or not documented was missed or not charted."
      : "The day is not over yet: pending doses later in the day may still be given on time.",
    "Flag what needs a nurse's attention, most urgent first: missed or undocumented doses, refusals,",
    "held doses, PRN use without a reason or follow-up, and controlled substances.",
    "Residents are named by first name and last initial only. Reply in short markdown a nurse can act on.",
    "",
  ];
  if (shown.length === 0) {
    return [...header, "No doses were scheduled or charted for this community on this day."].join("\n");
  }
  const rows = shown.map((l) =>
    `| ${cell(l.resident)} | ${cell(l.medication)}${l.controlled ? " [controlled]" : ""} | ${l.type} | ${l.timeWindow} | ${l.status} | ${cell(l.administeredAt)} | ${cell(l.detail)} |`,
  );
  const more = args.lines.length > shown.length
    ? [`(${args.lines.length - shown.length} more doses were left out to keep this review short.)`]
    : [];
  return [
    ...header,
    "| Resident | Medication | Type | Time | Status | Charted at (UTC) | Notes |",
    "|---|---|---|---|---|---|---|",
    ...rows,
    ...more,
  ].join("\n");
}

/** A friendly sentence for every way a review can fail. Never shows the developer message. */
export function reviewErrorMessage(code: string | null): string {
  switch (code) {
    case "sign_in_required":
      return "Sign in to run a review.";
    case "owner_no_access":
      return "The person who turned on daily reviews no longer has Med Safety access. Turn it on again.";
    case "thread_busy":
      return "A review is already running. Wait for it to finish.";
    case "message_too_long":
      return "There were too many doses to review at once.";
    case "end_user_rate_limited":
    case "agent_daily_limit_reached":
    case "rate_limited":
      return "The reviewer has done a lot of reviews today. Try again later.";
    case "out_of_credits":
    case "agent_not_found":
    case "agent_unavailable":
    case "hercules_auth_required":
    case "client_upgrade_required":
    case "invalid_request":
    case "invalid_api_key":
      return "The AI reviewer is not available right now.";
    default:
      return "The review didn't finish. Run it again.";
  }
}

/** True for a YYYY-MM-DD day within the lookback window and not after today. */
export function isReviewableDay(day: string, today: string, earliest: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= today && day >= earliest;
}
