/** Pure helpers for the "apartment offered" email. Shared by the backend and the preview in the app. */

export type OfferEmailInput = {
  recipientName: string;
  prospectName: string;
  toFamily: boolean;
  roomNumber: string;
  roomType: string;
  wing?: string;
  holdUntil?: string; // YYYY-MM-DD
  communityName: string;
  staffName: string;
  staffPhone?: string;
};

const ROOM_TYPE: Record<string, string> = {
  private: "private apartment",
  semi_private: "semi-private apartment",
  studio: "studio apartment",
  one_bedroom: "one-bedroom apartment",
};

export const roomTypeLabel = (t: string) => ROOM_TYPE[t] ?? "apartment";

/** "2026-10-30" -> "Friday, October 30". Calendar day, so no time zone shift. */
export function longDate(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  if (!y || !m || !d) return day;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
}

const firstWord = (name: string) => name.trim().split(/\s+/)[0] || name.trim();

export function draftOfferEmail(i: OfferEmailInput): { subject: string; body: string } {
  const where = `Apt ${i.roomNumber}, a ${roomTypeLabel(i.roomType)}${i.wing ? ` in our ${i.wing} wing` : ""}`;
  const who = i.toFamily ? `${firstWord(i.prospectName)}` : "you";
  const hold = i.holdUntil
    ? `We're holding it for ${who} until ${longDate(i.holdUntil)}. After that, it goes to the next person on our waiting list.`
    : `We'd love to hear back soon so we can hold it for ${who}.`;
  const reach = i.staffPhone ? `call me at ${i.staffPhone} or reply to this email` : "reply to this email";
  return {
    subject: `An apartment is ready at ${i.communityName}`,
    body: [
      `Hi ${firstWord(i.recipientName)},`,
      `Good news: an apartment has opened up at ${i.communityName} that fits what ${i.toFamily ? `${firstWord(i.prospectName)} was` : "you were"} looking for. It's ${where}.`,
      hold,
      `To take a tour, ask questions, or let us know ${i.toFamily ? "your family's" : "your"} decision, please ${reach}.`,
      `Warmly,\n${i.staffName}\n${i.communityName}`,
    ].join("\n\n"),
  };
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Plain text (as staff edited it) -> a simple branded HTML email. Blank lines become paragraphs. */
export function renderOfferEmailHtml(body: string, communityName: string): string {
  const paragraphs = body
    .trim()
    .split(/\n\s*\n/)
    .map((p) => `<p style="margin:0 0 16px;line-height:1.55;">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const name = escapeHtml(communityName);
  return `<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a1a2e;font-size:15px;">
<div style="background:#2f4a8a;border-radius:12px;padding:20px 24px;margin-bottom:24px;">
<p style="color:white;margin:0;font-size:20px;font-family:Georgia,serif;">The Abbington</p>
<p style="color:rgba(255,255,255,0.8);margin:4px 0 0;font-size:13px;">${name}</p>
</div>
${paragraphs}
<hr style="border:none;border-top:1px solid #eee;margin:24px 0;" />
<p style="color:#999;font-size:12px;text-align:center;margin:0;">You're receiving this because you're on the waiting list at ${name}.</p>
</body></html>`;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (s: string | undefined): s is string => !!s && EMAIL_RE.test(s.trim());
