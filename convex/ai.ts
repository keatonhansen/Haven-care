"use node";

import OpenAI from "openai";
import { v } from "convex/values";
import { action, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { ActionCtx } from "./_generated/server";

const openai = new OpenAI({
  baseURL: "https://ai-gateway.hercules.app/v1",
  apiKey: process.env.HERCULES_API_KEY,
});

// Transcribe a stored audio file and extract resident fields
export const transcribeAndExtract = action({
  args: { recordingId: v.id("recordings") },
  handler: async (ctx, args): Promise<{ transcript: string; fields: Record<string, string> }> => {
    // Auth check — must be a valid staff user
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    // Same resident access as opening the record: role, unlocked session, community or break-glass
    const recording = await ctx.runQuery(internal.recordings.getForCaller, { id: args.recordingId });
    if (!recording) throw new Error("Recording not found");

    // 1. Fetch audio blob from storage
    const audioBlob = await ctx.storage.get(recording.storageId);
    if (!audioBlob) throw new Error("Audio file not found in storage");

    // 2. Transcribe with Whisper
    const audioFile = new File([audioBlob], recording.fileName, { type: audioBlob.type || "audio/webm" });
    const transcription = await openai.audio.transcriptions.create({
      file: audioFile,
      model: "openai/gpt-4o-transcribe",
      prompt: "This is a conversation between a senior living community admissions coordinator and a prospective resident or their family member, discussing admission, care needs, medical history, and personal preferences.",
    });
    const transcript = transcription.text;

    // 3. Extract structured resident fields with GPT
    const extractionResponse = await openai.chat.completions.create({
      model: "openai/gpt-5-mini",
      messages: [
        {
          role: "system",
          content: `You are a senior living admissions assistant. Extract structured information about the prospective resident from the conversation transcript below. Return ONLY a valid JSON object with these keys (omit any key where information was not mentioned):

{
  "firstName": "string",
  "lastName": "string",
  "dateOfBirth": "YYYY-MM-DD",
  "phone": "string",
  "email": "string",
  "address": "string",
  "careLevel": "string (e.g. Assisted Living, Memory Care, Independent)",
  "unitPreference": "string",
  "diagnoses": "string (comma-separated list of medical conditions)",
  "allergies": "string (comma-separated)",
  "medications": "string (comma-separated)",
  "mobilityNotes": "string",
  "dietaryRestrictions": "string",
  "hobbies": "string",
  "profession": "string",
  "maritalStatus": "string",
  "religion": "string",
  "petInfo": "string",
  "veteranStatus": "string",
  "poaName": "string",
  "poaRelationship": "string",
  "poaPhone": "string",
  "poaEmail": "string",
  "primaryPhysician": "string",
  "preferredHospital": "string",
  "insuranceInfo": "string",
  "moveInDate": "YYYY-MM-DD",
  "generalNotes": "string (any other important details)"
}

Only include fields that were clearly mentioned in the conversation.`,
        },
        {
          role: "user",
          content: `Transcript:\n\n${transcript}`,
        },
      ],
      response_format: { type: "json_object" },
    });

    const rawJson = extractionResponse.choices[0]?.message?.content ?? "{}";
    const fields = JSON.parse(rawJson) as Record<string, string>;

    // 4. Save transcript and extracted fields back to the recording
    await ctx.runMutation(internal.recordings.saveTranscript, {
      id: args.recordingId,
      transcript,
      extractedFields: rawJson,
    });

    return { transcript, fields };
  },
});
