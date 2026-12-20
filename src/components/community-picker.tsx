import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";

/** Corporate users pick which community a log shows. Everyone else sees only their own, so nothing renders. */
export default function CommunityPicker({ value, onChange }: { value: Id<"locations"> | null; onChange: (id: Id<"locations">) => void }) {
  const me = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list, me?.role === "corporate" ? {} : "skip");
  if (me?.role !== "corporate" || !locations) return null;
  return (
    <Select value={value ?? undefined} onValueChange={(v) => onChange(v as Id<"locations">)}>
      <SelectTrigger className="w-44 cursor-pointer"><SelectValue placeholder="Pick a community" /></SelectTrigger>
      <SelectContent>{locations.map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}</SelectContent>
    </Select>
  );
}
