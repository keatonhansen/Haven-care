/** Pure rules for the public website inquiry and tour booking form. */
import { isEmail } from "./waitlistEmailLogic";

export const TOUR_TIMES = ["10:00", "11:00", "13:00", "14:00", "15:00"] as const;
export const TOUR_MINUTES = 45;
export const BOOKING_DAYS = 14;
/** A tour can't be booked less than this far ahead, so staff have time to prepare */
export const MIN_LEAD_HOURS = 12;
export const MAX_PER_EMAIL_PER_DAY = 3;
export const MAX_PER_COMMUNITY_PER_HOUR = 30;
export const CARE_LEVELS = ["Assisted Living", "Memory Care", "Not sure yet"] as const;

const ZONES: Record<string, string> = { gilbert: "America/Phoenix" };
/** Every community is on Mountain time; Arizona doesn't observe daylight saving. */
export const communityTimeZone = (slug: string) => ZONES[slug] ?? "America/Denver";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function zoneParts(ms: number, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (t: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), mi: get("minute"), s: get("second") };
}

function offsetMs(ms: number, tz: string): number {
  const p = zoneParts(ms, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}

/** Wall-clock time at the community ("2026-11-17", "10:00") -> UTC ISO instant. */
export function zonedToUtcIso(day: string, time: string, tz: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let utc = guess - offsetMs(guess, tz);
  // Re-check once in case the guess crossed a daylight-saving change
  const second = guess - offsetMs(utc, tz);
  if (second !== utc) utc = second;
  return new Date(utc).toISOString();
}

export function dayInZone(ms: number, tz: string): string {
  const p = zoneParts(ms, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY).toISOString().slice(0, 10);
}

const weekday = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/** "13:00" -> "1:00 PM" */
export function timeLabel(time: string): string {
  const [h, mi] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(mi).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

export type TourDay = { day: string; slots: { start: string; time: string; label: string }[] };

/** Open tour times for the next two weeks (no Sundays), skipping ones already booked or too soon. */
export function tourSlots(nowMs: number, tz: string, taken: ReadonlySet<string>): TourDay[] {
  const today = dayInZone(nowMs, tz);
  const days: TourDay[] = [];
  for (let i = 1; i <= BOOKING_DAYS; i++) {
    const day = addDays(today, i);
    if (weekday(day) === 0) continue;
    const slots = TOUR_TIMES
      .map((time) => ({ start: zonedToUtcIso(day, time, tz), time, label: timeLabel(time) }))
      .filter((s) => !taken.has(s.start) && Date.parse(s.start) - nowMs >= MIN_LEAD_HOURS * HOUR);
    if (slots.length > 0) days.push({ day, slots });
  }
  return days;
}

export const isOfferedSlot = (start: string, nowMs: number, tz: string) =>
  tourSlots(nowMs, tz, new Set()).some((d) => d.slots.some((s) => s.start === start));

/** "Tuesday, November 17 at 10:00 AM" in the community's time zone */
export function formatTourTime(iso: string, tz: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: tz });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
  return `${date} at ${time}`;
}

export type InquiryInput = {
  kind: "question" | "tour";
  name: string;
  email: string;
  phone?: string;
  relationship: "self" | "family";
  residentName?: string;
  careLevel?: string;
  message?: string;
  tourStart?: string;
};

/** Returns a message for the family, or null when the request is fine. */
export function validateInquiry(i: InquiryInput): string | null {
  const name = i.name.trim();
  if (!name) return "Please enter your name";
  if (name.length > 100) return "Your name is too long";
  if (!isEmail(i.email)) return "Please enter a valid email address";
  if ((i.phone?.trim().length ?? 0) > 30) return "That phone number is too long";
  if (i.phone?.trim() && !/\d{7,}/.test(i.phone.replace(/\D/g, ""))) return "Please enter a valid phone number";
  if (i.relationship === "family" && !i.residentName?.trim()) return "Please enter the name of the person who'd be moving in";
  if ((i.residentName?.trim().length ?? 0) > 100) return "That name is too long";
  if (i.careLevel && !(CARE_LEVELS as readonly string[]).includes(i.careLevel)) return "Please pick a type of care";
  if ((i.message?.length ?? 0) > 2000) return "Your message is too long (2,000 characters max)";
  if (i.kind === "question" && !i.message?.trim()) return "Please type your question";
  if (i.kind === "tour" && !i.tourStart) return "Please pick a tour time";
  return null;
}

export function splitName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

const firstWord = (name: string) => name.trim().split(/\s+/)[0] || name.trim();

export function confirmationEmail(a: {
  inquirerName: string; communityName: string; communityPhone?: string; tourLabel?: string; address?: string;
}): { subject: string; body: string } {
  const reach = a.communityPhone ? `call us at ${a.communityPhone} or reply to this email` : "reply to this email";
  const lines = [`Hi ${firstWord(a.inquirerName)},`];
  if (a.tourLabel) {
    lines.push(`Thank you for booking a tour of ${a.communityName}. We have you down for ${a.tourLabel}.`);
    if (a.address) lines.push(`We're at ${a.address}. Please check in at the front desk when you arrive. A tour takes about ${TOUR_MINUTES} minutes.`);
    lines.push(`If you need to change the time, please ${reach}.`);
  } else {
    lines.push(`Thank you for reaching out to ${a.communityName}. We received your question and someone from our team will get back to you within one business day.`);
    lines.push(`If it's urgent, please ${reach}.`);
  }
  lines.push(`Warmly,\nThe team at ${a.communityName}`);
  return {
    subject: a.tourLabel ? `Your tour of ${a.communityName} is booked` : `We received your question, ${a.communityName}`,
    body: lines.join("\n\n"),
  };
}

export function staffAlert(a: { kind: "question" | "tour"; leadName: string; inquirerName: string; tourLabel?: string; communityName: string }) {
  const by = a.inquirerName === a.leadName ? "" : ` (from ${a.inquirerName})`;
  return a.kind === "tour"
    ? { title: `Website tour booked: ${a.leadName}`, body: `${a.leadName}${by} booked a tour of ${a.communityName} for ${a.tourLabel}.` }
    : { title: `Website inquiry: ${a.leadName}`, body: `${a.leadName}${by} sent a question through the website for ${a.communityName}. Please follow up today.` };
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Plain text -> a simple branded HTML email. Blank lines become paragraphs. */
export function renderPlainEmailHtml(body: string, communityName: string, footer: string): string {
  const paragraphs = body.trim().split(/\n\s*\n/)
    .map((p) => `<p style="margin:0 0 16px;line-height:1.55;">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("");
  return `<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a1a2e;font-size:15px;">
<div style="background:#9a4a14;border-radius:12px;padding:20px 24px;margin-bottom:24px;">
<p style="color:white;margin:0;font-size:20px;font-family:Georgia,serif;">The Abbington</p>
<p style="color:rgba(255,255,255,0.85);margin:4px 0 0;font-size:13px;">${escapeHtml(communityName)}</p>
</div>
${paragraphs}
<hr style="border:none;border-top:1px solid #eee;margin:24px 0;" />
<p style="color:#999;font-size:12px;text-align:center;margin:0;">${escapeHtml(footer)}</p>
</body></html>`;
}
