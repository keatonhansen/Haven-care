import { useConvexConnectionState } from "convex/react";
import { WifiOff } from "lucide-react";
import { useOnline } from "@/hooks/use-online.ts";
import { useDebounce } from "@/hooks/use-debounce.ts";

/** App-wide strip shown while the device (or the live connection) is offline. */
export default function OfflineBanner() {
  const online = useOnline();
  const { isWebSocketConnected, hasEverConnected } = useConvexConnectionState();
  // Ignore brief reconnects so the banner doesn't flash
  const [connectionLost] = useDebounce(hasEverConnected && !isWebSocketConnected, 3000);
  if (online && !connectionLost) return null;

  return (
    <div role="status" className="flex items-start gap-3 px-4 py-2.5 bg-amber-100 text-amber-950 dark:bg-amber-950/60 dark:text-amber-100 border-b border-amber-300 dark:border-amber-800">
      <WifiOff className="w-5 h-5 shrink-0 mt-0.5" />
      <p className="text-sm leading-snug">
        <span className="font-semibold">You're offline.</span>{" "}
        Med Pass, Care Charting and run sheets show what was last loaded. Changes won't save until you reconnect.
      </p>
    </div>
  );
}
