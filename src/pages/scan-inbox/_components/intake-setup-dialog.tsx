import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { Check, Copy, Loader2, Printer, RotateCcw } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { useIntakeStatus, type IntakeStatus } from "../_hooks/use-intake-status.ts";

function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy. Select the text and copy it instead.");
    }
  };
  return (
    <div className="flex gap-2">
      <Input readOnly value={value} aria-label={label} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
      <Button size="icon" variant="secondary" onClick={() => void copy()} className="shrink-0 cursor-pointer" title={`Copy ${label}`}>
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{n}</span>
      <div className="min-w-0 flex-1 space-y-2 pb-1">
        <p className="text-sm font-medium">{title}</p>
        <div className="space-y-2 text-sm text-muted-foreground">{children}</div>
      </div>
    </li>
  );
}

type Status = IntakeStatus;

function SetupSteps({ status, locationId }: { status: Status; locationId: Id<"locations"> }) {
  const saveAddress = useMutation(api.scanIntake.saveInboundAddress);
  const resetMailbox = useMutation(api.scanIntake.resetMailbox);
  const [address, setAddress] = useState(status.inboundAddress ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await saveAddress({ address });
      toast.success("Inbound address saved");
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the address"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ol className="space-y-5">
      <Step n={1} title="Make a free Postmark account">
        <p>
          Go to <a href="https://postmarkapp.com" target="_blank" rel="noopener noreferrer" className="cursor-pointer font-medium text-primary underline-offset-2 hover:underline">postmarkapp.com</a> and sign up. Open your server, then choose <span className="font-medium text-foreground">Default Inbound Stream → Settings</span>.
        </p>
      </Step>
      {status.webhookUrl && (
        <Step n={2} title="Paste this link into the Webhook box and save">
          <CopyField value={status.webhookUrl} label="webhook link" />
          <p className="text-xs">Treat this link like a password. Don't share it.</p>
        </Step>
      )}
      <Step n={3} title="Copy Postmark's inbound address and paste it here">
        <p>It's shown on the same page and ends in <span className="font-mono text-xs">@inbound.postmarkapp.com</span>.</p>
        <div className="flex gap-2">
          <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="abc123@inbound.postmarkapp.com" className="font-mono text-xs" />
          <Button onClick={() => void save()} disabled={saving || !address.trim() || address.trim() === status.inboundAddress} className="shrink-0 cursor-pointer">
            {saving && <Loader2 className="animate-spin" />}Save
          </Button>
        </div>
      </Step>
      <Step n={4} title="Set your printer and fax machine to send to this community's address">
        {status.address ? (
          <>
            <CopyField value={status.address} label="community address" />
            <p><span className="font-medium text-foreground">Printer:</span> add this address as a "Scan to email" contact or shortcut, usually under Address Book on the printer's screen or its web settings page.</p>
            <p><span className="font-medium text-foreground">Fax:</span> turn on "Fax forward" or "Fax to email" and send received faxes to this address. Choose PDF if it asks for a file type.</p>
            <Button
              size="sm"
              variant="ghost"
              className="cursor-pointer px-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
              onClick={() => void resetMailbox({ locationId }).then(() => toast.success("New address made. Update the printer and fax."), (err: unknown) => toast.error(errorText(err, "Couldn't change it")))}
            >
              <RotateCcw />Getting junk mail? Make a new address
            </Button>
          </>
        ) : <p>Save Postmark's inbound address first.</p>}
      </Step>
      <Step n={5} title="Send a test">
        <p>Scan one page to the address. It shows up in the Scan Inbox within a minute.</p>
        {status.lastReceivedAt && (
          <p className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400"><Check className="size-4" />Last email received {formatDistanceToNow(new Date(status.lastReceivedAt), { addSuffix: true })}</p>
        )}
      </Step>
    </ol>
  );
}

/** Walks an administrator through connecting the printer's scan-to-email and the fax forward. */
export default function IntakeSetupDialog({ open, onClose, locationId }: { open: boolean; onClose: () => void; locationId: Id<"locations"> }) {
  const status = useIntakeStatus(open ? locationId : null);
  const start = useMutation(api.scanIntake.start);
  const [starting, setStarting] = useState(false);

  const begin = async () => {
    setStarting(true);
    try { await start({ locationId }); } catch (err) { toast.error(errorText(err, "Couldn't start setup")); } finally { setStarting(false); }
  };

  const ready = status && status.started && status.hasMailbox;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Printer className="size-5 text-primary" />Connect printer and fax</DialogTitle>
          <DialogDescription>Anything scanned or faxed to your community's address lands in the Scan Inbox and is read automatically.</DialogDescription>
        </DialogHeader>
        {status === undefined ? (
          <Skeleton className="h-60 w-full" />
        ) : !status?.canSetUp ? (
          <div className="space-y-3 text-sm">
            {status?.address ? (
              <>
                <p className="text-muted-foreground">Scan or forward faxes to this address:</p>
                <CopyField value={status.address} label="community address" />
              </>
            ) : <p className="text-muted-foreground">An administrator needs to connect the printer and fax first.</p>}
          </div>
        ) : !ready ? (
          <div className="space-y-4 text-sm text-muted-foreground">
            <p>This uses Postmark, an email service that receives your scans and faxes and passes them to the app. You can try it free; ongoing plans start around $15 a month.</p>
            <Button onClick={() => void begin()} disabled={starting} className="cursor-pointer">{starting && <Loader2 className="animate-spin" />}Start setup</Button>
          </div>
        ) : (
          <SetupSteps key={status.inboundAddress ?? "none"} status={status} locationId={locationId} />
        )}
      </DialogContent>
    </Dialog>
  );
}
