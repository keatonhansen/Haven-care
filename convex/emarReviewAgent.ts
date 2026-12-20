import { HerculesAgents } from "@usehercules/agents/convex";
import { components, internal } from "./_generated/api";

// EMAR Clinical Review Agent. Manual reviews go through `send` as the signed-in staff member;
// daily reviews start from a scheduled function for the staff member who turned them on.
// Its events arrive on the shared route registered by `support` in http.ts.
export const emarReviewer: HerculesAgents = new HerculesAgents(components.herculesAgents, {
  agentId: "01MA7GG7G93RZPDBM8CQV9MSBW",
  onRunFinished: internal.emarReviews.onRunFinished,
});
