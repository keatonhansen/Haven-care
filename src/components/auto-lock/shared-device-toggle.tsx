import { useQuery } from "convex/react";
import { MonitorSmartphone } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { idleLimitFor } from "@/convex/autoLockLogic.ts";
import { Switch } from "@/components/ui/switch.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { useSharedDevice } from "@/lib/shared-device.ts";

/** Lets staff mark a nurse-station tablet or front desk PC as shared, so it signs out when idle. */
export default function SharedDeviceToggle() {
  const { me, homeId } = useHomeCommunity();
  const rule = useQuery(api.autoLock.mine, me?.role ? { locationId: homeId } : "skip");
  const [shared, setShared] = useSharedDevice();
  const limit = rule ? idleLimitFor(rule, shared) : null;

  const status = !rule
    ? "\u00a0"
    : limit
      ? `Signs out after ${limit} min idle`
      : rule.idleMinutes > 0 && rule.appliesTo === "shared"
        ? "Stays signed in when idle"
        : "Auto sign-out is off here";

  const change = (on: boolean) => {
    setShared(on);
    toast.success(on ? "This device is now marked as shared" : "This device is no longer marked as shared");
  };

  return (
    <label className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 -mx-2 cursor-pointer hover:bg-sidebar-accent/50">
      <MonitorSmartphone className="size-4 shrink-0 text-sidebar-foreground/60" />
      <span className="flex-1 min-w-0">
        <span className="block text-xs font-medium text-sidebar-foreground">Shared device</span>
        <span className="block text-[11px] text-sidebar-foreground/50 truncate">{status}</span>
      </span>
      <Switch checked={shared} onCheckedChange={change} aria-label="Shared device" className="cursor-pointer" />
    </label>
  );
}
