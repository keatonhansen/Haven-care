// Pure helpers for the State Officer and Surveyor Research Assistant, kept apart so they can be unit tested.

/** What the agent is asked on every run. The agent's own instructions hold the rest. */
export const SURVEYOR_PROMPT = [
  "Prepare our leadership team for state licensing surveys and inspections at our senior living communities",
  "(assisted living Type I and Type II, some with secure memory care units, in Utah).",
  "Research what state licensing officers and surveyors are currently focusing on: recent citation trends,",
  "common deficiencies, medication administration and eMAR findings, resident rights, staffing, training,",
  "infection control, fire and life safety, and documentation expectations. Note any changes in survey process or contacts.",
  "Reply in Markdown with: a short summary, then a prioritized readiness checklist where each item says what surveyors",
  "look for, the rule it comes from, who owns it (care staff, nurses, administrators), and how to prove compliance.",
  "Flag anything urgent first. Cite official sources as links where you can.",
].join(" ");

/**
 * A sentence the page can show for a failed run or a refused start. The agent's own `message` is written
 * for developers, so the page only ever sees one of these.
 */
export function friendlySurveyorError(code: string | null | undefined): string {
  switch (code) {
    case "sign_in_required":
      return "Sign in to run surveyor research.";
    case "thread_busy":
      return "Surveyor research is still finishing. Try again in a minute.";
    case "end_user_rate_limited":
    case "agent_daily_limit_reached":
    case "rate_limited":
      return "The surveyor research assistant has done a lot of work recently. Try again later.";
    case "out_of_credits":
      return "The surveyor research assistant is paused because the AI credits ran out. Add credits, then try again.";
    case "agent_not_found":
    case "agent_unavailable":
    case "hercules_auth_required":
    case "client_upgrade_required":
    case "invalid_request":
    case "invalid_api_key":
      return "The surveyor research assistant is not available right now.";
    default:
      return "The surveyor research didn't finish. Run it again.";
  }
}

/** A capped run still has a useful report; say why it is shorter. */
export function surveyorCappedNote(reason: string | null | undefined): string {
  if (reason === "output") return "The report hit its length limit, so the end may be cut off.";
  return "The research stopped early at its time or cost limit, so this report may be incomplete.";
}

/** The weekly job runs only when a signed-in leader turned it on and the last run has ended. */
export function shouldStartWeeklyResearch(args: { enabled: boolean; runInProgress: boolean }): boolean {
  return args.enabled && !args.runInProgress;
}
