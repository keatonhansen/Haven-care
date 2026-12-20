import { HerculesAgents } from "@usehercules/agents/convex";
import { components } from "./_generated/api";

// Customer Service Agent. Runs only for signed-in users: send derives the user from ctx.auth.
export const support: HerculesAgents = new HerculesAgents(components.herculesAgents, {
  agentId: "01MA7FSKCA30RPVP2P87RT08EK",
});

// send, thread, cancel, claimPageAction and deleteThread, for the page.
export const { send, thread, cancel, claimPageAction, deleteThread } = support.api();
