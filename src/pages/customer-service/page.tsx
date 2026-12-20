import AgentChatPage from "@/components/agent-chat-page.tsx";
import { CUSTOMER_SERVICE_CHAT } from "@/lib/agent-chats.ts";

/** Customer Service Agent chat. */
export default function CustomerServicePage() {
  return (
    <AgentChatPage
      title="Customer Service"
      description="Chat with our Customer Service Agent. Replies appear as they are written."
      config={CUSTOMER_SERVICE_CHAT}
    />
  );
}
