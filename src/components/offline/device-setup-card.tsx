import { useAction, useConvexAuth } from "convex/react";
import { BellRing, Download, Share, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { usePushNotifications } from "@/hooks/use-push-notifications.ts";
import { useInstallPrompt } from "@/hooks/use-install-prompt.ts";

const INSTALL_HELP: Record<string, string> = {
  ios: 'In Safari, tap Share (or "..." then Share), then "Add to Home Screen".',
  manual: 'Open your browser menu and choose "Install app" or "Add to Home Screen".',
  iframe: "Open the published app on the tablet or phone to install it.",
};

function InstallRow() {
  const { state, install } = useInstallPrompt();
  if (state === "installed") {
    return <p className="text-sm text-muted-foreground">Installed on this device.</p>;
  }
  if (state === "prompt") {
    return (
      <Button className="w-full h-11 cursor-pointer" onClick={install}>
        <Download className="w-4 h-4 mr-2" />Install app
      </Button>
    );
  }
  return (
    <p className="text-sm text-muted-foreground flex gap-2">
      <Share className="w-4 h-4 shrink-0 mt-0.5" />
      {INSTALL_HELP[state]}
    </p>
  );
}

function AlertsRow() {
  const { isAuthenticated } = useConvexAuth();
  const { status, subscribe, unsubscribe } = usePushNotifications(isAuthenticated);
  const sendTest = useAction(api.pushNotifications.sendTest);

  const test = async () => {
    try {
      await sendTest({});
      toast.success("Test alert sent");
    } catch {
      toast.error("Couldn't send a test alert");
    }
  };

  switch (status) {
    case "iframe":
      return <p className="text-sm text-muted-foreground">Alerts can't be turned on inside the editor preview. Open the published app to try them.</p>;
    case "unsupported":
      return <p className="text-sm text-muted-foreground">This browser can't receive alerts. On iPhone or iPad, install the app first, then open it from the home screen.</p>;
    case "denied":
      return <p className="text-sm text-muted-foreground">Alerts are blocked. Allow notifications for this site in your browser or device settings, then reload.</p>;
    case "subscribed":
      return (
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1 h-11 cursor-pointer" onClick={test}>Send test</Button>
          <Button variant="ghost" className="flex-1 h-11 cursor-pointer" onClick={unsubscribe}>Turn off</Button>
        </div>
      );
    default:
      return (
        <Button className="w-full h-11 cursor-pointer" disabled={status === "loading"} onClick={subscribe}>
          <BellRing className="w-4 h-4 mr-2" />Turn on urgent alerts
        </Button>
      );
  }
}

/** Install the staff app and opt this device into urgent push alerts. */
export default function DeviceSetupCard() {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-primary" />This device
        </CardTitle>
        <CardDescription className="text-xs">
          Install on a floor tablet or phone. Med Pass, Care Charting and run sheets stay readable if wifi drops.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2">
          <p className="text-sm font-medium">Install the app</p>
          <InstallRow />
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">Urgent alerts</p>
          <p className="text-xs text-muted-foreground">Falls with injury, elopements and high-severity incidents at your location.</p>
          <AlertsRow />
        </div>
      </CardContent>
    </Card>
  );
}
