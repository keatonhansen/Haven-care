import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { MAX_SCAN_BYTES, SCAN_MIME_TYPES } from "@/convex/scanInboxLogic.ts";
import { pagesToPdf } from "@/lib/scan.ts";
import { uploadFile } from "@/lib/upload-file.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

const accepted = (f: File) => (SCAN_MIME_TYPES as readonly string[]).includes(f.type);

/** Large phone photos and HEIC images are shrunk into a one-page PDF so they can be read. */
async function prepare(file: File): Promise<File> {
  if (file.type.startsWith("image/") && (!accepted(file) || file.size > MAX_SCAN_BYTES)) {
    return pagesToPdf([file], file.name.replace(/\.[^.]+$/, "") + ".pdf");
  }
  if (!accepted(file)) throw new Error(`${file.name}: add a PDF or a photo`);
  if (file.size > MAX_SCAN_BYTES) throw new Error(`${file.name} is over 5 MB. Split it or scan fewer pages at a time.`);
  return file;
}

/** Sends documents to the inbox one at a time and reports progress. */
export function useInboxUpload(locationId: Id<"locations"> | null) {
  const getUrl = useMutation(api.scanInbox.generateUploadUrl);
  const add = useMutation(api.scanInbox.add);
  const [pending, setPending] = useState(0);

  const upload = async (files: File[]) => {
    if (!locationId || files.length === 0) return;
    setPending((n) => n + files.length);
    let added = 0;
    for (const original of files) {
      try {
        const file = await prepare(original);
        const storageId = await uploadFile(getUrl, file);
        await add({ locationId, storageId, fileName: file.name });
        added++;
      } catch (err) {
        toast.error(err instanceof Error && !("data" in err) ? err.message : errorText(err, `Couldn't add ${original.name}`));
      } finally {
        setPending((n) => n - 1);
      }
    }
    if (added > 0) toast.success(`${added} document${added === 1 ? "" : "s"} added. Reading them now.`);
  };

  return { upload, pending };
}
