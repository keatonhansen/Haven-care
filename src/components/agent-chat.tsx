import { useState, type ComponentProps, type ComponentType, type FormEvent, type KeyboardEvent } from "react";
import { useChat, type UIMessage } from "@tanstack/ai-react";
import { createChatUI, TextPart } from "@tanstack/ai-react/ui";
import {
  agentErrorCode,
  herculesConnection,
  PAGE_ACTION_OUTPUT,
  useThreadSync,
  type HerculesMessageMetadata,
} from "@usehercules/agents/tanstack";
import { useConvex, useConvexAuth } from "convex/react";
import { SendHorizontal, Square } from "lucide-react";
import { CUSTOMER_SERVICE_CHAT, type AgentChatConfig } from "@/lib/agent-chats.ts";
import { Bubble, BubbleContent, Message, MessageContent } from "@/components/ui/bubble.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  MessageScroller,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";

type Part = UIMessage["parts"][number];

const chatOptions = { persistence: true } as const;

// ChatMessage renders every part itself, so a tool the page does not know still shows.
const { Chat } = createChatUI(chatOptions, {
  components: { layout: ChatLayout, message: ChatMessage },
  partsComponents: {},
});

/** Chat with a Hercules agent. One threadId = one remembered conversation. */
export default function AgentChat({ threadId, config = CUSTOMER_SERVICE_CHAT }: { threadId: string; config?: AgentChatConfig }) {
  // The chat reads the thread once when it mounts, so wait until Convex knows the user.
  const { isLoading, isAuthenticated } = useConvexAuth();
  if (isLoading) return <Skeleton className="h-full min-h-80 w-full rounded-2xl" />;
  if (!isAuthenticated) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <p className="text-sm text-muted-foreground">Sign in to chat with {config.topic}.</p>
        <SignInButton />
      </div>
    );
  }
  return <SignedInChat threadId={threadId} config={config} />;
}

