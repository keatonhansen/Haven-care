import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel.d.ts";
import {
  MAX_INTAKE_BYTES, attachmentProblem, detectSource, paperworkAttachments, parsePostmarkInbound, safeFileName,
} from "./scanIntakeLogic.ts";
import { support } from "./agent";
import { auth } from "./auth";

const http = httpRouter();
// Convex Auth's sign-in endpoints (used when the app is built with VITE_AUTH_PROVIDER=convex)
auth.addHttpRoutes(http);
// POST /hercules/agents/events: Hercules tells the backend when each agent run ends
support.registerRoutes(http);

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Postmark posts each email sent to the printer and fax address here.
// Postmark retries anything but a 200 or 403, so a bad key gets 403 to stop retries.
http.route({
  path: "/scan-intake",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const key = new URL(request.url).searchParams.get("key") ?? "";
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return new Response("Expected JSON", { status: 400 });
    }
    const email = parsePostmarkInbound(body);
    if (!email) return new Response("Not an inbound email", { status: 400 });

    const check = await ctx.runQuery(internal.scanIntake.checkDelivery, {
      key, mailboxHash: email.mailboxHash, messageId: email.messageId,
    });
    if (!check.ok) return new Response("Forbidden", { status: 403 });
    if (check.duplicate) return new Response("Already received", { status: 200 });

    const source = detectSource(email, email.attachments[0]?.name ?? "");
    const files: { storageId: Id<"_storage">; fileName: string; mimeType: string; problem?: string }[] = [];
    let skipped = 0;
    // Only store files when we know which community they belong to
    if (check.locationId) {
      for (const a of paperworkAttachments(email.attachments)) {
        if (a.bytes > MAX_INTAKE_BYTES) { skipped++; continue; }
        const storageId = await ctx.storage.store(new Blob([base64ToBytes(a.base64)], { type: a.contentType }));
        const problem = attachmentProblem(a.contentType, a.bytes) ?? undefined;
        files.push({ storageId, fileName: safeFileName(a.name), mimeType: a.contentType, problem });
      }
    }
    await ctx.runMutation(internal.scanIntake.receive, {
      messageId: email.messageId,
      locationId: check.locationId,
      source,
      sender: email.fromName || email.fromAddress,
      subject: email.subject,
      files,
      problem: skipped > 0 ? "Attachment was larger than 15 MB" : undefined,
    });
    return new Response("OK", { status: 200 });
  }),
});

export default http;
