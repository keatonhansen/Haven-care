// Pure helpers for the Tech Support Resolver agent, kept apart so they can be unit tested.

export const ISSUE_MAX_LENGTH = 4000;

/** Trims the issue and checks it is something the agent can work on. Returns the cleaned text or an error. */
export function validateIssue(raw: string): { ok: true; issue: string } | { ok: false; message: string } {
  const issue = raw.trim();
  if (issue.length < 10) return { ok: false, message: "Describe the problem in a few more words." };
  if (issue.length > ISSUE_MAX_LENGTH) {
    return { ok: false, message: `Keep the description under ${ISSUE_MAX_LENGTH} characters.` };
  }
  return { ok: true, issue };
}

/** What the agent is sent: the staff member's words plus the context it needs to answer. */
export function buildSupportPrompt(issue: string, timeZone: string | undefined): string {
  return [
    "A staff member at a senior living community needs tech support with our care platform",
    "(eMAR, charting, resident records, CRM, scheduling, billing) or their device, browser, or printer.",
    "Reply in Markdown: a one-line diagnosis, then clear numbered steps a non-technical person can follow,",
    "then what to do if it still does not work. Never ask for passwords or resident health details.",
    timeZone ? `The staff member's time zone is ${timeZone}.` : "",
    "",
    "Their issue:",
    issue,
  ].join("\n");
}

/** The scheduled digest only runs when there is something to review and the last digest has ended. */
export function shouldStartDigest(args: { issueCount: number; digestInProgress: boolean }): boolean {
  return args.issueCount > 0 && !args.digestInProgress;
}

/** What the daily job sends: the past day's issues (no names), asking for patterns and fixes. */
export function buildDigestPrompt(issues: readonly string[]): string {
  return [
    "Review the tech support issues staff at our senior living communities reported in the last 24 hours.",
    "Reply in Markdown: a short summary, recurring problems grouped by theme with how many times each came up,",
    "the most likely root cause and fix for each, and anything an administrator should act on.",
    "",
    ...issues.map((issue, i) => `${i + 1}. ${issue.slice(0, 600)}`),
  ].join("\n");
}

/** OpenRouter's free router: picks a $0 model per request, so answers never cost credits. */
export const FREE_MODEL = "openrouter/free";
export const RUNS_PER_USER_PER_HOUR = 5;

/** Maps an OpenRouter HTTP failure to one of our error codes. */
export function openRouterErrorCode(status: number): string {
  if (status === 429) return "free_limit_reached";
  if (status === 401 || status === 402 || status === 403) return "ai_unavailable";
  return "run_failed";
}

/** Pulls the reply text out of a chat completions response; null when it is missing or blank. */
export function extractReply(json: unknown): string | null {
  if (typeof json !== "object" || json === null || !("choices" in json) || !Array.isArray(json.choices)) return null;
  const first: unknown = json.choices[0];
  if (typeof first !== "object" || first === null || !("message" in first)) return null;
  const message: unknown = first.message;
  if (typeof message !== "object" || message === null || !("content" in message)) return null;
  const content = message.content;
  return typeof content === "string" && content.trim() !== "" ? content.trim() : null;
}

/**
 * A sentence the page can show for a refused start or a failed run. Raw error details are
 * written for developers, so the page only ever sees one of these.
 */
export function friendlyTechSupportError(code: string | null | undefined): string {
  switch (code) {
    case "sign_in_required":
      return "Sign in to ask Tech Support.";
    case "free_limit_reached":
      return "Tech Support has reached today's free limit. Try again later or tomorrow.";
    case "ai_unavailable":
    case "connector_not_connected":
    case "credentials_unavailable":
    case "connection_not_linked":
      return "Tech Support is not available right now. Contact your administrator if it's urgent.";
    case "message_too_long":
      return "That description is too long. Shorten it and try again.";
    case "thread_busy":
      return "Tech Support is still working on your last issue. Try again in a minute.";
    case "end_user_rate_limited":
    case "agent_daily_limit_reached":
    case "rate_limited":
      return "Tech Support has had a lot of requests. Try again a bit later.";
    case "out_of_credits":
    case "agent_not_found":
    case "agent_unavailable":
    case "hercules_auth_required":
    case "client_upgrade_required":
    case "invalid_request":
    case "invalid_api_key":
      return "Tech Support is not available right now. Contact your administrator if it's urgent.";
    default:
      return "Tech Support couldn't finish this one. Submit it again.";
  }
}

/** A capped run still has a useful answer; say why it may be short. */
export function techSupportCappedNote(reason: string | null | undefined): string {
  if (reason === "output") return "This answer hit its length limit, so the end may be cut off.";
  return "Tech Support stopped early, so this answer may be incomplete.";
}
