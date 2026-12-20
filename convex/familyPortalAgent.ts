import { HerculesAgents } from "@usehercules/agents/convex";
import { components, internal } from "./_generated/api";

// Family Portal Agent. Only the weekly job in familyDigests.ts starts its runs; the page never calls it.
// Its events arrive on the shared route registered by `support` in http.ts (one route serves all agents).
export const familyAgent: HerculesAgents = new HerculesAgents(components.herculesAgents, {
  agentId: "01MA7GJWTMCNTPDG1FA738E2K9",
  onRunFinished: internal.familyDigests.onRunFinished,
});
