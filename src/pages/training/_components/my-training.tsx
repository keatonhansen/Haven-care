import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { GraduationCap, PenLine } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { KIND_LABELS } from "@/convex/trainingLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { useAuth } from "@/hooks/use-auth.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import RequirementList from "./requirement-list.tsx";
import StatusBadge from "./status-badge.tsx";
import { dateLabel } from "../_lib/status.ts";

/** Every staff member's own view: what's due and lines waiting for their signature. */
export default function MyTraining() {
  const data = useQuery(api.training.mine, { today: todayLocal() });
  const sign = useMutation(api.training.signAsEmployee);
  const { user } = useAuth();
  const [signature, setSignature] = useState("");
  const [busy, setBusy] = useState(false);

  if (data === undefined) return <div className="space-y-3"><Skeleton className="h-24 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (data === null) {
    return (
      <Empty className="border rounded-xl">
        <EmptyHeader>
          <EmptyMedia variant="icon"><GraduationCap /></EmptyMedia>
          <EmptyTitle>No staff profile found</EmptyTitle>
          <EmptyDescription>Sign out and back in, or ask an administrator to add you to the Staff Directory.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const submit = async () => {
    setBusy(true);
    try {
      const { signed } = await sign({ attendeeIds: data.toSign.flatMap((e) => (e.attendeeId ? [e.attendeeId] : [])), signature });
      toast.success(`Signed ${signed} training record${signed === 1 ? "" : "s"}`);
      setSignature("");
    } catch (err) {
      toast.error(errorText(err, "Couldn't sign"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-[1fr_minmax(0,380px)] gap-5 items-start">
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold">My requirements</h2>
          <StatusBadge status={data.evaluation.status} />
        </div>
        <RequirementList evaluation={data.evaluation} />
      </div>
      <div className="rounded-xl border bg-card p-4 space-y-3 lg:sticky lg:top-4">
        <div className="flex items-center gap-2">
          <PenLine className="w-4 h-4 text-primary" />
          <h2 className="font-semibold">Waiting for your signature</h2>
        </div>
        {data.toSign.length === 0 ? (
          <p className="text-sm text-muted-foreground">You're all signed up to date.</p>
        ) : (
          <>
            <div className="divide-y rounded-lg border">
              {data.toSign.map((e) => (
                <div key={e.id} className="px-3 py-2 text-sm">
                  <p className="font-medium truncate">{e.title}</p>
                  <p className="text-xs text-muted-foreground">{dateLabel(e.date)} · {KIND_LABELS[e.kind]}{e.hours ? ` · ${e.hours} hr` : ""}</p>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">By typing your full name you confirm you attended and understood the training above.</p>
            <Input value={signature} onChange={(e) => setSignature(e.target.value)} placeholder={user?.profile.name ?? "Your full name"} aria-label="Your full name" />
            <Button className="w-full cursor-pointer" disabled={busy || signature.trim().length < 3} onClick={submit}>
              {busy && <Spinner />}Sign {data.toSign.length} record{data.toSign.length === 1 ? "" : "s"}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
