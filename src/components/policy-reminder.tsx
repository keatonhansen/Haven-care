import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { BookOpen } from "lucide-react";
import { api } from "@/convex/_generated/api.js";

/** Dashboard nudge when policies are waiting for the signed-in person to acknowledge. */
export default function PolicyReminder() {
  const pending = useQuery(api.policies.myPending, {});
  if (!pending) return null;
  return (
    <Link to="/policies" className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2.5 hover:bg-primary/10 cursor-pointer">
      <BookOpen className="w-4 h-4 text-primary shrink-0" />
      <p className="flex-1 text-sm"><span className="font-medium">{pending} {pending === 1 ? "policy needs" : "policies need"}</span> your acknowledgment</p>
      <span className="text-xs font-medium text-primary">Read</span>
    </Link>
  );
}
