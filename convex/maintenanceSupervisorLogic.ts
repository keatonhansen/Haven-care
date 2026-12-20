// Pure helpers for the Maintenance And Building Supervisor agent, kept apart so they can be unit tested.

export type SupervisorWorkOrder = {
  description: string;
  type: string;
  priority: string;
  status: string;
  where: string;
  dueDate: string;
  openedOn: string; // YYYY-MM-DD (UTC)
};

export type SupervisorTask = {
  name: string;
  group: string;
  status: string; // e.g. "Overdue by 3 days"
};

export type SupervisorSnapshot = {
  communityName: string;
  today: string; // YYYY-MM-DD
  workOrders: SupervisorWorkOrder[];
  tasks: SupervisorTask[];
};

// Keeps the prompt well under the agent's message size limit.
export const MAX_PROMPT_ORDERS = 150;
export const MAX_DESCRIPTION = 240;

const clean = (s: string, max = MAX_DESCRIPTION) => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

function orderLine(o: SupervisorWorkOrder): string {
  const parts = [`[${o.priority}] ${o.type}`, o.status.replace("_", " "), o.where || "no location", `opened ${o.openedOn}`];
  if (o.dueDate) parts.push(`due ${o.dueDate}`);
  return `- ${parts.join(" · ")}: ${clean(o.description)}`;
}

/** What the agent is asked on every run: today's maintenance snapshot for one community. */
export function buildSupervisorPrompt(s: SupervisorSnapshot): string {
  const orders = s.workOrders.slice(0, MAX_PROMPT_ORDERS);
  const more = s.workOrders.length - orders.length;
  return [
    `Today is ${s.today}. You are reviewing building maintenance for ${clean(s.communityName, 120)}, a Utah assisted living community`,
    "(rules: Utah R432-270-25). Below are its open work orders and the preventive maintenance tasks that are overdue, due soon,",
    "or never logged.",
    "",
    "Reply in Markdown for the maintenance director: start with a 2-3 sentence summary with counts, then",
    "\"Do today\" (urgent and safety items first), \"This week\", and \"Survey risks\" (anything a state surveyor would cite).",
    "Name the work order or task and the fix for each item. Keep it short and do not repeat the whole list.",
    "",
    `## Open work orders (${s.workOrders.length})`,
    ...(orders.length ? orders.map(orderLine) : ["- None"]),
    ...(more > 0 ? [`- …and ${more} more not listed`] : []),
    "",
    `## Preventive maintenance needing attention (${s.tasks.length})`,
    ...(s.tasks.length ? s.tasks.map((t) => `- ${clean(t.name, 160)} (${t.group}): ${t.status}`) : ["- None"]),
  ].join("\n");
}

/**
 * A sentence the page can show for a failed run or a refused start. The agent's own `message` is written
 * for developers, so the page only ever sees one of these.
 */
export function friendlySupervisorError(code: string | null | undefined): string {
  switch (code) {
    case "sign_in_required":
      return "Sign in to run the maintenance review.";
    case "thread_busy":
      return "A maintenance review is still finishing. Try again in a minute.";
    case "message_too_long":
      return "There is too much open work to review in one run.";
    case "end_user_rate_limited":
    case "agent_daily_limit_reached":
    case "rate_limited":
      return "The Maintenance Supervisor has done a lot of work recently. Try again later.";
    case "out_of_credits":
      return "The Maintenance Supervisor is paused because the AI credits ran out. Add credits, then try again.";
    case "agent_not_found":
    case "agent_unavailable":
    case "hercules_auth_required":
    case "client_upgrade_required":
    case "invalid_request":
    case "invalid_api_key":
      return "The Maintenance Supervisor is not available right now.";
    default:
      return "The maintenance review didn't finish. Run it again.";
  }
}

/** A capped run still has a useful report; say why it is shorter. */
export function supervisorCappedNote(reason: string | null | undefined): string {
  if (reason === "output") return "The report hit its length limit, so the end may be cut off.";
  return "The review stopped early at its time or cost limit, so this report may be incomplete.";
}

/** The daily job runs only when a signed-in lead turned it on and the community's last run ended. */
export function shouldStartDailyReview(args: { enabled: boolean; runInProgress: boolean }): boolean {
  return args.enabled && !args.runInProgress;
}
