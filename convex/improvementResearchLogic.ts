// Pure helpers for the App Improvement Research Agent, kept apart so they can be unit tested.

export const RESEARCH_STATUSES = ["running", "completed", "failed", "cancelled", "capped"] as const;
export type ResearchStatus = (typeof RESEARCH_STATUSES)[number];

/** What the agent is asked on every run. The agent's own instructions hold the rest. */
export const RESEARCH_PROMPT = [
  "Research how to improve our app: an all-in-one senior living platform (assisted living and memory care)",
  "with eMAR / med pass, care plans and charting, resident records, a CRM and leads pipeline, family portal,",
  "staff scheduling and HR, maintenance work orders, billing, compliance and reporting.",
  "Look at what leading senior living, EHR/eMAR and CRM products offer today, new regulations, and common",
  "staff and family complaints. Reply in Markdown with: a short summary, then the top 5-8 improvement ideas,",
  "each with why it matters, who benefits (staff, residents, families, leadership), and rough effort (small / medium / large).",
  "Cite sources as links where you can.",
].join(" ");

/**
 * A sentence the page can show for a failed run or a refused start. The agent's own `message` is written
 * for developers, so the page only ever sees one of these.
 */
export function friendlyResearchError(code: string | null | undefined): string {
  switch (code) {
    case "sign_in_required":
      return "Sign in to run the research.";
    case "thread_busy":
      return "A research run is still finishing. Try again in a minute.";
    case "end_user_rate_limited":
    case "agent_daily_limit_reached":
    case "rate_limited":
      return "The research assistant has done a lot of work recently. Try again later.";
    case "out_of_credits":
      return "The research assistant is paused because the AI credits ran out. Add credits, then try again.";
    case "agent_not_found":
    case "agent_unavailable":
    case "hercules_auth_required":
    case "client_upgrade_required":
    case "invalid_request":
    case "invalid_api_key":
      return "The research assistant is not available right now.";
    default:
      return "The research didn't finish. Run it again.";
  }
}

/** A capped run still has a useful report; say why it is shorter. */
export function cappedNote(reason: string | null | undefined): string {
  if (reason === "output") return "The report hit its length limit, so the end may be cut off.";
  return "The research stopped early at its time or cost limit, so this report may be incomplete.";
}

/** The weekly job runs only when a leader turned it on and the last run has ended. */
export function shouldStartScheduledRun(args: { enabled: boolean; runInProgress: boolean }): boolean {
  return args.enabled && !args.runInProgress;
}
