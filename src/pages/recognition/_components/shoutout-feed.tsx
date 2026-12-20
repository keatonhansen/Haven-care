import { useMutation } from "convex/react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { Megaphone, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { VALUE_LABELS } from "@/convex/shoutoutsLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import NameAvatar from "@/components/name-avatar.tsx";
import { VALUE_STYLE, type Board } from "../_lib/board.ts";

type Props = { feed: Board["feed"]; me: Board["me"]; onGive: () => void; canGive: boolean };

export default function ShoutoutFeed({ feed, me, onGive, canGive }: Props) {
  const remove = useMutation(api.shoutouts.remove);
  const { confirm, ConfirmDialog } = useConfirm();

  const onRemove = async (id: Board["feed"][number]["_id"]) => {
    const ok = await confirm({ title: "Remove this shout-out?", description: "It will disappear from the board.", confirmLabel: "Remove", destructive: true });
    if (!ok) return;
    try {
      await remove({ id });
      toast.success("Shout-out removed");
    } catch (e) {
      toast.error(errorText(e, "Couldn't remove it"));
    }
  };

  if (feed.length === 0) {
    return (
      <Empty className="border rounded-2xl">
        <EmptyHeader>
          <EmptyMedia variant="icon"><Megaphone /></EmptyMedia>
          <EmptyTitle>No shout-outs this month</EmptyTitle>
          <EmptyDescription>Saw a teammate do something great? Let them know.</EmptyDescription>
        </EmptyHeader>
        {canGive && <EmptyContent><Button size="sm" onClick={onGive} className="cursor-pointer">Give a shout-out</Button></EmptyContent>}
      </Empty>
    );
  }

  return (
    <>
      <ul className="space-y-3">
        {feed.map((s) => (
          <li key={s._id} className={cn("rounded-2xl border bg-card p-4 flex gap-3", s.toUserId === me && "border-amber-300 dark:border-amber-800")}>
            <NameAvatar name={s.toName} />
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span className="font-semibold">{s.toUserId === me ? "You" : s.toName}</span>
                <span className="text-muted-foreground">from {s.fromName}</span>
                <Badge className={cn("text-[11px]", VALUE_STYLE[s.value])}>{VALUE_LABELS[s.value]}</Badge>
              </div>
              <p className="text-sm text-pretty break-words">{s.message}</p>
              <p className="text-xs text-muted-foreground">{formatDistanceToNow(new Date(s.createdAt), { addSuffix: true })}</p>
            </div>
            {s.canDelete && (
              <Button size="icon" variant="ghost" onClick={() => onRemove(s._id)} className="shrink-0 cursor-pointer" aria-label="Remove shout-out">
                <Trash2 className="size-4" />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {ConfirmDialog}
    </>
  );
}
