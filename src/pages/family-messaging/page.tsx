import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "convex/react";
import { Authenticated, AuthLoading } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.js";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { toast } from "sonner";
import { format, isToday, isYesterday } from "date-fns";
import { MessageSquare, Send, Radio, Trash2, Users, ChevronRight, ChevronLeft } from "lucide-react";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty.tsx";
import { motion } from "motion/react";
import { cn } from "@/lib/utils.ts";

function formatMsgTime(ts: number) {
  const d = new Date(ts);
  if (isToday(d)) return format(d, "h:mm a");
  if (isYesterday(d)) return `Yesterday ${format(d, "h:mm a")}`;
  return format(d, "MMM d, h:mm a");
}

function ThreadList({
  selectedId,
  onSelect,
}: {
  selectedId: Id<"leads"> | null;
  onSelect: (id: Id<"leads">) => void;
}) {
  const threads = useQuery(api.familyMessaging.staffThreadList, {});

  if (threads === undefined) {
    return (
      <div className="space-y-2 p-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    );
  }

  if (threads.length === 0) {
    return (
      <div className="p-6 text-center text-muted-foreground text-sm">
        <MessageSquare className="w-8 h-8 mx-auto mb-2 opacity-30" />
        <p>No message threads yet.</p>
        <p className="text-xs mt-1">Threads appear when a family member or staff sends the first message.</p>
      </div>
    );
  }

  return (
    <div className="divide-y">
      {threads.map((t) => (
        <button
          key={t.leadId}
          onClick={() => onSelect(t.leadId)}
          className={cn(
            "w-full text-left px-4 py-3 hover:bg-muted/50 transition-colors cursor-pointer",
            selectedId === t.leadId && "bg-muted"
          )}
        >
          <div className="flex items-center justify-between gap-2 mb-0.5">
            <span className="font-medium text-sm truncate">{t.residentName}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {t.unreadCount > 0 && (
                <Badge className="text-xs h-5 min-w-5 flex items-center justify-center px-1.5">
                  {t.unreadCount}
                </Badge>
              )}
              <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />
            </div>
          </div>
          {t.lastMessage && (
            <p className="text-xs text-muted-foreground truncate">{t.lastMessage}</p>
          )}
          {t.lastMessageAt && (
            <p className="text-xs text-muted-foreground mt-0.5">{formatMsgTime(t.lastMessageAt)}</p>
          )}
        </button>
      ))}
    </div>
  );
}

function MessageBubble({
  msg,
  onDelete,
}: {
  msg: {
    _id: Id<"family_messages">;
    _creationTime: number;
    senderType: "staff" | "family";
    senderName: string;
    body: string;
  };
  onDelete: (id: Id<"family_messages">) => void;
}) {
  const isStaff = msg.senderType === "staff";
  const isBroadcast = msg.body.startsWith("[Broadcast]");

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn("flex gap-2 group", isStaff ? "flex-row-reverse" : "flex-row")}
    >
      <div
        className={cn(
          "w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 mt-1",
          isStaff ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"
        )}
      >
        {msg.senderName[0]?.toUpperCase() ?? "?"}
      </div>
      <div className={cn("max-w-[70%]", isStaff ? "items-end" : "items-start", "flex flex-col gap-0.5")}>
        <div className={cn("flex items-center gap-1.5 text-xs text-muted-foreground", isStaff && "flex-row-reverse")}>
          <span className="font-medium">{msg.senderName}</span>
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
            isStaff
              ? "bg-primary text-primary-foreground rounded-tr-sm"
              : "bg-muted text-foreground rounded-tl-sm",
            isBroadcast && "ring-1 ring-primary/30"
          )}
        >
          {isBroadcast ? msg.body.replace("[Broadcast] ", "") : msg.body}
        </div>
      </div>
      {isStaff && (
        <button
          onClick={() => onDelete(msg._id)}
          className="opacity-0 group-hover:opacity-100 transition-opacity self-center text-muted-foreground hover:text-destructive cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </motion.div>
  );
}

