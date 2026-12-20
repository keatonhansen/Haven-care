import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { MAX_ACCOUNT_LENGTH, type ExportFormat } from "@/convex/billingExportLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

type Account = { key: string; label: string; fallback: string; name: string };
type Props = { locationId: Id<"locations">; format: ExportFormat; accounts: Account[]; onClose: () => void };

/** Match each kind of charge to the account name used in the accounting software. */
export default function AccountsDialog({ locationId, format, accounts, onClose }: Props) {
  const save = useMutation(api.billingExport.saveSettings);
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(accounts.map((a) => [a.key, a.name])));
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await save({ locationId, format, accounts: names });
      toast.success("Account names saved");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't save account names"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Account names</DialogTitle>
          <DialogDescription>Use the exact names (or numbers) from your chart of accounts so imports post to the right place. Leave blank for the default.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {accounts.map((a) => (
            <div key={a.key} className="grid gap-1 sm:grid-cols-[11rem_1fr] sm:items-center sm:gap-3">
              <Label htmlFor={`acct-${a.key}`} className="text-xs">{a.label}</Label>
              <Input
                id={`acct-${a.key}`}
                value={names[a.key] ?? ""}
                placeholder={a.fallback}
                maxLength={MAX_ACCOUNT_LENGTH}
                onChange={(e) => setNames((n) => ({ ...n, [a.key]: e.target.value }))}
                className="h-8 text-sm"
              />
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={busy} className="cursor-pointer">{busy && <Spinner />} Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
