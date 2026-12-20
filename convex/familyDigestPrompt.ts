// Pure helpers for the weekly family summary, kept apart so they are easy to test.

export type DigestFacts = {
  firstName: string;
  updates: { date: string; category: string; content: string }[];
  goals: { category: string; goal: string }[];
  events: { date: string; title: string; location?: string }[];
  appointments: { date: string; title: string }[];
  rides: { date: string; destination: string; purpose?: string }[];
};

/** Nothing to tell the family this week, so no paid run is started. */
export function hasDigestContent(f: DigestFacts): boolean {
  return f.updates.length + f.events.length + f.appointments.length + f.rides.length > 0;
}

const section = (title: string, lines: string[]) =>
  `${title}:\n${lines.length ? lines.map((l) => `- ${l}`).join("\n") : "- (none)"}`;

export function buildDigestPrompt(f: DigestFacts): string {
  return [
    `Write this week's short, warm update for the family of ${f.firstName}, a resident at The Abbington at St. George.`,
    "Rules: use only the facts below. Do not add medical advice, diagnoses or anything not listed.",
    "Write plain text in 2 to 4 short paragraphs, under 180 words, addressed to the family. No headings, no sign-off name.",
    "Dates are YYYY-MM-DD.",
    "",
    section("Updates the care team shared in the last 7 days", f.updates.map((u) => `${u.date} (${u.category}): ${u.content}`)),
    section("Current care goals", f.goals.map((g) => `${g.category}: ${g.goal}`)),
    section("Upcoming appointments", f.appointments.map((a) => `${a.date}: ${a.title}`)),
    section("Upcoming rides", f.rides.map((r) => `${r.date}: to ${r.destination}${r.purpose ? ` (${r.purpose})` : ""}`)),
    section("Upcoming community events", f.events.map((e) => `${e.date}: ${e.title}${e.location ? ` at ${e.location}` : ""}`)),
  ].join("\n\n");
}
