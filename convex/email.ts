"use node";

import { Hercules } from "@usehercules/sdk";
import escapeHtml from "escape-html";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { renderOfferEmailHtml } from "./waitlistEmailLogic";
import { renderPlainEmailHtml } from "./webInquiryLogic";

const hercules = new Hercules({
  apiKey: process.env.HERCULES_API_KEY!,
  apiVersion: "2025-12-09",
});

function getBaseUrl(): string {
  return process.env.SITE_URL ?? "https://your-app.onhercules.app";
}

const HEADER = `
  <div style="background:#3b5bdb;border-radius:12px;padding:24px;text-align:center;margin-bottom:24px;">
    <h1 style="color:white;margin:0;font-size:22px;">The Abbington</h1>
    <p style="color:rgba(255,255,255,0.8);margin:4px 0 0;font-size:14px;">The Abbington at St. George · 782 South 1450 East, St. George, UT 84790</p>
  </div>`;

const FOOTER = `
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;" />
  <p style="color:#999;font-size:12px;text-align:center;">
    Sent via The Abbington at St. George CRM · 435-240-8888
  </p>`;

export const sendSignatureRequest = internalAction({
  args: {
    requestId: v.id("sign_requests"),
    token: v.string(),
    recipientName: v.string(),
    recipientEmail: v.string(),
    residentName: v.string(),
    docLabel: v.string(),
    senderEmail: v.string(),
  },
  handler: async (_ctx, args) => {
    const signingUrl = `${getBaseUrl()}/sign/${args.token}`;
    const safeRecipient = escapeHtml(args.recipientName);
    const safeResident = escapeHtml(args.residentName);
    const safeDoc = escapeHtml(args.docLabel);
    const safeUrl = escapeHtml(signingUrl);

    await hercules.email.send({
      from: args.senderEmail,
      to: args.recipientEmail,
      subject: `Signature Requested: ${args.docLabel} — ${args.residentName}`,
      html: `
        <!DOCTYPE html>
        <html>
          <body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a1a2e;">
            ${HEADER}
            <p style="font-size:16px;">Hello ${safeRecipient},</p>
            <p>A document is ready for your signature regarding the care of <strong>${safeResident}</strong>.</p>
            <div style="background:#f8f9fa;border-radius:8px;padding:16px;margin:20px 0;border-left:4px solid #3b5bdb;">
              <p style="margin:0;font-weight:bold;color:#3b5bdb;">Document to Sign</p>
              <p style="margin:8px 0 0;font-size:18px;">${safeDoc}</p>
            </div>
            <p>Please click the button below to review and sign this document electronically.</p>
            <div style="text-align:center;margin:32px 0;">
              <a href="${safeUrl}" style="background:#3b5bdb;color:white;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:16px;font-weight:bold;display:inline-block;">
                Review &amp; Sign Document
              </a>
            </div>
            <p style="color:#666;font-size:13px;">Or copy this link:<br>
              <a href="${safeUrl}" style="color:#3b5bdb;">${safeUrl}</a>
            </p>
            ${FOOTER}
          </body>
        </html>`,
    });
  },
});