function MessageThread({ leadId, onBack }: { leadId: Id<"leads">; onBack: () => void }) {
  const messages = useQuery(api.familyMessaging.staffGetMessages, { leadId });
  const sendMessage = useMutation(api.familyMessaging.staffSendMessage);
  const broadcastMsg = useMutation(api.familyMessaging.staffBroadcast);
  const markRead = useMutation(api.familyMessaging.staffMarkRead);
  const deleteMsg = useMutation(api.familyMessaging.staffDeleteMessage);

  const [body, setBody] = useState("");
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastBody, setBroadcastBody] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Mark read when opening a thread
  useEffect(() => {
    markRead({ leadId }).catch(() => {});
  }, [leadId, markRead]);

  // Scroll to bottom on new messages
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

  const handleBroadcast = async () => {
    if (!broadcastBody.trim()) return;
    setSending(true);
    try {
      await broadcastMsg({ leadId, body: broadcastBody });
      setBroadcastBody("");
      setBroadcastOpen(false);
      toast.success("Broadcast sent to family");
    } catch {
      toast.error("Failed to send broadcast");
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (id: Id<"family_messages">) => {
    try {
      await deleteMsg({ messageId: id });
    } catch {
      toast.error("Failed to delete message");
    }
  };

  return (
    <div className="flex flex-col h-full">
      {/* Thread toolbar */}
      <div className="px-4 py-2.5 border-b flex items-center justify-between shrink-0 gap-2">
        <div className="flex items-center gap-2 text-sm text-muted-foreground min-w-0">
          <Button variant="ghost" size="icon" onClick={onBack} className="md:hidden cursor-pointer -ml-2 shrink-0">
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <Users className="w-4 h-4 shrink-0" />
          <span className="truncate">Family &amp; Staff Thread</span>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setBroadcastOpen(true)}
          className="gap-1.5 shrink-0"
        >
          <Radio className="w-3.5 h-3.5" />
          Broadcast
        </Button>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {messages === undefined ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-3/4" />
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <div className="text-center text-muted-foreground">
              <MessageSquare className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="text-sm">No messages yet. Start the conversation!</p>
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <MessageBubble key={msg._id} msg={msg} onDelete={handleDelete} />
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* Compose */}
      <div className="px-4 py-3 border-t shrink-0">
        <div className="flex gap-2 items-end">
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Type a message to the family..."
            className="resize-none min-h-[60px] max-h-[120px]"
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
        <p className="text-xs text-muted-foreground mt-1.5">Press Enter to send, Shift+Enter for new line.</p>
      </div>

      {/* Broadcast dialog */}
      <Dialog open={broadcastOpen} onOpenChange={setBroadcastOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-primary" />
              Broadcast to Family
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Send an important update to all family members connected to this resident.
          </p>
          <Textarea
            value={broadcastBody}
            onChange={(e) => setBroadcastBody(e.target.value)}
            placeholder="e.g. We wanted to let you know that your loved one had a great day today..."
            className="min-h-[100px]"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setBroadcastOpen(false)}>Cancel</Button>
            <Button onClick={handleBroadcast} disabled={!broadcastBody.trim() || sending} className="gap-1.5">
              <Radio className="w-3.5 h-3.5" />
              Send Broadcast
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FamilyMessagingInner() {
  const [selectedId, setSelectedId] = useState<Id<"leads"> | null>(null);

  return (
    <div className="flex h-[calc(100vh-64px)] overflow-hidden">
      {/* Thread list sidebar */}
      <aside className={cn(
        "w-full md:w-80 border-r flex-col shrink-0",
        selectedId ? "hidden md:flex" : "flex",
      )}>
        <div className="px-4 py-3 border-b">
          <h2 className="font-semibold flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-primary" />
            Family Messages
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">Conversations with resident families</p>
        </div>
        <div className="flex-1 overflow-y-auto">
          <ThreadList selectedId={selectedId} onSelect={setSelectedId} />
        </div>
      </aside>

      {/* Message pane */}
      <main className={cn(
        "flex-1 flex-col overflow-hidden",
        selectedId ? "flex" : "hidden md:flex",
      )}>
        {selectedId ? (
          <MessageThread key={selectedId} leadId={selectedId} onBack={() => setSelectedId(null)} />
        ) : (
          <div className="flex-1 flex items-center justify-center">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessageSquare />
                </EmptyMedia>
                <EmptyTitle>Select a conversation</EmptyTitle>
                <EmptyDescription>
                  Choose a resident thread on the left to view and send messages to their family.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </div>
        )}
      </main>
    </div>
  );
}

export default function FamilyMessagingPage() {
  return (
    <>
      <AuthLoading>
        <div className="p-8 space-y-4">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
        </div>
      </AuthLoading>
      <Authenticated>
        <FamilyMessagingInner />
      </Authenticated>
    </>
  );
}
