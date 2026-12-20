import { Hercules } from "@usehercules/sdk";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { extractReply, FREE_MODEL, openRouterErrorCode } from "./techSupportLogic";

const OPENROUTER_CONNECTION_ID = "01M9YMF1M9GFF36Z53N05BFBGQ";
const hercules = new Hercules({ apiKey: process.env.HERCULES_API_KEY ?? "", apiVersion: "2025-12-09" });

// Cache the pulled key in memory so we don't hit the connector on every answer.
let cachedKey: { value: string; expiresAt: number } | null = null;

async function getOpenRouterKey(forceRefresh: boolean): Promise<string> {
  if (!forceRefresh && cachedKey && cachedKey.expiresAt > Date.now() + 2 * 60 * 1000) return cachedKey.value;
  const { secrets, expires_at } = await hercules.connectors.credentials("openrouter", {
    connection_id: OPENROUTER_CONNECTION_ID,
  });
  const value = secrets.api_key;
  if (typeof value !== "string" || value === "") throw new Error("connector_not_connected");
  cachedKey = { value, expiresAt: expires_at ? Date.parse(expires_at) : Number.POSITIVE_INFINITY };
  return value;
}

type Outcome = { ok: true; text: string } | { ok: false; code: string };

async function callFreeModel(prompt: string, key: string): Promise<{ status: number; text: string | null }> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    // Only the free router, with no paid fallbacks, so a request can never be billed.
    body: JSON.stringify({ model: FREE_MODEL, max_tokens: 3000, messages: [{ role: "user", content: prompt }] }),
  });
  if (!res.ok) return { status: res.status, text: null };
  return { status: res.status, text: extractReply(await res.json()) };
}

async function answer(prompt: string): Promise<Outcome> {
  let key: string;
  try {
    key = await getOpenRouterKey(false);
  } catch (error) {
    const raw = error instanceof Error ? error.message : "";
    const code = ["connector_not_connected", "credentials_unavailable", "connection_not_linked"].find((c) =>
      raw.includes(c),
    );
    return { ok: false, code: code ?? "ai_unavailable" };
  }
  // A random free model can return an empty reply; one retry usually reaches a different model.
  for (let attempt = 0; attempt < 2; attempt++) {
    let result = await callFreeModel(prompt, key);
    if (result.status === 401) {
      key = await getOpenRouterKey(true);
      result = await callFreeModel(prompt, key);
    }
    if (result.text) return { ok: true, text: result.text };
    if (result.status >= 400) return { ok: false, code: openRouterErrorCode(result.status) };
  }
  return { ok: false, code: "run_failed" };
}

/** Writes the answer for one saved request or digest. Always finishes the row so nothing stays "running". */
export const generate = internalAction({
  args: { runId: v.string(), prompt: v.string() },
  handler: async (ctx, args): Promise<null> => {
    let outcome: Outcome;
    try {
      outcome = await answer(args.prompt);
    } catch (error) {
      console.error("Tech support answer failed:", error);
      outcome = { ok: false, code: "run_failed" };
    }
    if (!outcome.ok) console.error(`Tech support run ${args.runId} failed: ${outcome.code}`);
    await ctx.runMutation(internal.techSupport.finishRun, {
      runId: args.runId,
      answer: outcome.ok ? outcome.text : null,
      errorCode: outcome.ok ? null : outcome.code,
    });
    return null;
  },
});
