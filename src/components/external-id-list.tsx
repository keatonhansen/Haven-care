import { useState } from "react";
import { toast } from "sonner";
import { Check } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

export type LinkedResident = { leadId: Id<"leads">; name: string; unitNumber: string | null; externalId: string };

type Props = {
  residents: LinkedResident[];
  placeholder: string;
  maxLength: number;
  onSave: (leadId: Id<"leads">, externalId: string) => Promise<unknown>;
};

/** One resident's ID in an outside system; saves on blur or Enter. */
function IdRow({ resident, placeholder, maxLength, onSave }: Omit<Props, "residents"> & { resident: LinkedResident }) {
  const [value, setValue] = useState(resident.externalId);
  const dirty = value.trim() !== resident.externalId;

  const commit = async () => {
    if (!dirty) return;
    try {
      await onSave(resident.leadId, value);
      toast.success(`Saved ${resident.name}`);
    } catch (e) {
      toast.error(errorText(e, "Couldn't save the ID"));
      setValue(resident.externalId);
    }
  };

  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <div className="flex-1 min-w-0">
        <p className="text-sm truncate">{resident.name}</p>
        {resident.unitNumber && <p className="text-xs text-muted-foreground">Unit {resident.unitNumber}</p>}
      </div>
      <Input
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-label={`${placeholder} for ${resident.name}`}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="h-8 w-28 sm:w-36 text-sm"
      />
      {dirty ? (
        <Button size="sm" variant="secondary" className="h-8 cursor-pointer" onMouseDown={(e) => e.preventDefault()} onClick={commit}>Save</Button>
      ) : (
        <Check className={resident.externalId ? "size-4 text-primary" : "size-4 invisible"} />
      )}
    </div>
  );
}

/** Residents with their record ID in an outside system (accounting, pharmacy). */
export default function ExternalIdList({ residents, ...rest }: Props) {
  if (residents.length === 0) return <p className="text-sm text-muted-foreground py-4 text-center">No current residents at this community.</p>;
  return (
    <div className="rounded-lg border divide-y max-h-96 overflow-y-auto">
      {residents.map((r) => <IdRow key={r.leadId} resident={r} {...rest} />)}
    </div>
  );
}
