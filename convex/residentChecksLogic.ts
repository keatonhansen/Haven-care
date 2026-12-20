// Pure helpers for the Resident Checker agent, kept apart so they can be unit tested.

/** The resident fields the agent needs to check records. Nothing clinical is sent. */
export type RosterRow = {
  name: string;
  community: string;
  unit: string;
  status: "active" | "upcoming";
  moveInDate: string;
  moveOutDate: string;
  phone: string;
  email: string;
};

const COLUMNS: (keyof RosterRow)[] = ["name", "community", "unit", "status", "moveInDate", "moveOutDate", "phone", "email"];

/** Quotes a CSV cell so commas, quotes and line breaks in names stay inside it. */
function csvCell(value: string): string {
  const clean = value.replace(/\r?\n/g, " ").trim();
  return /[",]/.test(clean) ? `"${clean.replace(/"/g, '""')}"` : clean;
}

export function rosterCsv(rows: RosterRow[]): string {
  const lines = rows.map((row) => COLUMNS.map((column) => csvCell(row[column])).join(","));
  return [COLUMNS.join(","), ...lines].join("\n");
}

/** What the agent is asked on every run: the instructions, then today's roster as CSV. */
export function buildResidentCheckPrompt(rows: RosterRow[], today: string): string {
  return [
    `Today is ${today}. Check our current resident records below (they are our residents.csv; status "active"`,
    `means moved in, "upcoming" means approved and not yet moved in). Look for missing names or units,`,
    "invalid dates, phones or emails, duplicate residents, two active residents in the same unit of a community,",
    "move-out dates already passed for active residents, and list move-outs within 60 days and move-ins within 14 days.",
    "Reply in Markdown: a short summary with counts first, then the issues grouped by severity, each naming the",
    "resident, community and unit and the fix to make. Do not repeat the whole roster.",
    "",
    "```csv",
    rosterCsv(rows),
    "```",
  ].join("\n");
}

/**
 * A sentence the page can show for a failed run or a refused start. The agent's own `message` is written
 * for developers, so the page only ever sees one of these.
 */
export function friendlyResidentCheckError(code: string | null | undefined): string {
  switch (code) {
    case "sign_in_required":
      return "Sign in to run the resident check.";
    case "thread_busy":
      return "A resident check is still finishing. Try again in a minute.";
    case "message_too_long":
      return "There are too many residents to check in one run.";
    case "end_user_rate_limited":
    case "agent_daily_limit_reached":
    case "rate_limited":
      return "The Resident Checker has done a lot of work recently. Try again later.";
    case "out_of_credits":
      return "The Resident Checker is paused because the AI credits ran out. Add credits, then try again.";
    case "agent_not_found":
    case "agent_unavailable":
    case "hercules_auth_required":
    case "client_upgrade_required":
    case "invalid_request":
    case "invalid_api_key":
      return "The Resident Checker is not available right now.";
    default:
      return "The resident check didn't finish. Run it again.";
  }
}

/** A capped run still has a useful report; say why it is shorter. */
export function residentCheckCappedNote(reason: string | null | undefined): string {
  if (reason === "output") return "The report hit its length limit, so the end may be cut off.";
  return "The check stopped early at its time or cost limit, so this report may be incomplete.";
}

/** The daily job runs only when a signed-in leader turned it on, there are residents, and the last run ended. */
export function shouldStartDailyCheck(args: { enabled: boolean; runInProgress: boolean; residentCount: number }): boolean {
  return args.enabled && !args.runInProgress && args.residentCount > 0;
}
