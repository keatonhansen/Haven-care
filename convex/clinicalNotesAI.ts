"use node";

import { stableToken } from "./authIdentity";
import OpenAI from "openai";
import { v } from "convex/values";
import { action } from "./residentServer";
import { internal } from "./_generated/api";
import { ConvexError } from "convex/values";
import { ASSISTANT_MODEL } from "./assistantLogic.ts";
import { CARE_PLAN_PROMPT, CLINICAL_SUMMARY_PROMPT, plainText } from "./draftingLogic.ts";

const openai = new OpenAI({
  baseURL: "https://ai-gateway.hercules.app/v1",
  apiKey: process.env.HERCULES_API_KEY,
});

// Build a readable summary of assessment data for the prompt
function summarizeAssessments(assessments: Array<Record<string, unknown>>): string {
  if (assessments.length === 0) return "No assessments on file.";
  return assessments
    .map((a) => {
      const lines: string[] = [`Type: ${String(a.assessmentType).toUpperCase()} | Status: ${a.status} | Date: ${a.completedDate ?? a.scheduledDate ?? "unknown"}`];
      if (a.adlBathing) lines.push(`  ADL scores — Bathing:${a.adlBathing} Dressing:${a.adlDressing} Toileting:${a.adlToileting} Transferring:${a.adlTransferring} Continence:${a.adlContinence} Feeding:${a.adlFeeding}`);
      if (a.fallRiskScore !== undefined) lines.push(`  Fall risk score: ${a.fallRiskScore} (${a.fallRiskLevel})`);
      if (a.cognitiveScore !== undefined) lines.push(`  Cognitive (MMSE): ${a.cognitiveScore} — ${a.cognitiveLevel}`);
      if (a.painScore !== undefined) lines.push(`  Pain: ${a.painScore}/10 — ${a.painLocation ?? ""} ${a.painFrequency ?? ""}`);
      if (a.nutritionWeight) lines.push(`  Weight: ${a.nutritionWeight} lbs, BMI: ${a.nutritionBmi}, Risk: ${a.nutritionRisk}`);
      if (a.notes) lines.push(`  Notes: ${a.notes}`);
      if (a.recommendations) lines.push(`  Recommendations: ${a.recommendations}`);
      return lines.join("\n");
    })
    .join("\n\n");
}

function summarizeIncidents(incidents: Array<Record<string, unknown>>): string {
  if (incidents.length === 0) return "No incidents on file.";
  return incidents
    .map((i) =>
      [
        `${i.incidentDate} — ${String(i.incidentType).replace("_", " ").toUpperCase()} (${i.severity}) [${i.status}]`,
        `  ${i.description}`,
        i.immediateAction ? `  Immediate action: ${i.immediateAction}` : "",
        i.injuryOccurred ? `  INJURY OCCURRED: ${i.injuryDescription ?? ""}` : "",
        i.followUpNotes ? `  Follow-up: ${i.followUpNotes}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");
}

function summarizeActivities(activities: Array<Record<string, unknown>>): string {
  if (activities.length === 0) return "No recent activities.";
  return activities
    .map((a) => `[${a.type}] ${a.content}`)
    .join("\n");
}

type ResidentContext = {
  lead: Record<string, unknown>;
  assessments: Array<Record<string, unknown>>;
  incidents: Array<Record<string, unknown>>;
  activities: Array<Record<string, unknown>>;
};

export const generateClinicalNote = action({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<{
    noteId: string;
    aiGeneratedNote: string;
    carePlanSuggestions: string;
    dataRangeStart: string;
    dataRangeEnd: string;
    includedAssessments: boolean;
    includedIncidents: boolean;
    includedActivities: boolean;
  }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    // Checks clinical notes access, the resident's community and the hourly Claude limit
    await ctx.runMutation(internal.drafting.begin, { kind: "clinical_summary", leadId: args.leadId });

    const context = await ctx.runQuery(internal.clinicalNotes.getResidentContext, {
      leadId: args.leadId,
    }) as ResidentContext | null;

    if (!context) throw new ConvexError({ message: "Resident not found", code: "NOT_FOUND" });

    const { lead, assessments, incidents, activities } = context;
    const residentName = `${lead.firstName ?? ""} ${lead.lastName ?? ""}`.trim();
    const now = new Date().toISOString();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const today = now.slice(0, 10);

    const systemPrompt = CLINICAL_SUMMARY_PROMPT;

    const userPrompt = `Write a clinical note for resident: ${residentName}
Care Level: ${lead.careLevel ?? "Not specified"}
Diagnoses: ${lead.diagnoses ?? "Not documented"}
Medications: ${lead.medications ?? "Not documented"}
Allergies: ${lead.allergies ?? "None documented"}
Primary Physician: ${lead.primaryPhysician ?? "Not specified"}
Advance Directive: ${lead.advanceDirective ?? "Not documented"}

=== RECENT ASSESSMENTS (last 10) ===
${summarizeAssessments(assessments)}

=== RECENT INCIDENTS (last 10) ===
${summarizeIncidents(incidents)}

=== RECENT ACTIVITIES / NOTES (last 20) ===
${summarizeActivities(activities)}

Date range: ${thirtyDaysAgo} to ${today}

Write the clinical note now:`;

    let aiGeneratedNote = "";
    let carePlanSuggestions = "";
    try {
      const [noteResponse, carePlanResponse] = await Promise.all([
        openai.chat.completions.create({
          model: ASSISTANT_MODEL,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          temperature: 0.3,
        }),
        openai.chat.completions.create({
          model: ASSISTANT_MODEL,
          messages: [
            { role: "system", content: CARE_PLAN_PROMPT },
            {
              role: "user",
              content: `Resident: ${residentName}
Care Level: ${lead.careLevel ?? "Not specified"}
Diagnoses: ${lead.diagnoses ?? "Not documented"}

ASSESSMENTS SUMMARY:
${summarizeAssessments(assessments)}

INCIDENTS SUMMARY:
${summarizeIncidents(incidents)}

Provide 3–5 care plan recommendations:`,
            },
          ],
          temperature: 0.3,
        }),
      ]);
      aiGeneratedNote = plainText(noteResponse.choices[0]?.message?.content ?? "");
      carePlanSuggestions = plainText(carePlanResponse.choices[0]?.message?.content ?? "");
    } catch (error) {
      console.error("Clinical note draft failed", error);
      throw new ConvexError({ code: "EXTERNAL_SERVICE_ERROR", message: "Claude is unavailable right now. Please try again in a moment." });
    }
    if (!aiGeneratedNote) throw new ConvexError({ code: "EXTERNAL_SERVICE_ERROR", message: "Claude's draft didn't come through. Please try again." });

    // Save to DB via mutation
    const noteId = await ctx.runMutation(internal.clinicalNotesInternal.createNoteInternal, {
      leadId: args.leadId,
      aiGeneratedNote,
      finalNote: aiGeneratedNote,
      carePlanSuggestions,
      dataRangeStart: thirtyDaysAgo,
      dataRangeEnd: today,
      includedAssessments: assessments.length > 0,
      includedIncidents: incidents.length > 0,
      includedActivities: activities.length > 0,
      generatedByToken: stableToken(identity),
    });

    return {
      noteId: noteId as string,
      aiGeneratedNote,
      carePlanSuggestions,
      dataRangeStart: thirtyDaysAgo,
      dataRangeEnd: today,
      includedAssessments: assessments.length > 0,
      includedIncidents: incidents.length > 0,
      includedActivities: activities.length > 0,
    };
  },
});
