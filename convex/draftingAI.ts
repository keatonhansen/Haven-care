"use node";

import OpenAI from "openai";
import { ConvexError, v } from "convex/values";
import { action } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { shiftValidator } from "./careCharting.ts";
import { ASSISTANT_MODEL } from "./assistantLogic.ts";
import {
  CARE_NOTE_PROMPT, HANDOFF_PROMPT, INCIDENT_PROMPT, MAX_DRAFT_INPUT, MAX_ROUGH_CHARS,
  checkText, handoffFacts, parseIncidentDraft, plainText, type IncidentDraft,
} from "./draftingLogic.ts";

const openai = new OpenAI({
  baseURL: "https://ai-gateway.hercules.app/v1",
  apiKey: process.env.HERCULES_API_KEY,
});

async function askClaude(system: string, user: string): Promise<string> {
  try {
    const res = await openai.chat.completions.create({
      model: ASSISTANT_MODEL,
      temperature: 0.2,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    });
    const text = res.choices[0]?.message?.content?.trim();
    if (!text) throw new Error("Empty reply");
    return text;
  } catch (error) {
    console.error("Claude draft failed", error);
    throw new ConvexError({ code: "EXTERNAL_SERVICE_ERROR", message: "Claude is unavailable right now. Please try again in a moment." });
  }
}

const requireText = (raw: string, max: number, empty: string) => {
  const r = checkText(raw, max, empty);
  if (!r.ok) throw new ConvexError({ code: "BAD_REQUEST", message: r.message });
  return r.value;
};

/** Drafts shift handoff notes from the live shift report plus anything the nurse jotted down. */
export const draftHandoff = action({
  args: {
    date: v.string(),
    shift: shiftValidator,
    tzOffsetMinutes: v.number(),
    locationId: v.optional(v.id("locations")),
    roughNotes: v.string(),
  },
  handler: async (ctx, args): Promise<{ draft: string }> => {
    const rough = args.roughNotes.trim().slice(0, MAX_ROUGH_CHARS);
    const { locationId } = await ctx.runMutation(internal.drafting.begin, { kind: "handoff", locationId: args.locationId });
    const report = await ctx.runQuery(api.handoff.report, { date: args.date, shift: args.shift, tzOffsetMinutes: args.tzOffsetMinutes, locationId });
    if (!report) throw new ConvexError({ code: "FORBIDDEN", message: "This report isn't available for your account" });
    const facts = handoffFacts(report).slice(0, MAX_DRAFT_INPUT);
    const prompt = `${args.shift} shift on ${args.date}.\n\nWhat the app recorded this shift:\n${facts}\n\nThe outgoing staff member's own notes:\n${rough || "(none)"}\n\nWrite the handoff now.`;
    return { draft: plainText(await askClaude(HANDOFF_PROMPT, prompt)) };
  },
});

/** Turns a caregiver's rough notes into the incident report's narrative fields. Nothing is saved. */
export const draftIncident = action({
  args: {
    roughNotes: v.string(),
    incidentType: v.string(),
    residentName: v.optional(v.string()),
    place: v.optional(v.string()),
    locationId: v.optional(v.id("locations")),
    leadId: v.optional(v.id("leads")),
  },
  handler: async (ctx, args): Promise<IncidentDraft> => {
    const rough = requireText(args.roughNotes, MAX_ROUGH_CHARS, "Type a few words about what happened first");
    await ctx.runMutation(internal.drafting.begin, { kind: "incident", locationId: args.locationId, leadId: args.leadId });
    const context = [
      `Incident type: ${args.incidentType.replace(/_/g, " ").slice(0, 60)}`,
      args.residentName?.trim() && `Resident: ${args.residentName.trim().slice(0, 100)}`,
      args.place?.trim() && `Where: ${args.place.trim().slice(0, 100)}`,
    ].filter(Boolean).join("\n");
    const reply = await askClaude(INCIDENT_PROMPT, `${context}\n\nStaff notes:\n${rough}`);
    const draft = parseIncidentDraft(reply);
    if (!draft) throw new ConvexError({ code: "EXTERNAL_SERVICE_ERROR", message: "Claude's draft didn't come through. Please try again." });
    return draft;
  },
});

/** Cleans up a care note the staff member typed. Facts stay the same; nothing is saved. */
export const polishNote = action({
  args: { text: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args): Promise<{ draft: string }> => {
    const text = requireText(args.text, MAX_ROUGH_CHARS, "Write the note first");
    await ctx.runMutation(internal.drafting.begin, { kind: "care_note", locationId: args.locationId });
    return { draft: plainText(await askClaude(CARE_NOTE_PROMPT, text)) };
  },
});