export const sendWorkOrderNotification = internalAction({
  args: {
    maintenanceEmail: v.string(),
    senderEmail: v.string(),
    orderId: v.id("work_orders"),
    orderType: v.string(),
    orderTypeLabel: v.string(),
    residentName: v.string(),
    unitNumber: v.optional(v.string()),
    priority: v.string(),
    description: v.string(),
    location: v.optional(v.string()),
    createdBy: v.string(),
  },
  handler: async (_ctx, args) => {
    const safeName = escapeHtml(args.residentName);
    const safeType = escapeHtml(args.orderTypeLabel);
    const safePriority = escapeHtml(args.priority);
    const safeDesc = escapeHtml(args.description);
    const safeCreatedBy = escapeHtml(args.createdBy);
    const safeUnit = args.unitNumber ? escapeHtml(args.unitNumber) : null;
    const safeLocation = args.location ? escapeHtml(args.location) : null;

    const PRIORITY_COLORS: Record<string, string> = {
      urgent: "#dc2626",
      normal: "#2563eb",
      low: "#16a34a",
    };
    const color = PRIORITY_COLORS[args.priority] ?? "#2563eb";

    await hercules.email.send({
      from: args.senderEmail,
      to: args.maintenanceEmail,
      subject: `[${args.priority.toUpperCase()}] New Work Order: ${args.orderTypeLabel}${args.residentName ? ` — ${args.residentName}` : ""}`,
      html: `
        <!DOCTYPE html>
        <html>
          <body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a1a2e;">
            ${HEADER}
            <p style="font-size:16px;">A new work order has been submitted.</p>

            <div style="background:#f8f9fa;border-radius:8px;padding:20px;margin:20px 0;border-left:4px solid ${color};">
              <table style="width:100%;border-collapse:collapse;">
                <tr>
                  <td style="padding:6px 0;color:#666;font-size:13px;width:130px;">Type</td>
                  <td style="padding:6px 0;font-weight:bold;font-size:15px;">${safeType}</td>
                </tr>
                <tr>
                  <td style="padding:6px 0;color:#666;font-size:13px;">Priority</td>
                  <td style="padding:6px 0;">
                    <span style="background:${color};color:white;padding:2px 10px;border-radius:20px;font-size:12px;font-weight:bold;text-transform:uppercase;">${safePriority}</span>
                  </td>
                </tr>
                <tr>
                  <td style="padding:6px 0;color:#666;font-size:13px;">Resident</td>
                  <td style="padding:6px 0;font-size:14px;">${safeName}${safeUnit ? ` — Unit ${safeUnit}` : ""}</td>
                </tr>
                ${safeLocation ? `<tr>
                  <td style="padding:6px 0;color:#666;font-size:13px;">Location</td>
                  <td style="padding:6px 0;font-size:14px;">${safeLocation}</td>
                </tr>` : ""}
                <tr>
                  <td style="padding:6px 0;color:#666;font-size:13px;">Description</td>
                  <td style="padding:6px 0;font-size:14px;">${safeDesc}</td>
                </tr>
                <tr>
                  <td style="padding:6px 0;color:#666;font-size:13px;">Submitted by</td>
                  <td style="padding:6px 0;font-size:13px;color:#555;">${safeCreatedBy}</td>
                </tr>
              </table>
            </div>

            <p style="color:#555;font-size:14px;">Please log in to the CRM to view and update this work order.</p>
            ${FOOTER}
          </body>
        </html>`,
    });
  },
});

export const sendPaymentNotification = internalAction({
  args: {
    accountantEmail: v.string(),
    senderEmail: v.string(),
    residentName: v.string(),
    residentUnit: v.optional(v.string()),
    docLabel: v.string(),
    docStatus: v.string(),
    updatedAt: v.string(),
  },
  handler: async (_ctx, args) => {
    const safeName = escapeHtml(args.residentName);
    const safeDoc = escapeHtml(args.docLabel);
    const safeStatus = escapeHtml(args.docStatus);
    const safeUnit = args.residentUnit ? escapeHtml(args.residentUnit) : null;
    const safeDate = escapeHtml(args.updatedAt);

    await hercules.email.send({
      from: args.senderEmail,
      to: args.accountantEmail,
      subject: `Payment Document Update: ${args.docLabel} — ${args.residentName}`,
      html: `
        <!DOCTYPE html>
        <html>
          <body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a1a2e;">
            ${HEADER}
            <p style="font-size:16px;">Hello,</p>
            <p>A payment document has been updated in The Abbington CRM and requires your attention.</p>

            <div style="background:#f0fdf4;border-radius:8px;padding:20px;margin:20px 0;border-left:4px solid #22c55e;">
              <table style="width:100%;border-collapse:collapse;">
                <tr>
                  <td style="padding:6px 0;color:#666;font-size:13px;width:140px;">Document</td>
                  <td style="padding:6px 0;font-weight:bold;font-size:15px;">${safeDoc}</td>
                </tr>
                <tr>
                  <td style="padding:6px 0;color:#666;font-size:13px;">Resident</td>
                  <td style="padding:6px 0;font-size:14px;">${safeName}${safeUnit ? ` &mdash; Unit ${safeUnit}` : ""}</td>
                </tr>
                <tr>
                  <td style="padding:6px 0;color:#666;font-size:13px;">Status</td>
                  <td style="padding:6px 0;">
                    <span style="background:#dcfce7;color:#16a34a;padding:3px 10px;border-radius:20px;font-size:13px;font-weight:bold;text-transform:capitalize;">${safeStatus}</span>
                  </td>
                </tr>
                <tr>
                  <td style="padding:6px 0;color:#666;font-size:13px;">Updated</td>
                  <td style="padding:6px 0;font-size:13px;color:#555;">${safeDate}</td>
                </tr>
              </table>
            </div>

            <p style="color:#555;font-size:14px;">Please log in to the CRM to view the full document and take any necessary action.</p>
            ${FOOTER}
          </body>
        </html>`,
    });
  },
});


