import ReactMarkdown from "react-markdown";
import { Bot, User } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import type { ChatTurn } from "@/convex/assistantLogic.ts";

/** One chat bubble. Claude's replies are markdown (lists, bold), rendered without raw HTML. */
export default function ChatMessage({ turn }: { turn: ChatTurn }) {
  const mine = turn.role === "user";
  return (
    <div className={cn("flex gap-3 items-start", mine && "flex-row-reverse")}>
      <div className={cn("w-8 h-8 rounded-full flex items-center justify-center shrink-0", mine ? "bg-muted" : "bg-primary/10")}>
        {mine ? <User className="w-4 h-4 text-muted-foreground" /> : <Bot className="w-4 h-4 text-primary" />}
      </div>
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed break-words",
          mine ? "bg-primary text-primary-foreground rounded-tr-sm whitespace-pre-wrap" : "bg-muted text-foreground rounded-tl-sm",
        )}
      >
        {mine ? (
          turn.content
        ) : (
          <div className="space-y-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5 [&_strong]:font-semibold [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_a]:underline">
            <ReactMarkdown>{turn.content}</ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  );
}
