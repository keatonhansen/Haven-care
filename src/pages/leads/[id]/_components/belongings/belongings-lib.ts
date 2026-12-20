import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";

export type BelongingsView = NonNullable<FunctionReturnType<typeof api.belongings.forResident>>;
export type BelongingItem = BelongingsView["items"][number];
export type BelongingAck = BelongingsView["acks"][number];

/** Turns "120", "$1,200.50" into cents. Blank is "no value"; anything unreadable is null. */
export function parseValue(text: string): number | undefined | null {
  const clean = text.replace(/[$,\s]/g, "");
  if (!clean) return undefined;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

export const valueInput = (cents: number | undefined) => (cents === undefined ? "" : (cents / 100).toFixed(2).replace(/\.00$/, ""));

/** Uploads a file or blob to storage and returns its id. */
export async function uploadFile(getUrl: () => Promise<string>, file: Blob): Promise<Id<"_storage">> {
  const res = await fetch(await getUrl(), { method: "POST", headers: { "Content-Type": file.type || "image/png" }, body: file });
  if (!res.ok) throw new Error("Upload failed");
  return ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
}
