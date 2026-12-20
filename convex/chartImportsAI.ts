"use node";

import OpenAI from "openai";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { PROFILE_FIELDS, normalizeExtraction } from "./chartImportLogic";

const openai = new OpenAI({
  baseURL: "https://ai-gateway.hercules.app/v1",
  apiKey: process.env.HERCULES_API_KEY,
});

const PROFILE_HINTS = PROFILE_FIELDS.map((f) => `    "${f.key}": "${f.label}"`).join(",\n");

const SYSTEM = `You read documents received by an assisted living community (hospital discharge summaries, history and physicals, physician orders, face sheets, MAR printouts, insurance cards, POA paperwork, home health or hospice referrals) and pull out information for the resident's chart.

Rules:
- Copy only what the document actually says. Never guess or infer. Leave out anything not clearly stated.
- Dates as YYYY-MM-DD.
- Phone numbers as written, e.g. (435) 555-1234.
- diagnoses: comma-separated list of conditions as written.
- allergies: comma-separated; use "NKDA" if the document says no known drug allergies.
- advanceDirective: one of full_code, dnr, dni, dnr_dni, comfort_care.
- homeHealthAgency / hospiceAgency: agency name plus phone if given.
- responsibleParty*: the person financially or legally responsible, if listed separately from the POA.
- medications: every medication listed as current or ordered (not discontinued ones), one entry each.
- hasPhysicianSignature: true only if the document visibly carries a physician/prescriber signature or e-signature.
- vitals: each set of vital signs or weight with its date. Weight in lbs (convert kg × 2.205), temperature in °F.
- clinicalSummary: a short factual summary (under 150 words) of clinical history, hospital course and follow-up instructions, if the document contains any.

Return ONLY JSON in this shape (omit keys you have no value for):
{
  "documentKind": "e.g. Hospital discharge summary",
  "documentDate": "YYYY-MM-DD",
  "residentName": "name as written on the document",
  "profile": {
${PROFILE_HINTS}
  },
  "medications": [{ "name": "", "dose": "", "route": "", "frequency": "", "instructions": "", "prescriber": "" }],
  "hasPhysicianSignature": false,
  "vitals": [{ "date": "YYYY-MM-DD", "weight": 0, "systolic": 0, "diastolic": 0, "pulse": 0, "oxygenSat": 0, "glucose": 0, "temperature": 0 }],
  "clinicalSummary": ""
}`;

function errorMessage(err: unknown): string {
  if (err instanceof OpenAI.APIError) {
    if (err.status === 413) return "File is too large to read";
    if (err.status === 402) return "Out of AI credits. Add credits under Billing > Cloud Usage.";
    return `Reading service error (${err.status ?? "network"})`;
  }
  return err instanceof Error ? err.message : "Couldn't read this document";
}

/** Reads one uploaded document and stores what it found for staff review. Never writes to the chart itself. */
export const read = internalAction({
  args: { importId: v.id("chart_imports") },
  handler: async (ctx, args): Promise<null> => {
    const job = await ctx.runQuery(internal.chartImports.getForReading, { importId: args.importId });
    if (!job) return null;
    try {
      const blob = await ctx.storage.get(job.storageId);
      if (!blob) throw new Error("Uploaded file is missing");
      const dataUrl = `data:${job.mimeType};base64,${Buffer.from(await blob.arrayBuffer()).toString("base64")}`;
      const filePart: OpenAI.Chat.Completions.ChatCompletionContentPart = job.mimeType === "application/pdf"
        ? { type: "file", file: { filename: job.fileName, file_data: dataUrl } }
        : { type: "image_url", image_url: { url: dataUrl } };

      const response = await openai.chat.completions.create({
        model: "openai/gpt-6-luna",
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM },
          {
            role: "user",
            content: [
              { type: "text", text: `This document was received for resident ${job.residentName}. Extract chart information.` },
              filePart,
            ],
          },
        ],
      });
      const raw = response.choices[0]?.message?.content ?? "";
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new Error("The reader returned an unreadable answer. Try again.");
      }
      await ctx.runMutation(internal.chartImports.saveResult, {
        importId: args.importId,
        result: { ok: true, extracted: normalizeExtraction(parsed) },
      });
    } catch (err) {
      console.error("chart import read failed", err);
      await ctx.runMutation(internal.chartImports.saveResult, {
        importId: args.importId,
        result: { ok: false, error: errorMessage(err) },
      });
    }
    return null;
  },
});
