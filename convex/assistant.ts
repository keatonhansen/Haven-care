"use node";

import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { ConvexError, v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel.d.ts";
import { ASSISTANT_MODEL, MAX_TOOL_ROUNDS, SYSTEM_PROMPT, TOOLS, cleanHistory, isToolName } from "./assistantLogic.ts";

const openai = new OpenAI({
  baseURL: "https://ai-gateway.hercules.app/v1",
  apiKey: process.env.HERCULES_API_KEY,
});

/** Ask Claude a question. It looks up residents, appointments and incidents as the signed-in person. */
export const ask = action({
  args: {
    locationId: v.optional(v.id("locations")),
    messages: v.array(v.object({ role: v.union(v.literal("user"), v.literal("assistant")), content: v.string() })),
  },
  handler: async (ctx, args): Promise<{ reply: string }> => {
    const history = cleanHistory(args.messages);
    if (!history.ok) throw new ConvexError({ code: "BAD_REQUEST", message: history.message });
    const session = await ctx.runMutation(internal.assistantData.start, { locationId: args.locationId });
    const question = history.value[history.value.length - 1].content;

    const context = `Community: ${session.locationName}. Staff member: ${session.userName} (role: ${session.role}). Today (UTC): ${new Date().toISOString()}.`;
    const messages: ChatCompletionMessageParam[] = [
      { role: "system", content: `${SYSTEM_PROMPT}\n\n${context}` },
      ...history.value.map((m) => ({ role: m.role, content: m.content })),
    ];
    const looked: { leadId: Id<"leads">; name: string }[] = [];

    try {
      for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        const response = await openai.chat.completions.create({
          model: ASSISTANT_MODEL,
          messages,
          // On the last round, make Claude answer with what it has
          ...(round < MAX_TOOL_ROUNDS ? { tools: TOOLS } : {}),
        });
        const msg = response.choices[0]?.message;
        const calls = (msg?.tool_calls ?? []).filter((c) => c.type === "function");
        if (!msg || calls.length === 0) {
          if (looked.length) await ctx.runMutation(internal.assistantData.logLookups, { residents: looked, question });
          return { reply: msg?.content?.trim() || "Sorry, I couldn't come up with an answer. Please try rephrasing." };
        }
        messages.push({ role: "assistant", content: msg.content ?? "", tool_calls: calls });
        for (const call of calls) {
          const name = call.function.name;
          const result = isToolName(name)
            ? await ctx.runQuery(internal.assistantData.runTool, { locationId: session.locationId, tool: name, rawArgs: call.function.arguments })
            : { text: "Unknown tool.", residents: [] };
          looked.push(...result.residents);
          messages.push({ role: "tool", tool_call_id: call.id, content: result.text });
        }
      }
    } catch (error) {
      if (error instanceof ConvexError) throw error;
      console.error("Staff assistant failed", error);
      throw new ConvexError({ code: "EXTERNAL_SERVICE_ERROR", message: "Claude is unavailable right now. Please try again in a moment." });
    }
    if (looked.length) await ctx.runMutation(internal.assistantData.logLookups, { residents: looked, question });
    return { reply: "Sorry, that question needed too many lookups. Try asking something more specific." };
  },
});
