"use node";

import OpenAI from "openai";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { FILING_TARGETS } from "./scanInboxLogic";
import { TRAINING_KEY_GUIDE } from "./trainingScanLogic";
import { VACCINE_KINDS } from "./residentVaccineLogic";

const openai = new OpenAI({
  baseURL: "https://ai-gateway.hercules.app/v1",
  apiKey: process.env.HERCULES_API_KEY,
});

const TARGET_LIST = FILING_TARGETS.map((t) => `- ${t.key} (${t.person}): ${t.label}`).join("\n");

const SYSTEM = `You sort scanned paperwork for an assisted living community. Most documents are about ONE person: either a staff member (employee onboarding papers, licenses, certifications, background checks, TB tests) or a resident (admission paperwork, consents, agreements, physician paperwork, advance directives).

Decide:
- personKind: "staff" or "resident"
- personName: the person the document is about, exactly as written (not the doctor, notary, witness or signer for someone else)
- target: the single best place to file it, from this list (use the key):
${TARGET_LIST}
- issuedDate / expiryDate as YYYY-MM-DD when the document states them. For a TB test, issuedDate is the date read. For a background check, issuedDate is the clearance date.
- certNumber and issuingBody for licenses and certificates when shown
- documentKind: a short description such as "American Heart Association BLS card"
- summary: one sentence on what the document is

Rules:
- Copy only what the document says. Never guess dates or numbers.
- If a name below closely matches the name on the document, write the name as it appears in the list.
- Leave out any key you have no value for.

Training sign-in sheets and training certificates are different: they can list many staff. For these, set target to "training:sheet", personKind to "staff", leave personName empty, and add a "training" object:
- title: the training topic or activity as written
- date: YYYY-MM-DD
- hours: number of hours, only if stated
- trainerName: who led or presented it
- attendees: every staff name signed or printed on the sheet (or the one name on a certificate), each as a string. Leave out the trainer unless they also signed as an attendee.
- topics / competencies / orientationItems: arrays of the matching keys below, only those the training clearly covered
${TRAINING_KEY_GUIDE}

Resident vaccine records (immunization cards, pharmacy or clinic vaccine records, state registry printouts, flu/COVID/pneumonia consent forms showing a dose, TB skin test or blood test results, chest x-rays for TB) are also different. For these, set target to "vaccine:record", personKind to "resident", personName to the resident, and add a "vaccines" array with one entry per dose or test shown:
- vaccine: one of ${VACCINE_KINDS.join(", ")} (tb_skin = PPD/Mantoux skin test, tb_blood = QuantiFERON/T-SPOT, pneumonia = Prevnar/Pneumovax/PCV/PPSV)
- date: YYYY-MM-DD the dose was given, or for a TB test the date it was read
- result: "negative" or "positive" for TB tests only
- product: brand or type if shown (e.g. "Fluzone High-Dose", "Prevnar 20", "Moderna")
- declined: true only if the paper records the resident refusing that vaccine
A staff member's own TB test is NOT a resident vaccine record; file it as cert:tb_test.

Return ONLY JSON: {"personKind":"","personName":"","target":"","documentKind":"","issuedDate":"","expiryDate":"","certNumber":"","issuingBody":"","summary":"","training":{"kind":"","title":"","date":"","hours":0,"trainerName":"","attendees":[],"topics":[],"competencies":[],"orientationItems":[]},"vaccines":[{"vaccine":"","date":"","result":"","product":"","declined":false}]}
Leave out "training" for anything that isn't a training sheet or certificate, and "vaccines" for anything that isn't a resident vaccine record.`;

function errorMessage(err: unknown): string {
  if (err instanceof OpenAI.APIError) {
    if (err.status === 413) return "File is too large to read";
    if (err.status === 402) return "Out of AI credits. Add credits under Billing > Cloud Usage.";
    return `Reading service error (${err.status ?? "network"})`;
  }
  return err instanceof Error ? err.message : "Couldn't read this document";
}

/** Identifies whose document a scan is and where it belongs. Nothing is filed until staff confirm. */
export const read = internalAction({
  args: { id: v.id("scan_inbox") },
  handler: async (ctx, args): Promise<null> => {
    const job = await ctx.runQuery(internal.scanInbox.getForReading, { id: args.id });
    if (!job) return null;
    try {
      const blob = await ctx.storage.get(job.storageId);
      if (!blob) throw new Error("Uploaded file is missing");
      const dataUrl = `data:${job.mimeType};base64,${Buffer.from(await blob.arrayBuffer()).toString("base64")}`;
      const filePart: OpenAI.Chat.Completions.ChatCompletionContentPart = job.mimeType === "application/pdf"
        ? { type: "file", file: { filename: job.fileName, file_data: dataUrl } }
        : { type: "image_url", image_url: { url: dataUrl } };
      const roster = `Staff on file: ${job.staffNames.slice(0, 400).join("; ") || "none"}\nResidents on file: ${job.residentNames.slice(0, 400).join("; ") || "none"}`;

      const response = await openai.chat.completions.create({
        model: "openai/gpt-6-luna",
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: [{ type: "text", text: `${roster}\n\nIdentify this document.` }, filePart] },
        ],
      });
      const raw = response.choices[0]?.message?.content ?? "";
      await ctx.runMutation(internal.scanInbox.saveResult, { id: args.id, result: { ok: true, raw: raw.slice(0, 20000) } });
    } catch (err) {
      console.error("scan inbox read failed", err);
      await ctx.runMutation(internal.scanInbox.saveResult, { id: args.id, result: { ok: false, error: errorMessage(err) } });
    }
    return null;
  },
});
