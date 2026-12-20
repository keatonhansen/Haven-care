import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { VehicleRow } from "@/convex/vehicles.ts";
import { validateVehicle } from "@/convex/vehiclesLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { optionalInt } from "../_lib/vehicles.ts";

type Props = { locationId: Id<"locations">; vehicle: VehicleRow | null; onClose: () => void };

export default function VehicleDialog({ locationId, vehicle, onClose }: Props) {
  const save = useMutation(api.vehicles.saveVehicle);
  const [name, setName] = useState(vehicle?.name ?? "");
  const [plate, setPlate] = useState(vehicle?.plate ?? "");
  const [seats, setSeats] = useState(vehicle?.seats?.toString() ?? "");
  const [wheelchair, setWheelchair] = useState(vehicle?.wheelchair ?? false);
  const [busy, setBusy] = useState(false);
  const input = { name, plate: plate.trim() || undefined, seats: optionalInt(seats), wheelchair };
  const error = validateVehicle(input);

  const submit = async () => {
    setBusy(true);
    try {
      await save({ locationId, id: vehicle?._id, ...input });
      toast.success(vehicle ? "Vehicle updated" : "Vehicle added");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the vehicle"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{vehicle ? "Edit vehicle" : "Add vehicle"}</DialogTitle>
          <DialogDescription>A vehicle used to drive residents.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="vh-name">Vehicle</Label>
            <Input id="vh-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Bus 1, 2019 Ford Transit" maxLength={120} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vh-plate">Plate (optional)</Label>
            <Input id="vh-plate" value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="ABC 123" maxLength={20} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vh-seats">Seats (optional)</Label>
            <Input id="vh-seats" inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value)} placeholder="12" />
          </div>
          <Label htmlFor="vh-wc" className="sm:col-span-2 flex items-center gap-2 cursor-pointer font-normal">
            <Checkbox id="vh-wc" checked={wheelchair} onCheckedChange={(c) => setWheelchair(c === true)} className="cursor-pointer" />
            Wheelchair accessible
          </Label>
        </div>
        {name.trim() && error && <p className="text-xs text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!!error || busy} onClick={submit} className="cursor-pointer">{busy && <Spinner />}{vehicle ? "Save" : "Add vehicle"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