/** Apartment offer to a waitlist prospect or their family. The body is exactly what staff reviewed. */
export const sendWaitlistOffer = internalAction({
  args: {
    from: v.string(),
    to: v.string(),
    replyTo: v.optional(v.string()),
    subject: v.string(),
    body: v.string(),
    communityName: v.string(),
  },
  handler: async (_ctx, args) => {
    await hercules.email.send({
      from: `The Abbington <${args.from}>`,
      to: args.to,
      reply_to: args.replyTo,
      subject: args.subject,
      text: args.body,
      html: renderOfferEmailHtml(args.body, args.communityName),
    });
    return null;
  },
});

/** Website inquiry: a confirmation to the family and an alert to the community's sales team. */
export const sendWebInquiryEmails = internalAction({
  args: {
    from: v.string(),
    communityName: v.string(),
    family: v.object({ to: v.string(), subject: v.string(), body: v.string() }),
    staff: v.object({ to: v.array(v.string()), subject: v.string(), body: v.string(), leadPath: v.string() }),
    replyTo: v.optional(v.string()),
  },
  handler: async (_ctx, args) => {
    const from = `The Abbington <${args.from}>`;
    await hercules.email.send({
      from,
      to: args.family.to,
      reply_to: args.replyTo,
      subject: args.family.subject,
      text: args.family.body,
      html: renderPlainEmailHtml(args.family.body, args.communityName, `You're receiving this because you contacted ${args.communityName} through our website.`),
    });
    const link = `${getBaseUrl()}${args.staff.leadPath}`;
    const staffBody = `${args.staff.body}\n\nOpen the lead: ${link}`;
    const html = renderPlainEmailHtml(staffBody, args.communityName, "Sent by The Abbington CRM.");
    // One email per person so addresses aren't shared with each other
    await Promise.all(args.staff.to.slice(0, 25).map((to) =>
      hercules.email.send({ from, to, reply_to: args.family.to, subject: args.staff.subject, text: staffBody, html })));
    return null;
  },
});

/** Alert that a scan or fax matched a document staff were waiting for or missing. */
export const sendScanAlert = internalAction({
  args: { to: v.array(v.string()), senderEmail: v.string(), title: v.string(), body: v.string() },
  handler: async (_ctx, args) => {
    const link = escapeHtml(`${getBaseUrl()}/scan-inbox`);
    const html = `
      <!DOCTYPE html>
      <html>
        <body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a1a2e;">
          ${HEADER}
          <div style="background:#f8f9fa;border-radius:8px;padding:16px;margin:20px 0;border-left:4px solid #3b5bdb;">
            <p style="margin:0;font-weight:bold;font-size:16px;">${escapeHtml(args.title)}</p>
            <p style="margin:8px 0 0;font-size:14px;">${escapeHtml(args.body)}</p>
          </div>
          <div style="text-align:center;margin:28px 0;">
            <a href="${link}" style="background:#3b5bdb;color:white;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:bold;display:inline-block;">Open the Scan Inbox</a>
          </div>
          ${FOOTER}
        </body>
      </html>`;
    // One email per person so addresses aren't shared with each other
    await Promise.all(args.to.slice(0, 25).map((to) =>
      hercules.email.send({ from: args.senderEmail, to, subject: args.title, html, text: `${args.body}\n\n${getBaseUrl()}/scan-inbox` })));
    return null;
  },
});
