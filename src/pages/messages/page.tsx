import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Authenticated } from "convex/react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { toast } from "sonner";
import { MessageSquare, Plus, Send, User, Users, ChevronLeft } from "lucide-react";
import { format, parseISO, isToday, isYesterday } from "date-fns";
import { cn } from "@/lib/utils.ts";
import NameAvatar from "@/components/name-avatar.tsx";
import type { Id } from "@/convex/_generated/dataModel.d.ts";

const ROLE_LABELS: Record<string, string> = {
  admin: "Admin", sales: "Sales", nursing: "Nursing", billing: "Billing",
  maintenance: "Maintenance", front_desk: "Front Desk", cna: "CNA",
  med_tech: "Med Tech", dining: "Dining", housekeeper: "Housekeeper",
  driver: "Driver", activities: "Activities", clinical: "Clinical",
  marketing: "Marketing", scheduling: "Scheduling",
};

function formatTime(iso: string) {
  const d = parseISO(iso);
  if (isToday(d)) return format(d, "h:mm a");
  if (isYesterday(d)) return "Yesterday";
  return format(d, "MMM d");
}

type Thread = {
  _id: Id<"message_threads">;
  type: "direct" | "resident" | "group";
  subject?: string;
  leadName?: string | null;
  lastMessagePreview?: string;
  lastMessageAt?: string;
  unreadCount: number;
  participants: ({ _id: Id<"users">; name?: string; role?: string } | null)[];
};

