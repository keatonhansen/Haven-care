import { MAX_SCAN_BYTES, SCAN_MIME_TYPES } from "./scanInboxLogic.ts";

/** Largest emailed attachment we keep, even when it can't be read automatically. */
export const MAX_INTAKE_BYTES = 15 * 1024 * 1024;
/** Inline images smaller than this are logos and signatures, not paperwork. */
const MIN_INLINE_IMAGE_BYTES = 15 * 1024;

export type IntakeSource = "scan" | "fax";

export type IntakeAttachment = { name: string; contentType: string; base64: string; bytes: number; inline: boolean };

export type IntakeEmail = {
  messageId: string;
  mailboxHash: string;
  fromAddress: string;
  fromName: string;
  subject: string;
  attachments: IntakeAttachment[];
};

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Pulls what we need out of a Postmark inbound webhook body. Returns null for anything that isn't one. */
export function parsePostmarkInbound(body: unknown): IntakeEmail | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const from = (b.FromFull && typeof b.FromFull === "object" ? b.FromFull : {}) as Record<string, unknown>;
  // The community code can sit on the address it was sent to or one it was copied to
  const recipients = [b.ToFull, b.CcFull, b.BccFull].flatMap((list) => (Array.isArray(list) ? list : []));
  const hashFromRecipients = recipients.map((r) => str((r as Record<string, unknown>)?.MailboxHash)).find(Boolean) ?? "";
  const attachments = (Array.isArray(b.Attachments) ? b.Attachments : []).flatMap((a): IntakeAttachment[] => {
    if (!a || typeof a !== "object") return [];
    const r = a as Record<string, unknown>;
    const base64 = str(r.Content);
    if (!base64) return [];
    const bytes = typeof r.ContentLength === "number" ? r.ContentLength : Math.floor((base64.length * 3) / 4);
    return [{
      name: str(r.Name).trim() || "Attachment",
      contentType: str(r.ContentType).split(";")[0].trim().toLowerCase() || "application/octet-stream",
      base64, bytes, inline: !!str(r.ContentID),
    }];
  });
  return {
    messageId: str(b.MessageID),
    mailboxHash: (str(b.MailboxHash) || hashFromRecipients).trim().toLowerCase(),
    fromAddress: (str(from.Email) || str(b.From)).trim().slice(0, 200),
    fromName: str(from.Name).trim().slice(0, 120),
    subject: str(b.Subject).trim().slice(0, 300),
    attachments,
  };
}

/** Drops logos and signature images so only real paperwork reaches the inbox. */
export const paperworkAttachments = (list: IntakeAttachment[]) =>
  list.filter((a) => !(a.inline && a.contentType.startsWith("image/") && a.bytes < MIN_INLINE_IMAGE_BYTES));

/** Why an attachment can't be read automatically, or null when it can. */
export function attachmentProblem(contentType: string, bytes: number): string | null {
  if (contentType === "image/tiff") return "Fax arrived as a TIFF image, which can't be read. Set the fax machine to send PDF.";
  if (!(SCAN_MIME_TYPES as readonly string[]).includes(contentType)) return "This file type can't be read. Send a PDF or photo.";
  if (bytes > MAX_SCAN_BYTES) return "File is larger than 5 MB, too big to read automatically";
  return null;
}

/** Fax-to-email services and fax machines nearly always say "fax" somewhere. */
export function detectSource(email: Pick<IntakeEmail, "subject" | "fromAddress" | "fromName">, fileName: string): IntakeSource {
  const text = [email.subject, email.fromAddress, email.fromName, fileName].join(" ");
  return /fax/i.test(text) ? "fax" : "scan";
}

/** Postmark's inbound address with the community code added: abc@inbound.postmarkapp.com → abc+code@… */
export function communityAddress(inboundAddress: string, token: string): string | null {
  const [user, domain] = inboundAddress.trim().toLowerCase().split("@");
  if (!user || !domain) return null;
  return `${user.split("+")[0]}+${token}@${domain}`;
}

export const isEmailAddress = (s: string) => /^[^\s@+]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

/** Constant-time comparison so the webhook key can't be guessed one character at a time. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const randomToken = (length: number) => crypto.randomUUID().replace(/-/g, "").concat(crypto.randomUUID().replace(/-/g, "")).slice(0, length);

/** Turns an email subject into a readable file name when the attachment has none. */
export function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) || "Received.pdf";
}
