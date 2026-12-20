// Pure helpers for the Claude staff assistant: limits, tool definitions and text formatting.
// Kept free of Convex and OpenAI imports so it can be unit tested and shared with the browser.

export const ASSISTANT_MODEL = "anthropic/claude-sonnet-5.5";
export const MAX_MESSAGES = 30;
export const MAX_MESSAGE_CHARS = 4000;
export const MAX_TOOL_ROUNDS = 5;
export const HOURLY_LIMIT = 40;
export const MAX_SCHEDULE_DAYS = 31;
export const MAX_INCIDENT_DAYS = 90;

export type ChatTurn = { role: "user" | "assistant"; content: string };

/** What the signed-in person may see through the assistant (rechecked on every lookup). */
export type AssistantAccess = { clinical: boolean; incidents: boolean };

/** UTC hour bucket for the per-person rate limit, e.g. "2026-12-16T14". */
export const hourKey = (iso: string) => iso.slice(0, 13);

/** Trims history to the newest turns and checks it ends with a non-empty question. */
export function cleanHistory(messages: ChatTurn[]): { ok: true; value: ChatTurn[] } | { ok: false; message: string } {
  const recent = messages.slice(-MAX_MESSAGES).map((m) => ({ role: m.role, content: m.content.trim() }));
  const last = recent[recent.length - 1];
  if (!last || last.role !== "user" || !last.content) return { ok: false, message: "Type a question first" };
  if (recent.some((m) => m.content.length > MAX_MESSAGE_CHARS)) {
    return { ok: false, message: `Keep each message under ${MAX_MESSAGE_CHARS} characters` };
  }
  return { ok: true, value: recent.filter((m) => m.content) };
}

export const clampDays = (value: unknown, fallback: number, max: number) => {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(Math.max(n, 1), max);
};

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/**
 * Residents whose name, preferred name or unit matches the search. An exact full-name or unit
 * match wins; otherwise every resident containing all the search words is returned.
 */
export function searchResidents<T extends { name: string; preferredName?: string | null; unitNumber?: string | null }>(
  residents: T[],
  search: string,
): T[] {
  const q = normalize(search);
  if (!q) return residents;
  const exact = residents.filter((r) => normalize(r.name) === q || (r.unitNumber && normalize(r.unitNumber) === q));
  if (exact.length) return exact;
  const words = q.split(" ");
  return residents.filter((r) => {
    const hay = normalize([r.name, r.preferredName ?? "", r.unitNumber ?? ""].join(" "));
    return words.every((w) => hay.includes(w));
  });
}

/** "Label: value" lines, skipping empty values, so Claude never sees placeholder text. */
export function factLines(facts: [string, string | number | null | undefined][]): string {
  return facts
    .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== "")
    .map(([k, v]) => `${k}: ${String(v).trim()}`)
    .join("\n");
}

export const SYSTEM_PROMPT = `You are the staff assistant for an assisted living community's operations app, powered by Claude. You help caregivers, nurses, front desk, dining, maintenance and leadership staff.

You can:
- Look up current residents, their care details, upcoming outside appointments and recent incidents with the tools provided. Always use a tool for resident facts; never guess or invent them.
- Explain how to use the app: residents and their profile tabs, Med Pass, Care Charting, Shift Handoff, Incident Reports, Outside Appointments, Transportation, Dining, Work Orders, Calendar, Messages, Family Portal, Billing, Compliance, Staff Scheduling, Time Clock, Settings and the Cmd/Ctrl+K search.
- Answer general assisted living questions (care practices, common regulations, communication with families) in plain language.

Rules:
- If a tool says the person doesn't have access, tell them kindly and suggest asking a nurse or administrator. Do not try to work around it.
- For anything clinical, give information only. Never diagnose, change orders or tell staff to skip a protocol. For emergencies, tell them to follow the community's emergency procedure and call 911.
- For community-specific policies you don't have, say so and suggest checking the policy binder or asking the administrator.
- Keep answers short and practical. Use short bullet lists. Use the resident's preferred name when known.
- Dates and times from tools are in UTC ISO format; describe them as dates and times without mentioning UTC.`;

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: { type: "object"; properties: Record<string, unknown>; required?: string[] } };
};

export const TOOLS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "find_residents",
      description: "List current residents at the community, optionally filtered by name or unit. Returns name, preferred name, unit, care level and code status.",
      parameters: { type: "object", properties: { search: { type: "string", description: "Name, part of a name, or unit number. Leave empty for everyone." } } },
    },
  },
  {
    type: "function",
    function: {
      name: "resident_details",
      description: "Care details for one current resident: diet, allergies, mobility aids, code status, contacts and (if the staff member has clinical access) diagnoses, active medications and latest vitals.",
      parameters: { type: "object", properties: { name: { type: "string", description: "The resident's name or unit number" } }, required: ["name"] },
    },
  },
  {
    type: "function",
    function: {
      name: "upcoming_appointments",
      description: "Scheduled outside appointments (doctor, dental, vision, hearing, specialist and other calendar appointments) for the next N days, optionally for one resident.",
      parameters: {
        type: "object",
        properties: {
          days: { type: "number", description: `How many days ahead, 1 to ${MAX_SCHEDULE_DAYS}. Default 7.` },
          name: { type: "string", description: "Optional resident name or unit" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "recent_incidents",
      description: "Incident reports from the last N days, optionally for one resident. Requires incident report access.",
      parameters: {
        type: "object",
        properties: {
          days: { type: "number", description: `How many days back, 1 to ${MAX_INCIDENT_DAYS}. Default 14.` },
          name: { type: "string", description: "Optional resident name or unit" },
        },
      },
    },
  },
];

export type ToolName = "find_residents" | "resident_details" | "upcoming_appointments" | "recent_incidents";
export const isToolName = (n: string): n is ToolName => TOOLS.some((t) => t.function.name === n);

/** Reads the JSON arguments Claude sent; bad JSON becomes an empty object. */
export function parseToolArgs(raw: string): { search?: string; name?: string; days?: number } {
  try {
    const parsed: unknown = JSON.parse(raw || "{}");
    if (!parsed || typeof parsed !== "object") return {};
    const o = parsed as Record<string, unknown>;
    return {
      search: typeof o.search === "string" ? o.search.slice(0, 100) : undefined,
      name: typeof o.name === "string" ? o.name.slice(0, 100) : undefined,
      days: typeof o.days === "number" ? o.days : undefined,
    };
  } catch {
    return {};
  }
}

export const SUGGESTIONS = [
  "Who has outside appointments this week?",
  "What are the allergies and diet for room 104?",
  "Any falls in the last 14 days?",
  "How do I write a shift handoff?",
];