function ThreadList({
  threads,
  selectedId,
  onSelect,
  onNew,
}: {
  threads: Thread[] | undefined;
  selectedId: Id<"message_threads"> | null;
  onSelect: (id: Id<"message_threads">) => void;
  onNew: () => void;
}) {
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <span className="font-semibold text-sm">Messages</span>
        <Button size="sm" onClick={onNew} className="gap-1 cursor-pointer h-7 px-2">
          <Plus className="w-3.5 h-3.5" /> New
        </Button>
      </div>
      <div className="flex-1 overflow-auto">
        {threads === undefined && (
          <div className="p-3 space-y-2">
            {[1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}
          </div>
        )}
        {threads?.length === 0 && (
          <div className="text-center py-12 px-4">
            <MessageSquare className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="text-sm text-muted-foreground">No conversations yet</p>
            <Button size="sm" onClick={onNew} className="mt-3 gap-1 cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> Start one
            </Button>
          </div>
        )}
        {threads?.map((thread) => {
          const otherParticipants = thread.participants.filter(Boolean);
          const label =
            thread.type === "resident"
              ? thread.subject ?? `Re: ${thread.leadName ?? "Resident"}`
              : thread.type === "group"
                ? thread.subject ?? "Group Chat"
                : otherParticipants.map((p) => p?.name ?? "Unknown").join(", ");
          const sub =
            thread.type === "resident"
              ? thread.leadName
              : thread.type === "group"
                ? `${otherParticipants.length} member${otherParticipants.length !== 1 ? "s" : ""}`
                : (otherParticipants[0] as { role?: string } | null)?.role ? ROLE_LABELS[(otherParticipants[0] as { role?: string }).role!] : null;

          return (
            <button
              key={thread._id}
              onClick={() => onSelect(thread._id)}
              className={cn(
                "w-full flex items-start gap-3 px-4 py-3 border-b hover:bg-muted/50 transition-colors text-left cursor-pointer",
                selectedId === thread._id && "bg-primary/5 border-l-2 border-l-primary",
              )}
            >
              {thread.type === "resident" || thread.type === "group" ? (
                <div className="w-9 h-9 rounded-full bg-muted flex items-center justify-center shrink-0 text-foreground">
                  <Users className="w-4 h-4" />
                </div>
              ) : (
                <NameAvatar name={otherParticipants[0]?.name} className="size-9 text-xs" />
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium truncate">{label}</span>
                  <span className="text-[10px] text-muted-foreground shrink-0 ml-1">
                    {thread.lastMessageAt ? formatTime(thread.lastMessageAt) : ""}
                  </span>
                </div>
                <div className="flex items-center justify-between mt-0.5">
                  <p className="text-xs text-muted-foreground truncate">
                    {sub && <span className="capitalize">{sub} · </span>}
                    {thread.lastMessagePreview ?? "No messages yet"}
                  </p>
                  {thread.unreadCount > 0 && (
                    <Badge className="ml-1 h-4 min-w-4 px-1 text-[10px] shrink-0 bg-primary text-primary-foreground">
                      {thread.unreadCount}
                    </Badge>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function MessagePane({
  threadId,
  onBack,
}: {
  threadId: Id<"message_threads">;
  onBack: () => void;
}) {
  const messages = useQuery(api.messaging.getMessages, { threadId });
  const threads = useQuery(api.messaging.listMyThreads, {});
  const sendMsg = useMutation(api.messaging.sendMessage);
  const markRead = useMutation(api.messaging.markThreadRead);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const thread = threads?.find((t) => t._id === threadId);

  // Mark read when opening
  useEffect(() => {
    markRead({ threadId }).catch(() => null);
  }, [threadId]);

  // Scroll to bottom on new messages
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages?.length]);

  async function handleSend() {
    if (!body.trim()) return;
    setSending(true);
    try {
      await sendMsg({ threadId, body: body.trim() });
      setBody("");
    } catch {
      toast.error("Failed to send message");
    } finally {
      setSending(false);
    }
  }

  const threadLabel = thread
    ? thread.type === "resident"
      ? thread.subject ?? `Re: ${thread.leadName ?? "Resident"}`
      : thread.type === "group"
        ? thread.subject ?? "Group Chat"
        : thread.participants.filter(Boolean).map((p) => p?.name ?? "Unknown").join(", ")
    : "Conversation";

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b">
        <Button variant="ghost" size="icon" onClick={onBack} className="md:hidden cursor-pointer">
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
          {thread?.type === "resident" || thread?.type === "group" ? <Users className="w-4 h-4 text-primary" /> : <User className="w-4 h-4 text-primary" />}
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold truncate">{threadLabel}</p>
          {thread?.leadName && thread.type === "resident" && (
            <p className="text-xs text-muted-foreground">Resident: {thread.leadName}</p>
          )}
          {thread?.type === "group" && (
            <p className="text-xs text-muted-foreground">{thread.participants.filter(Boolean).map((p) => p?.name ?? "Unknown").join(", ")}</p>
          )}
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-auto p-4 space-y-3">
        {messages === undefined && (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}
          </div>
        )}
        {messages?.length === 0 && (
          <div className="text-center py-12 text-sm text-muted-foreground">
            No messages yet. Say hello!
          </div>
        )}
        {messages?.map((msg) => (
          <div key={msg._id} className={cn("flex gap-2", msg.isOwn && "flex-row-reverse")}>
            <NameAvatar name={msg.senderName} className="size-7 text-[10px]" />
            <div className={cn("max-w-[70%] space-y-0.5", msg.isOwn && "items-end flex flex-col")}>
              <div className={cn(
                "px-3 py-2 rounded-2xl text-sm",
                msg.isOwn
                  ? "bg-primary text-primary-foreground rounded-tr-sm"
                  : "bg-muted rounded-tl-sm",
              )}>
                {msg.body}
              </div>
              <div className="flex items-center gap-1.5 px-1">
                {!msg.isOwn && <span className="text-[10px] text-muted-foreground font-medium">{msg.senderName}</span>}
                <span className="text-[10px] text-muted-foreground">
                  {format(new Date(msg._creationTime), "h:mm a")}
                </span>
              </div>
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="px-4 py-3 border-t flex gap-2">
        <Input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Type a message..."
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
          }}
          className="flex-1"
        />
        <Button onClick={handleSend} disabled={sending || !body.trim()} size="icon" className="cursor-pointer shrink-0">
          <Send className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}

function NewConversationDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: Id<"message_threads">) => void;
}) {
  const users = useQuery(api.messaging.listUsers, {});
  const leads = useQuery(api.leads.list, {});
  const getOrCreateDm = useMutation(api.messaging.getOrCreateDm);
  const createResidentThread = useMutation(api.messaging.createResidentThread);
  const createGroupThread = useMutation(api.messaging.createGroupThread);

  const [type, setType] = useState<"direct" | "resident" | "group">("direct");
  const [selectedUser, setSelectedUser] = useState("");
  const [subject, setSubject] = useState("");
  const [selectedLead, setSelectedLead] = useState("");
  const [selectedParticipants, setSelectedParticipants] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  async function handleCreate() {
    setSaving(true);
    try {
      if (type === "direct") {
        if (!selectedUser) { toast.error("Select a staff member"); setSaving(false); return; }
        const id = await getOrCreateDm({ otherUserId: selectedUser as Id<"users"> });
        onCreated(id);
      } else if (type === "group") {
        if (!subject.trim() || selectedParticipants.length === 0) {
          toast.error("Enter a channel name and add at least one member");
          setSaving(false);
          return;
        }
        const id = await createGroupThread({
          subject: subject.trim(),
          participantIds: selectedParticipants as Id<"users">[],
        });
        onCreated(id);
      } else {
        if (!selectedLead || !subject.trim()) { toast.error("Select a resident and enter a subject"); setSaving(false); return; }
        const id = await createResidentThread({
          leadId: selectedLead as Id<"leads">,
          subject: subject.trim(),
          participantIds: selectedParticipants as Id<"users">[],
        });
        onCreated(id);
      }
      onClose();
    } catch {
      toast.error("Failed to create conversation");
    } finally {
      setSaving(false);
    }
  }

  function toggleParticipant(uid: string) {
    setSelectedParticipants((prev) =>
      prev.includes(uid) ? prev.filter((p) => p !== uid) : [...prev, uid],
    );
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New Conversation</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="flex gap-2">
            <button
              onClick={() => setType("direct")}
              className={cn("flex-1 py-2 rounded-lg border text-sm font-medium transition-colors cursor-pointer", type === "direct" ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted")}
            >
              Direct
            </button>
            <button
              onClick={() => setType("group")}
              className={cn("flex-1 py-2 rounded-lg border text-sm font-medium transition-colors cursor-pointer", type === "group" ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted")}
            >
              Group Channel
            </button>
            <button
              onClick={() => setType("resident")}
              className={cn("flex-1 py-2 rounded-lg border text-sm font-medium transition-colors cursor-pointer", type === "resident" ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted")}
            >
              Resident
            </button>
          </div>

          {type === "direct" && (
            <div className="space-y-1.5">
              <Label>Staff Member</Label>
              <Select value={selectedUser} onValueChange={setSelectedUser}>
                <SelectTrigger><SelectValue placeholder="Select staff..." /></SelectTrigger>
                <SelectContent>
                  {(users ?? []).map((u) => (
                    <SelectItem key={u._id} value={u._id}>
                      {u.name ?? u.email ?? "Unknown"} {u.role ? `· ${ROLE_LABELS[u.role] ?? u.role}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {type === "group" && (
            <>
              <div className="space-y-1.5">
                <Label>Channel Name</Label>
                <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Nursing Team, Morning Shift Coordination" />
              </div>
              <div className="space-y-1.5">
                <Label>Members</Label>
                <div className="max-h-36 overflow-auto border rounded-md p-2 space-y-1">
                  {(users ?? []).map((u) => (
                    <label key={u._id} className="flex items-center gap-2 text-sm cursor-pointer hover:bg-muted px-1 py-0.5 rounded">
                      <input
                        type="checkbox"
                        checked={selectedParticipants.includes(u._id)}
                        onChange={() => toggleParticipant(u._id)}
                        className="cursor-pointer"
                      />
                      {u.name ?? u.email ?? "Unknown"} {u.role ? `· ${ROLE_LABELS[u.role] ?? u.role}` : ""}
                    </label>
                  ))}
                </div>
              </div>
            </>
          )}

          {type === "resident" && (
            <>
              <div className="space-y-1.5">
                <Label>Resident</Label>
                <Select value={selectedLead} onValueChange={setSelectedLead}>
                  <SelectTrigger><SelectValue placeholder="Select resident..." /></SelectTrigger>
                  <SelectContent>
                    {(leads ?? []).map((l) => (
                      <SelectItem key={l._id} value={l._id}>{l.firstName} {l.lastName}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Subject</Label>
                <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Medication concern, Care plan update" />
              </div>
              <div className="space-y-1.5">
                <Label>Add Participants (optional)</Label>
                <div className="max-h-36 overflow-auto border rounded-md p-2 space-y-1">
                  {(users ?? []).map((u) => (
                    <label key={u._id} className="flex items-center gap-2 text-sm cursor-pointer hover:bg-muted px-1 py-0.5 rounded">
                      <input
                        type="checkbox"
                        checked={selectedParticipants.includes(u._id)}
                        onChange={() => toggleParticipant(u._id)}
                        className="cursor-pointer"
                      />
                      {u.name ?? u.email ?? "Unknown"} {u.role ? `· ${ROLE_LABELS[u.role] ?? u.role}` : ""}
                    </label>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={handleCreate} disabled={saving} className="cursor-pointer">
            {saving ? "Starting..." : "Start Conversation"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MessagingPage() {
  const threads = useQuery(api.messaging.listMyThreads, {});
  const [selectedThread, setSelectedThread] = useState<Id<"message_threads"> | null>(null);
  const [newDialogOpen, setNewDialogOpen] = useState(false);
  const [mobileShowPane, setMobileShowPane] = useState(false);

  function selectThread(id: Id<"message_threads">) {
    setSelectedThread(id);
    setMobileShowPane(true);
  }

  return (
    <div className="flex h-full overflow-hidden">
      {/* Thread list — hidden on mobile when pane is open */}
      <div className={cn(
        "w-full md:w-80 border-r flex-col overflow-hidden shrink-0",
        mobileShowPane ? "hidden md:flex" : "flex",
      )}>
        <ThreadList
          threads={threads}
          selectedId={selectedThread}
          onSelect={selectThread}
          onNew={() => setNewDialogOpen(true)}
        />
      </div>

      {/* Message pane */}
      <div className={cn(
        "flex-1 flex-col overflow-hidden",
        mobileShowPane ? "flex" : "hidden md:flex",
      )}>
        {selectedThread ? (
          <MessagePane
            threadId={selectedThread}
            onBack={() => { setMobileShowPane(false); }}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center text-center p-8">
            <div>
              <MessageSquare className="w-12 h-12 mx-auto mb-3 text-muted-foreground opacity-30" />
              <p className="text-muted-foreground text-sm">Select a conversation or start a new one</p>
              <Button onClick={() => setNewDialogOpen(true)} className="mt-4 gap-2 cursor-pointer">
                <Plus className="w-4 h-4" /> New Conversation
              </Button>
            </div>
          </div>
        )}
      </div>

      <NewConversationDialog
        open={newDialogOpen}
        onClose={() => setNewDialogOpen(false)}
        onCreated={(id) => { selectThread(id); setNewDialogOpen(false); }}
      />
    </div>
  );
}

export default function MessagingPageWrapper() {
  return (
    <Authenticated>
      <MessagingPage />
    </Authenticated>
  );
}