function SignedInChat({ threadId, config }: { threadId: string; config: AgentChatConfig }) {
  const convex = useConvex();
  const Icon = config.icon;
  // Once per chat: useChat keeps the first connection it gets.
  const [connection] = useState(() => herculesConnection(convex, config.api));
  const [text, setText] = useState("");
  // The message on its way, to give back if it is not sent.
  const [sent, setSent] = useState("");
  const chat = useChat({
    ...chatOptions,
    connection,
    threadId,
    // A refused message, or one whose run fails, goes back into the box.
    onError: () => setText((typed) => typed || sent),
  });
  // Shows replies other tabs got, and keeps the reply a stop cut off.
  const thread = useThreadSync(chat, config.api.thread, { threadId });
  const activeRun = thread?.activeRun ?? null;
  const latestRun = thread?.latestRun ?? null;
  // A run goes on until the thread says it ended (later than chat.isLoading after Stop).
  const running = chat.isLoading || activeRun !== null;
  const stopping = activeRun?.stopping === true;
  const last = chat.messages.at(-1);
  const replying = last?.role === "assistant" && last.parts.some(isVisibleText);
  // chat.error is lost on reload; the thread keeps how its latest run ended.
  const error = chat.error
    ? errorMessage(agentErrorCode(chat.error), config.topic)
    : latestRun?.status === "failed"
      ? errorMessage(latestRun.error?.code ?? null, config.topic)
      : null;
  const notes: string[] = [];
  const whole =
    last?.role !== "assistant" ||
    thread?.messages.some((stored) => stored.id === last.id && stored.status === "completed");
  if (latestRun?.status === "cancelled" && whole) notes.push("Stopped.");
  const missedAction = thread?.pageActions.some(
    (action) => action.status === "expired" && action.runId === latestRun?.id,
  );
  if (missedAction) notes.push("The assistant tried to do something on this page, but it arrived too late.");
  const empty = chat.messages.length === 0 && !running;

  function send() {
    // The backend refuses a message while a run goes on, so none is sent.
    if (running || !text.trim()) return;
    setSent(text);
    setText("");
    const context = {
      page: window.location.pathname,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    void chat.sendMessage(text, { body: { context } }).finally(() => setSent(""));
  }

  function stop() {
    // A run with no stream in this tab (started elsewhere) is cancelled in the backend.
    if (chat.isLoading) chat.stop();
    else void convex.mutation(config.api.cancel, { threadId });
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 rounded-2xl border bg-card p-3">
      <MessageScrollerProvider autoScroll>
        <MessageScroller>
          <MessageScrollerViewport aria-live="polite">
            <MessageScrollerContent>
              {empty && (
                <div className="flex flex-col items-center gap-2 py-12 text-center">
                  <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Icon className="size-6" />
                  </div>
                  <p className="font-medium">{config.emptyTitle}</p>
                  <p className="max-w-sm text-sm text-muted-foreground">
                    Ask a question and the {config.agentName} will reply. It remembers everything said in this chat.
                  </p>
                </div>
              )}
              <Chat chat={chat} />
              {running && (stopping || !replying) && (
                <MessageScrollerItem>
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Spinner className="size-3.5" />
                    {stopping ? "Stopping..." : (activeRun?.progress ?? "Thinking...")}
                  </p>
                </MessageScrollerItem>
              )}
              {notes.map((note) => (
                <MessageScrollerItem key={note}>
                  <p className="text-xs text-muted-foreground">{note}</p>
                </MessageScrollerItem>
              ))}
            </MessageScrollerContent>
          </MessageScrollerViewport>
        </MessageScroller>
      </MessageScrollerProvider>
      <ChatInput
        text={text}
        error={error}
        placeholder={config.placeholder}
        running={running}
        stopping={stopping}
        onText={setText}
        onSend={send}
        onStop={stop}
      />
    </div>
  );
}

function ChatLayout({ Messages }: { Messages: ComponentType }) {
  return <Messages />;
}

function ChatMessage({ message }: { message: UIMessage }) {
  const parts = message.parts.filter((part) => isVisibleText(part) || part.type === "tool-call");
  const cutShort = isCutShort(message);
  if (parts.length === 0 && !cutShort) return null;
  const align = message.role === "user" ? "end" : "start";
  return (
    <MessageScrollerItem>
      <Message align={align}>
        <MessageContent className={align === "end" ? "items-end" : "items-start"}>
          {parts.map((part, index) =>
            part.type === "text" ? (
              <Bubble key={index} align={align} variant={align === "end" ? "default" : "muted"}>
                <BubbleContent>
                  <TextPart content={part.content} components={{ a: NewTabLink }} />
                </BubbleContent>
              </Bubble>
            ) : part.type === "tool-call" ? (
              <p key={index} className="text-xs text-muted-foreground">
                {toolLine(part)}
              </p>
            ) : null,
          )}
          {cutShort && <p className="text-xs text-muted-foreground">Stopped before it finished.</p>}
        </MessageContent>
      </Message>
    </MessageScrollerItem>
  );
}

function ChatInput(props: {
  text: string;
  error: string | null;
  placeholder: string;
  running: boolean;
  stopping: boolean;
  onText: (text: string) => void;
  onSend: () => void;
  onStop: () => void;
}) {
  function submit(event: FormEvent) {
    event.preventDefault();
    props.onSend();
  }
  // Enter sends, Shift+Enter adds a new line
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      props.onSend();
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      {props.error && (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {props.error}
        </p>
      )}
      <Textarea
        value={props.text}
        onChange={(event) => props.onText(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={props.placeholder}
        aria-label="Message"
        className="min-h-20 resize-none"
      />
      <div className="flex justify-end gap-2">
        {/* Stop and Send stay two buttons so a run ending mid-click never sends by accident */}
        {props.running && (
          <Button type="button" variant="secondary" disabled={props.stopping} onClick={props.onStop} className="cursor-pointer">
            <Square className="size-3.5" /> Stop
          </Button>
        )}
        <Button type="submit" disabled={props.running || !props.text.trim()} className="cursor-pointer">
          <SendHorizontal className="size-4" /> Send
        </Button>
      </div>
    </form>
  );
}

function NewTabLink(props: ComponentProps<"a">) {
  return <a {...props} target="_blank" rel="noopener noreferrer" />;
}

function isVisibleText(part: Part) {
  return part.type === "text" && part.content.trim() !== "";
}

/** A reply the thread holds less of than was written. */
function isCutShort(message: UIMessage) {
  const hercules: Partial<HerculesMessageMetadata> = message.metadata?.hercules ?? {};
  return hercules.messageStatus === "incomplete";
}

/** One line per tool call: its name while it runs, then the summary Hercules wrote. */
function toolLine(part: Extract<Part, { type: "tool-call" }>) {
  const name = part.name.replaceAll("_", " ");
  if (part.output === undefined) return part.name === "tool" ? "Working..." : `Running ${name}...`;
  if (part.output === PAGE_ACTION_OUTPUT) return `Sent ${name} to the page`;
  return part.output.summary ?? (part.output.status === "failed" ? `Couldn't run ${name}` : `Ran ${name}`);
}

function errorMessage(code: string | null, topic: string) {
  switch (code) {
    case "sign_in_required":
      return "Please sign in to chat.";
    case "thread_busy":
      return "The agent is still replying. Please wait for it to finish.";
    case "message_too_long":
      return "That message is too long. Please send a shorter one.";
    case "not_found":
    case "thread_deleted":
      return "This chat is no longer available. Start a new chat.";
    case "end_user_rate_limited":
    case "agent_daily_limit_reached":
    case "rate_limited":
      return "You have sent a lot of messages. Please try again a little later.";
    case "out_of_credits":
    case "agent_not_found":
    case "agent_unavailable":
    case "hercules_auth_required":
    case "client_upgrade_required":
    case "invalid_request":
      return `The ${topic} chat is not available right now. Please try again later.`;
    default:
      // run_failed, send_failed, http_<status> and any code added later
      return "Sorry, something went wrong. Please send your message again.";
  }
}
