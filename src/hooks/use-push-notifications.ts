import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAction } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";

const SECRET_KEY = "push-subscription-secret";

export type PushStatus = "unsupported" | "iframe" | "denied" | "loading" | "subscribed" | "unsubscribed";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) output[i] = rawData.charCodeAt(i);
  return output;
}

function isInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function usePushNotifications(isAuthenticated?: boolean) {
  const [secret, setSecret] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | null>(null);
  const [support, setSupport] = useState<"checking" | "unsupported" | "iframe" | "supported">("checking");
  const getVapidPublicKey = useAction(api.pushNotifications.getVapidPublicKey);
  const registerSubscription = useAction(api.pushNotifications.subscribe);
  const identifySubscription = useAction(api.pushNotifications.identify);
  const removeSubscription = useAction(api.pushNotifications.unsubscribe);
  const hasIdentified = useRef(false);

  useEffect(() => {
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setSupport("unsupported");
    } else if (isInIframe()) {
      setSupport("iframe");
    } else {
      setSupport("supported");
      setPermission(Notification.permission);
    }
    setSecret(localStorage.getItem(SECRET_KEY));
  }, []);

  const status: PushStatus = useMemo(() => {
    if (support === "checking") return "loading";
    if (support !== "supported") return support;
    if (permission === "denied") return "denied";
    if (isLoading) return "loading";
    return secret !== null ? "subscribed" : "unsubscribed";
  }, [support, permission, isLoading, secret]);

  const subscribe = useCallback(async () => {
    if (status === "unsupported" || status === "iframe" || status === "denied") return;
    setIsLoading(true);
    try {
      const { vapidPublicKey } = await getVapidPublicKey();
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") return;

      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
      });
      const { secret: newSecret } = await registerSubscription({ subscription: JSON.stringify(subscription) });
      localStorage.setItem(SECRET_KEY, newSecret);
      setSecret(newSecret);
      toast.success("Urgent alerts turned on for this device");
    } catch {
      toast.error("Couldn't turn on alerts. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }, [status, getVapidPublicKey, registerSubscription]);

  // Link a device that subscribed before sign-in to the signed-in staff member
  useEffect(() => {
    if (isAuthenticated && !hasIdentified.current && secret) {
      hasIdentified.current = true;
      identifySubscription({ secret }).catch(() => {
        hasIdentified.current = false;
      });
    }
    if (!isAuthenticated) hasIdentified.current = false;
  }, [isAuthenticated, secret, identifySubscription]);

  const unsubscribe = useCallback(async () => {
    const currentSecret = secret ?? localStorage.getItem(SECRET_KEY);
    if (!currentSecret) return;
    setIsLoading(true);
    try {
      if ("serviceWorker" in navigator) {
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        await subscription?.unsubscribe();
      }
      await removeSubscription({ secret: currentSecret });
    } catch (error) {
      console.error("Failed to remove push subscription", error);
    } finally {
      // Always forget locally so the next person on this device never gets these alerts
      localStorage.removeItem(SECRET_KEY);
      setSecret(null);
      setIsLoading(false);
    }
  }, [secret, removeSubscription]);

  return { status, subscribe, unsubscribe };
}
