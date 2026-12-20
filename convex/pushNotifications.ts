"use node";

import { Hercules } from "@usehercules/sdk";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalAction } from "./_generated/server";

const hercules = new Hercules({ apiKey: process.env.HERCULES_API_KEY!, apiVersion: "2025-12-09" });

type SubscribeParams = Parameters<typeof hercules.pushNotifications.subscribe>[0];

export const getVapidPublicKey = action({
  args: {},
  handler: async (): Promise<{ vapidPublicKey: string }> => {
    try {
      const { vapidPublicKey } = await hercules.pushNotifications.enable();
      return { vapidPublicKey };
    } catch (error) {
      console.error("Failed to get VAPID public key:", error);
      throw new Error("Failed to enable push notifications");
    }
  },
});

export const subscribe = action({
  args: {
    subscription: v.optional(v.string()),
    nativeDevice: v.optional(v.object({ platform: v.literal("ios"), token: v.string() })),
  },
  handler: async (ctx, args): Promise<{ secret: string }> => {
    const identity = await ctx.auth.getUserIdentity();
    const visitorId = identity?.subject ?? crypto.randomUUID();

    let request: SubscribeParams;
    if (args.nativeDevice) {
      // `nativeDevice` is newer than some SDK versions' types, hence the cast
      request = { visitorId, nativeDevice: args.nativeDevice } as unknown as SubscribeParams;
    } else if (args.subscription) {
      const sub = JSON.parse(args.subscription) as {
        endpoint: string;
        keys: { p256dh: string; auth: string };
        expirationTime?: number | null;
      };
      request = {
        visitorId,
        subscription: {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
          expirationTime: sub.expirationTime,
        },
      };
    } else {
      throw new Error("Missing subscription");
    }
    const { secret } = await hercules.pushNotifications.subscribe(request);
    await ctx.runMutation(internal.pushIdentities.storeIdentity, { secret, visitorId });
    return { secret };
  },
});

export const identify = action({
  args: { secret: v.string() },
  handler: async (ctx, args): Promise<{ success: boolean }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Must be authenticated to identify");

    const userId = identity.subject;
    const result = await hercules.pushNotifications.identify({
      secret: args.secret,
      userId,
    });
    if (result.success) {
      await ctx.runMutation(internal.pushIdentities.updateIdentityVisitorId, {
        secret: args.secret,
        visitorId: userId,
      });
    }
    return { success: result.success };
  },
});

export const unsubscribe = action({
  args: { secret: v.string() },
  handler: async (ctx, args): Promise<{ success: boolean }> => {
    await hercules.pushNotifications.unsubscribe({ secret: args.secret });
    await ctx.runMutation(internal.pushIdentities.deleteIdentity, { secret: args.secret });
    return { success: true };
  },
});

/** Lets a signed-in staff member confirm alerts reach this device */
export const sendTest = action({
  args: {},
  handler: async (ctx): Promise<{ success: boolean }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Must be signed in");
    await hercules.pushNotifications.send({
      visitorIds: [identity.subject],
      title: "Test alert",
      body: "Urgent alerts from The Abbington will appear like this.",
      urgency: "high",
    });
    return { success: true };
  },
});

export const sendNotification = internalAction({
  args: {
    visitorIds: v.optional(v.array(v.string())),
    title: v.string(),
    body: v.optional(v.string()),
    icon: v.optional(v.string()),
    badge: v.optional(v.string()),
    image: v.optional(v.string()),
    data: v.optional(v.record(v.string(), v.string())),
    urgency: v.optional(
      v.union(v.literal("very-low"), v.literal("low"), v.literal("normal"), v.literal("high")),
    ),
  },
  handler: async (_, args) => {
    await hercules.pushNotifications.send({
      visitorIds: args.visitorIds,
      title: args.title,
      body: args.body,
      icon: args.icon,
      badge: args.badge,
      image: args.image,
      data: args.data,
      urgency: args.urgency,
    });
    return null;
  },
});
