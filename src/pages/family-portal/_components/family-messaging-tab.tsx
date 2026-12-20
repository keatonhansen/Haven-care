import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.js";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { toast } from "sonner";
import { format, isToday, isYesterday } from "date-fns";
import { MessageSquare, Send, Radio } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils.ts";

function formatMsgTime(ts: number) {
  const d = new Date(ts);
  if (isToday(d)) return format(d, "h:mm a");
  if (isYesterday(d)) return `Yesterday ${format(d, "h:mm a")}`;
  return format(d, "MMM d, h:mm a");
}

export default function FamilyMessagingTab({ leadId }: { leadId: Id<"leads"> }) {
  const messages = useQuery(api.familyMessaging.familyGetMessages, { leadId });
  const sendMessage = useMutation(api.familyMessaging.familySendMessage);
  const markRead = useMutation(api.familyMessaging.familyMarkRead);

  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    markRead({ leadId }).catch(() => {});
  }, [leadId, markRead]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages?.length]);

  const handleSend = async () => {
    if (!body.trim()) return;
    setSending(true);
    try {
      await sendMessage({ leadId, body });
      setBody("");
    } catch {
      toast.error("Failed to send message");
    } finally {
      setSending(false);
    }
  };

  if (messages === undefined) {
    return (
      <div className="space-y-3 py-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-3/4" />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col" style={{ height: "420px" }}>
      {/* Header */}
      <div className="flex items-center gap-2 mb-3 pb-3 border-b shrink-0">
        <MessageSquare className="w-4 h-4 text-primary" />
        <div>
          <p className="text-sm font-medium">Messages with Staff</p>
          <p className="text-xs text-muted-foreground">Send updates or questions to the care team</p>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto space-y-3 pr-1">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground py-8">
            <MessageSquare className="w-8 h-8 mb-2 opacity-30" />
            <p className="text-sm">No messages yet.</p>
            <p className="text-xs mt-1">Send a message to start a conversation with the care team.</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isFamily = msg.senderType === "family";
            const isBroadcast = msg.body.startsWith("[Broadcast]");
            return (
              <motion.div
                key={msg._id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className={cn("flex gap-2", isFamily ? "flex-row-reverse" : "flex-row")}
              >
                <div
                  className={cn(
                    "w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 mt-1",
                    isFamily ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"
                  )}
                >
                  {msg.senderName[0]?.toUpperCase() ?? "?"}
                </div>
                <div className={cn("max-w-[70%] flex flex-col gap-0.5", isFamily ? "items-end" : "items-start")}>
                  <div className={cn("flex items-center gap-1.5 text-xs text-muted-foreground", isFamily && "flex-row-reverse")}>
                    <span className="font-medium">{isFamily ? "You" : msg.senderName}</span>
                    {isBroadcast && (
                      <Badge variant="secondary" className="text-[10px] h-4 px-1">
                        <Radio className="w-2.5 h-2.5 mr-0.5" />Broadcast
                      </Badge>
                    )}
                    <span>{formatMsgTime(msg._creationTime)}</span>
                  </div>
                  <div
                    className={cn(
                      "rounded-2xl px-3.5 py-2 text-sm leading-relaxed",
                      isFamily
                        ? "bg-primary text-primary-foreground rounded-tr-sm"
                        : "bg-muted text-foreground rounded-tl-sm"
                    )}
                  >
                    {isBroadcast ? msg.body.replace("[Broadcast] ", "") : msg.body}
                  </div>
                </div>
              </motion.div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Compose */}
      <div className="pt-3 border-t mt-3 shrink-0">
        <div className="flex gap-2 items-end">
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Send a message to the care team..."
            className="resize-none min-h-[56px] max-h-[100px] text-sm"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
          />
          <Button onClick={handleSend} disabled={!body.trim() || sending} size="icon">
            <Send className="w-4 h-4" />
          </Button>
        </div>
        <p className="text-xs text-muted-foreground mt-1">Press Enter to send.</p>
      </div>
    </div>
  );
}
