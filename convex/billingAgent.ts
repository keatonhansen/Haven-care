import { HerculesAgents } from "@usehercules/agents/convex";
import { components } from "./_generated/api";

// Billing And Account Specialist. Runs only for signed-in users: send derives the user from ctx.auth.
// Its events arrive on the shared route registered by `support` in http.ts (one route serves all agents).
export const billing: HerculesAgents = new HerculesAgents(components.herculesAgents, {
  agentId: "01MA7G3HJA8E61SAHYT1S5RK22",
});

// send, thread, cancel, claimPageAction and deleteThread, for the page.
export const { send, thread, cancel, claimPageAction, deleteThread } = billing.api();
