import { Navigate, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import AgentChat from "@/components/agent-chat.tsx";
import type { AgentChatConfig } from "@/lib/agent-chats.ts";
import { Button } from "@/components/ui/button.tsx";

// Thread ids must be crypto.randomUUID(); anything else in the URL starts a fresh chat
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Props = { title: string; description: string; config: AgentChatConfig };

/** Full-page agent chat. The thread id lives in ?chat= so a reload reopens the same chat. */
export default function AgentChatPage({ title, description, config }: Props) {
  const [params, setParams] = useSearchParams();
  const fromUrl = params.get("chat");
  const threadId = fromUrl && UUID.test(fromUrl) ? fromUrl : null;
  const Icon = config.icon;

  const startNew = () => setParams({ chat: crypto.randomUUID() });

  // First visit: give the chat an id in the URL (replace so Back doesn't bounce here)
  if (!threadId) return <Navigate to={`?chat=${crypto.randomUUID()}`} replace />;

  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Icon className="size-6 text-primary" />
            {title}
          </h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <Button variant="secondary" onClick={startNew} className="cursor-pointer">
          <Plus className="size-4" /> New chat
        </Button>
      </div>
      <div className="min-h-[28rem] flex-1">
        {/* key: a new thread id remounts the chat so it never mixes two conversations */}
        <AgentChat key={threadId} threadId={threadId} config={config} />
      </div>
    </div>
  );
}
