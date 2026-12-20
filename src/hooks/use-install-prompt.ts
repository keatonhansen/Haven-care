import { useEffect, useState } from "react";

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

export type InstallState = "installed" | "prompt" | "ios" | "manual" | "iframe";

function detect(): InstallState {
  if (window.self !== window.top) return "iframe";
  if (window.matchMedia("(display-mode: standalone)").matches) return "installed";
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return "ios";
  return "manual";
}

/** Tracks whether this device can install the app, and exposes Chromium's install prompt. */
export function useInstallPrompt() {
  const [state, setState] = useState<InstallState>(() => detect());
  const [event, setEvent] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallPromptEvent);
      setState((s) => (s === "iframe" ? s : "prompt"));
    };
    const onInstalled = () => setState("installed");
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = async () => {
    if (!event) return;
    await event.prompt();
    const { outcome } = await event.userChoice;
    if (outcome === "accepted") setState("installed");
    setEvent(null);
  };

  return { state, install };
}
