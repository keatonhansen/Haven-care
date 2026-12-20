import type { HerculesAgentApi } from "@usehercules/agents/tanstack";
import { CreditCard, Headset, type LucideIcon } from "lucide-react";
import { api } from "@/convex/_generated/api.js";

/** Which agent a chat talks to, and the words it shows. */
export type AgentChatConfig = {
  // The chat's Stop button needs cancel, which the package type marks optional
  api: HerculesAgentApi & Required<Pick<HerculesAgentApi, "cancel">>;
  /** Short name used in sentences, e.g. "customer service". */
  topic: string;
  agentName: string;
  icon: LucideIcon;
  emptyTitle: string;
  placeholder: string;
};

export const CUSTOMER_SERVICE_CHAT: AgentChatConfig = {
  api: api.agent,
  topic: "customer service",
  agentName: "Customer Service Agent",
  icon: Headset,
  emptyTitle: "How can we help?",
  placeholder: "Type your question...",
};

export const BILLING_CHAT: AgentChatConfig = {
  api: api.billingAgent,
  topic: "billing and account support",
  agentName: "Billing And Account Specialist",
  icon: CreditCard,
  emptyTitle: "Questions about billing or your account?",
  placeholder: "Ask about an invoice, payment, or account setting...",
};
