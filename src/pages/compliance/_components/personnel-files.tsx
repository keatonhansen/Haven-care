import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { FolderOpen, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

type StaffDoc = FunctionReturnType<typeof api.scanInbox.listStaffDocuments>[number];

/** Onboarding and personnel papers filed from the scan inbox for one staff member. */
export default function PersonnelFiles({ docs }: { docs: StaffDoc[] }) {
  const remove = useMutation(api.scanInbox.removeStaffDocument);
  const { confirm, ConfirmDialog } = useConfirm();
  if (docs.length === 0) return null;

  const onRemove = async (d: StaffDoc) => {
    const ok = await confirm({ title: `Remove ${d.label}?`, description: "The scanned file is deleted.", confirmLabel: "Remove", destructive: true });
    if (!ok) return;
    try { await remove({ id: d._id }); toast.success("Removed"); } catch (err) { toast.error(errorText(err, "Couldn't remove")); }
  };

  return (
    <div className="space-y-1.5 border-t pt-2">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><FolderOpen className="size-3.5" />Personnel file</p>
      <div className="flex flex-wrap gap-1.5">
        {docs.map((d) => (
          <span key={d._id} className="inline-flex items-center gap-1 rounded-full border bg-muted/40 py-0.5 pl-2 pr-1 text-xs">
            {d.url ? (
              <a href={d.url} target="_blank" rel="noopener noreferrer" title={d.fileName} className="inline-flex cursor-pointer items-center gap-1 hover:underline">
                <Paperclip className="size-3" />{d.label}
              </a>
            ) : d.label}
            <button type="button" aria-label={`Remove ${d.label}`} onClick={() => void onRemove(d)} className="cursor-pointer rounded-full p-0.5 text-muted-foreground hover:text-destructive">
              <X className="size-3" />
            </button>
          </span>
        ))}
      </div>
      {ConfirmDialog}
    </div>
  );
}
