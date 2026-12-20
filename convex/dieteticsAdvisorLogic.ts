// Pure helpers for the Dietetics And Food Services Advisor agent, kept apart so they can be unit tested.

/** Who may open the page, start a run, or turn the weekly review on: leaders, dining and clinical staff. */
export const DIETETICS_ROLES = ["admin", "corporate", "dining", "nursing", "clinical"] as const;

export function canUseDieteticsAdvisor(role: string | undefined): boolean {
  return role !== undefined && (DIETETICS_ROLES as readonly string[]).includes(role);
}

/** What the agent is asked on every run. The agent's own instructions hold the rest. */
export const DIETETICS_PROMPT = [
  "Give our dining and clinical leaders a dietetics and food services briefing for our senior living communities",
  "(assisted living Type I and Type II, some with secure memory care units, in Utah).",
  "Cover food safety and kitchen sanitation expectations, therapeutic and texture-modified diets (IDDSI), allergy handling,",
  "hydration and weight-loss prevention, menu planning for older adults, memory care dining practices,",
  "and any new or changed Utah or federal rules that affect food service. Include practical tips staff can use this week.",
  "Reply in Markdown with: a short summary, then each item with what it means, who it affects",
  "(cooks, servers, nurses, administrators), and the concrete action we should take. Flag anything urgent first.",
  "Cite official sources as links where you can.",
].join(" ");

/**
 * A sentence the page can show for a failed run or a refused start. The agent's own `message` is written
 * for developers, so the page only ever sees one of these.
 */
export function friendlyDieteticsError(code: string | null | undefined): string {
  switch (code) {
    case "sign_in_required":
      return "Sign in to run the dietary review.";
    case "thread_busy":
      return "A dietary review is still finishing. Try again in a minute.";
    case "end_user_rate_limited":
    case "agent_daily_limit_reached":
    case "rate_limited":
      return "The dietary advisor has done a lot of work recently. Try again later.";
    case "out_of_credits":
      return "The dietary advisor is paused because the AI credits ran out. Add credits, then try again.";
    case "agent_not_found":
    case "agent_unavailable":
    case "hercules_auth_required":
    case "client_upgrade_required":
    case "invalid_request":
    case "invalid_api_key":
      return "The dietary advisor is not available right now.";
    default:
      return "The dietary review didn't finish. Run it again.";
  }
}

/** A capped run still has a useful briefing; say why it is shorter. */
export function dieteticsCappedNote(reason: string | null | undefined): string {
  if (reason === "output") return "The briefing hit its length limit, so the end may be cut off.";
  return "The review stopped early at its time or cost limit, so this briefing may be incomplete.";
}

/** The weekly job runs only when a signed-in user turned it on and the last run has ended. */
export function shouldStartWeeklyDietetics(args: { enabled: boolean; runInProgress: boolean }): boolean {
  return args.enabled && !args.runInProgress;
}
