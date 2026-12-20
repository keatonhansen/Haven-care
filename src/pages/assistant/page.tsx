import { useState } from "react";
import { Bot, Lock } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import CommunityPicker from "@/components/community-picker.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { usePermissions } from "@/hooks/use-permissions.ts";
import AssistantChat from "./_components/assistant-chat.tsx";

/** Claude-powered staff assistant: questions about residents, schedules and the app. */
export default function AssistantPage() {
  const { homeId, choose } = useHomeCommunity();
  const [picked, setPicked] = useState<Id<"locations"> | null>(null);
  const locationId = picked ?? homeId;
  const perms = usePermissions();

  return (
    <div className="h-full flex flex-col max-w-4xl mx-auto p-4 sm:p-6 gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Bot className="w-6 h-6 text-primary" />Staff Assistant</h1>
          <p className="text-sm text-muted-foreground">Powered by Claude. Ask about residents, appointments, incidents or how to use the app.</p>
        </div>
        {/* Changing community starts fresh so answers never mix two communities */}
        <CommunityPicker value={locationId ?? null} onChange={(id) => { setPicked(id); choose(id); }} />
      </div>

      {!perms.loaded ? (
        <Skeleton className="flex-1 min-h-96 rounded-2xl" />
      ) : !perms.can("ai_assistant", "edit") ? (
        <Empty className="border rounded-2xl">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Lock /></EmptyMedia>
            <EmptyTitle>The assistant is turned off for your role</EmptyTitle>
            <EmptyDescription>Ask an administrator to turn on "Staff Assistant (Claude)" in Settings → Permissions.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex-1 min-h-[28rem]">
          <AssistantChat key={locationId ?? "home"} locationId={locationId} />
        </div>
      )}
    </div>
  );
}
