// Pure helpers for the Rules And Regulation Chief agent, kept apart so they can be unit tested.

/** What the agent is asked on every run. The agent's own instructions hold the rest. */
export const REGULATION_PROMPT = [
  "Give our leadership team a regulation and compliance briefing for our senior living communities",
  "(assisted living Type I and Type II, some with secure memory care units, in Utah).",
  "Cover new or changed state licensing rules, federal rules that affect assisted living (OSHA, HIPAA, CMS, labor),",
  "medication administration and eMAR expectations, staffing and training requirements, and upcoming deadlines.",
  "Reply in Markdown with: a short summary, then each item with what changed, the effective date, who it affects",
  "(care staff, nurses, administrators, billing), and the concrete action we should take. Flag anything urgent first.",
  "Cite official sources as links where you can.",
].join(" ");

/**
 * A sentence the page can show for a failed run or a refused start. The agent's own `message` is written
 * for developers, so the page only ever sees one of these.
 */
export function friendlyRegulationError(code: string | null | undefined): string {
  switch (code) {
    case "sign_in_required":
      return "Sign in to run the regulation check.";
    case "thread_busy":
      return "A regulation check is still finishing. Try again in a minute.";
    case "end_user_rate_limited":
    case "agent_daily_limit_reached":
    case "rate_limited":
      return "The regulation assistant has done a lot of work recently. Try again later.";
    case "out_of_credits":
      return "The regulation assistant is paused because the AI credits ran out. Add credits, then try again.";
    case "agent_not_found":
    case "agent_unavailable":
    case "hercules_auth_required":
    case "client_upgrade_required":
    case "invalid_request":
    case "invalid_api_key":
      return "The regulation assistant is not available right now.";
    default:
      return "The regulation check didn't finish. Run it again.";
  }
}

/** A capped run still has a useful briefing; say why it is shorter. */
export function regulationCappedNote(reason: string | null | undefined): string {
  if (reason === "output") return "The briefing hit its length limit, so the end may be cut off.";
  return "The check stopped early at its time or cost limit, so this briefing may be incomplete.";
}

/** The weekly job runs only when a signed-in leader turned it on and the last run has ended. */
export function shouldStartWeeklyCheck(args: { enabled: boolean; runInProgress: boolean }): boolean {
  return args.enabled && !args.runInProgress;
}
