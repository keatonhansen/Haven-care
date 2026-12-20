import { useQuery } from "convex/react";
import { Paperclip } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";

/** Small "View scan" link that opens a stored document in a new tab. */
export default function ScanViewLink({ storageId, fileName }: { storageId: Id<"_storage">; fileName?: string }) {
  const url = useQuery(api.documents.getFileUrl, { storageId });
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={fileName ?? "View scan"}
      className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline"
    >
      <Paperclip className="size-3" /> View scan
    </a>
  );
}
