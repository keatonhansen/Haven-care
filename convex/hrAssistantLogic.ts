// Pure helpers for the Human Resources Assistant agent, kept apart so they can be unit tested.

/** What the agent is asked on every run. The agent's own instructions hold the rest. */
export const HR_PROMPT = [
  "Give our leadership team a weekly human resources briefing for our senior living communities",
  "(assisted living Type I and Type II, some with secure memory care units, in Utah).",
  "Cover staff hiring and retention ideas, onboarding and the 30-day orientation and annual training expectations,",
  "certification and background check renewals (CNA, CPR, food handler, TB), wage and hour and labor law reminders,",
  "personnel record keeping (records are kept 4 years after an employee leaves), and staff wellbeing and recognition.",
  "Reply in Markdown with: a short summary, then this week's priorities, each with why it matters and the concrete",
  "action to take. Flag anything urgent first. Cite official sources as links where you can.",
].join(" ");

/**
 * A sentence the page can show for a failed run or a refused start. The agent's own `message` is written
 * for developers, so the page only ever sees one of these.
 */
export function friendlyHrError(code: string | null | undefined): string {
  switch (code) {
    case "sign_in_required":
      return "Sign in to run the HR assistant.";
    case "thread_busy":
      return "An HR briefing is still finishing. Try again in a minute.";
    case "end_user_rate_limited":
    case "agent_daily_limit_reached":
    case "rate_limited":
      return "The HR assistant has done a lot of work recently. Try again later.";
    case "out_of_credits":
      return "The HR assistant is paused because the AI credits ran out. Add credits, then try again.";
    case "agent_not_found":
    case "agent_unavailable":
    case "hercules_auth_required":
    case "client_upgrade_required":
    case "invalid_request":
    case "invalid_api_key":
      return "The HR assistant is not available right now.";
    default:
      return "The HR briefing didn't finish. Run it again.";
  }
}

/** A capped run still has a useful briefing; say why it is shorter. */
export function hrCappedNote(reason: string | null | undefined): string {
  if (reason === "output") return "The briefing hit its length limit, so the end may be cut off.";
  return "The assistant stopped early at its time or cost limit, so this briefing may be incomplete.";
}

/** The weekly job runs only when a signed-in leader turned it on and the last run has ended. */
export function shouldStartWeeklyHrBriefing(args: { enabled: boolean; runInProgress: boolean }): boolean {
  return args.enabled && !args.runInProgress;
}
