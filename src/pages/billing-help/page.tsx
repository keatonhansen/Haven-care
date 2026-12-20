import AgentChatPage from "@/components/agent-chat-page.tsx";
import { BILLING_CHAT } from "@/lib/agent-chats.ts";

/** Billing And Account Specialist chat. */
export default function BillingHelpPage() {
  return (
    <AgentChatPage
      title="Billing & Account Help"
      description="Chat with our Billing And Account Specialist. Replies appear as they are written."
      config={BILLING_CHAT}
    />
  );
}
