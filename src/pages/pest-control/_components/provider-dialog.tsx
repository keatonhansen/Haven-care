import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { validateProvider } from "@/convex/pestControlLogic.ts";
import type { ProviderKind } from "@/convex/pestControlLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

type Props = { locationId: Id<"locations">; provider: Doc<"pest_providers"> | null; onClose: () => void };

export default function ProviderDialog({ locationId, provider, onClose }: Props) {
  const save = useMutation(api.pestControl.saveProvider);
  const [kind, setKind] = useState<ProviderKind>(provider?.kind ?? "contractor");
  const [name, setName] = useState(provider?.name ?? "");
  const [company, setCompany] = useState(provider?.company ?? "");
  const [licenseNumber, setLicenseNumber] = useState(provider?.licenseNumber ?? "");
  const [licenseExpires, setLicenseExpires] = useState(provider?.licenseExpires ?? "");
  const [phone, setPhone] = useState(provider?.phone ?? "");
  const [busy, setBusy] = useState(false);
  const input = { kind, name, company: kind === "contractor" ? company : undefined, licenseNumber, licenseExpires, phone };
  const error = validateProvider(input);

  const submit = async () => {
    setBusy(true);
    try {
      await save({ locationId, id: provider?._id, ...input, company: input.company || undefined, phone: phone || undefined });
      toast.success(provider ? "Provider updated" : "Provider added");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the provider"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{provider ? "Edit provider" : "Add provider"}</DialogTitle>
          <DialogDescription>Utah requires a licensed contractor or a certified employee to run the program.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <RadioGroup value={kind} onValueChange={(k) => setKind(k as ProviderKind)} className="grid grid-cols-2 gap-2">
            {(["contractor", "employee"] as const).map((k) => (
              <Label key={k} htmlFor={`kind-${k}`} className="flex items-center gap-2 rounded-lg border p-2.5 cursor-pointer has-[[data-state=checked]]:border-primary">
                <RadioGroupItem id={`kind-${k}`} value={k} />
                {k === "contractor" ? "Licensed contractor" : "Certified employee"}
              </Label>
            ))}
          </RadioGroup>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pp-name">{kind === "contractor" ? "Technician" : "Employee"}</Label>
              <Input id="pp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Sam Ortiz" maxLength={160} />
            </div>
            {kind === "contractor" && (
              <div className="space-y-1.5">
                <Label htmlFor="pp-company">Company</Label>
                <Input id="pp-company" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Wasatch Pest Control" maxLength={160} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="pp-license">{kind === "contractor" ? "License number" : "Certification number"}</Label>
              <Input id="pp-license" value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} placeholder="UT-12345" maxLength={60} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pp-exp">Expires</Label>
              <Input id="pp-exp" type="date" value={licenseExpires} onChange={(e) => setLicenseExpires(e.target.value)} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="pp-phone">Phone (optional)</Label>
              <Input id="pp-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(801) 555-0142" maxLength={40} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!!error || busy} onClick={submit} className="cursor-pointer">{busy && <Spinner />}{provider ? "Save" : "Add provider"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
