import type { Id } from "@/convex/_generated/dataModel.d.ts";

/** Sends a file to Hercules storage through a one-time upload URL and returns its storage id. */
export async function uploadFile(getUploadUrl: () => Promise<string>, file: File): Promise<Id<"_storage">> {
  const url = await getUploadUrl();
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
  if (!res.ok) throw new Error("Upload failed. Check your connection and try again.");
  const data: unknown = await res.json();
  if (typeof data !== "object" || data === null || !("storageId" in data) || typeof data.storageId !== "string") {
    throw new Error("Upload failed");
  }
  return data.storageId as Id<"_storage">;
}
