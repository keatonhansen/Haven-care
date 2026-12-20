import { useEffect, useRef, useState } from "react";
import { useAction } from "convex/react";
import { Bot, Loader2, RotateCcw, Send, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { MAX_MESSAGE_CHARS, SUGGESTIONS, type ChatTurn } from "@/convex/assistantLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import ChatMessage from "./chat-message.tsx";

/** The conversation lives only in this browser tab; nothing is saved when the page closes. */
export default function AssistantChat({ locationId }: { locationId: Id<"locations"> | undefined }) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const ask = useAction(api.assistant.ask);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Keep the newest message in view (scrolling the page is a browser side effect)
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns, busy]);

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    const next: ChatTurn[] = [...turns, { role: "user", content: question }];
    setTurns(next);
    setInput("");
    setBusy(true);
    try {
      const { reply } = await ask({ locationId, messages: next });
      setTurns((t) => [...t, { role: "assistant", content: reply }]);
    } catch (err) {
      toast.error(errorText(err, "Couldn't reach the assistant. Please try again."));
      // Put the question back so it isn't lost
      setTurns(turns);
      setInput(question);
    } finally {
      setBusy(false);
    }
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send(input);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 rounded-2xl border bg-card overflow-hidden">
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 min-h-0">
        {turns.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-5 py-8">
            <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center">
              <Bot className="w-7 h-7 text-primary" />
            </div>
            <div className="space-y-1 max-w-md">
              <h2 className="text-lg font-semibold">What can I help with?</h2>
              <p className="text-sm text-muted-foreground text-balance">
                Ask about residents, upcoming appointments, recent incidents, or how to do something in the app.
              </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-2 w-full max-w-xl">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => void send(s)}
                  className="text-left text-sm rounded-xl border bg-background hover:bg-muted px-3 py-2.5 transition-colors cursor-pointer"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((t, i) => <ChatMessage key={i} turn={t} />)
        )}
        {busy && (
          <div className="flex gap-3 items-center text-sm text-muted-foreground">
            <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center"><Loader2 className="w-4 h-4 text-primary animate-spin" /></div>
            Looking that up…
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t p-3 space-y-2">
        <div className="flex items-end gap-2">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value.slice(0, MAX_MESSAGE_CHARS))}
            onKeyDown={onKey}
            placeholder="Ask a question…"
            rows={1}
            disabled={busy}
            className="min-h-10 max-h-36 resize-none"
          />
          <Button size="icon" onClick={() => void send(input)} disabled={busy || !input.trim()} className="shrink-0 cursor-pointer" aria-label="Send">
            <Send className="w-4 h-4" />
          </Button>
          {turns.length > 0 && (
            <Button size="icon" variant="ghost" onClick={() => setTurns([])} disabled={busy} className="shrink-0 cursor-pointer" aria-label="New conversation" title="New conversation">
              <RotateCcw className="w-4 h-4" />
            </Button>
          )}
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          Answers use only what you're allowed to see. Always double-check before acting on clinical information.
        </p>
      </div>
    </div>
  );
}
