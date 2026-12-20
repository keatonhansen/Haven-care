// Pure helpers for the Future Teller agent, kept apart so they can be unit tested and shared with the page.

/** What the agent is asked on every run. The agent's own instructions hold the rest. */
export function buildReadingPrompt(args: { firstName: string | null; todayIso: string }): string {
  const who = args.firstName ? `for ${args.firstName}` : "for this person";
  return [
    `Write today's light-hearted future reading ${who}. Today is ${args.todayIso.slice(0, 10)}.`,
    "They work in senior living, so keep it warm, encouraging and work-appropriate.",
    "Reply in short Markdown: a one-line headline, then 3-4 sentences. No health, money or legal predictions.",
  ].join(" ");
}

/** First name only: the agent needs nothing else about the user. */
export function firstNameOf(name: string | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0];
  return first ? first.slice(0, 40) : null;
}

/**
 * A sentence the page can show for a failed run or a refused start. The agent's own `message` is written
 * for developers, so the page only ever sees one of these.
 */
export function friendlyReadingError(code: string | null | undefined): string {
  switch (code) {
    case "sign_in_required":
    case "UNAUTHENTICATED":
      return "Sign in to get your reading.";
    case "thread_busy":
    case "CONFLICT":
      return "Your reading is still being written. Give it a minute.";
    case "end_user_rate_limited":
    case "agent_daily_limit_reached":
    case "rate_limited":
      return "The Future Teller needs a rest. Try again later.";
    case "out_of_credits":
      return "The Future Teller is paused because the AI credits ran out.";
    case "agent_not_found":
    case "agent_unavailable":
    case "hercules_auth_required":
    case "client_upgrade_required":
    case "invalid_request":
    case "invalid_api_key":
    case "missing_scope":
      return "The Future Teller is not available right now.";
    default:
      return "Your reading didn't come through. Try again.";
  }
}

/** A capped run still has a useful reading; say why it is shorter. */
export function cappedReadingNote(reason: string | null | undefined): string {
  if (reason === "output") return "This reading hit its length limit, so the end may be cut off.";
  return "This reading stopped early, so it may be incomplete.";
}

/** The daily job skips a user whose reading is still going or who already got one in the last 20 hours. */
export function shouldStartDailyReading(args: {
  latest: { status: string; startedAt: string } | null;
  nowMs: number;
}): boolean {
  if (args.latest === null) return true;
  if (args.latest.status === "running") return false;
  return args.nowMs - Date.parse(args.latest.startedAt) >= 20 * 60 * 60 * 1000;
}
