"use node";

import { Hercules } from "@usehercules/sdk";
import { v, ConvexError } from "convex/values";
import { action, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { lineItemsFor, paymentOutcome } from "./familyPaymentsLogic";

const hercules = new Hercules({ apiKey: process.env.HERCULES_API_KEY!, apiVersion: "2025-12-09" });

function safeUrl(raw: string): string {
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new ConvexError({ message: "Invalid return address", code: "BAD_REQUEST" });
  }
  return url.toString();
}

/** Opens a hosted checkout for the full balance of one statement. */
export const startCheckout = action({
  args: { invoiceId: v.id("invoices"), successUrl: v.string(), cancelUrl: v.string() },
  handler: async (ctx, args): Promise<{ url: string }> => {
    const info = await ctx.runQuery(internal.familyPayments.checkoutContext, { invoiceId: args.invoiceId });
    let customerId = info.customerId;
    try {
      if (!customerId) {
        const customer = await hercules.commerce.customers.create({ name: info.payerName, email: info.payerEmail });
        customerId = customer.id;
        await ctx.runMutation(internal.familyPayments.saveCustomer, { accessId: info.accessId, customerId });
      }
      const session = await hercules.commerce.checkout({
        customer_id: customerId,
        line_items: lineItemsFor(info.amountCents),
        success_url: safeUrl(args.successUrl),
        cancel_url: safeUrl(args.cancelUrl),
      });
      if (!session.url) throw new Error("No checkout link returned");
      await ctx.runMutation(internal.familyPayments.recordPending, {
        invoiceId: args.invoiceId,
        accessId: info.accessId,
        checkoutSessionId: session.id,
        customerId,
      });
      return { url: session.url };
    } catch (err) {
      if (err instanceof ConvexError) throw err;
      console.error("Family checkout failed", err);
      throw new ConvexError({
        message: "Online payments aren't available right now. Please try again later or contact the business office.",
        code: "EXTERNAL_SERVICE_ERROR",
      });
    }
  },
});

export const verifyPayment = internalAction({
  args: { paymentId: v.id("family_payments") },
  handler: async (ctx, args): Promise<null> => {
    const payment = await ctx.runQuery(internal.familyPayments.getPayment, { paymentId: args.paymentId });
    if (payment?.status !== "pending") return null;
    try {
      const session = await hercules.commerce.checkoutSessions.get(payment.checkoutSessionId, { customer_id: payment.customerId });
      const outcome = session.mode === "payment" ? paymentOutcome(session, payment._creationTime, Date.now()) : "failed";
      await ctx.runMutation(internal.familyPayments.settle, { paymentId: payment._id, outcome });
    } catch (err) {
      console.error("Payment check failed", err);
      // Treat a lookup error as still pending so the next scheduled check retries
      await ctx.runMutation(internal.familyPayments.settle, { paymentId: payment._id, outcome: "pending" });
    }
    return null;
  },
});

/** Called when the family lands back on the portal after checkout, so the statement updates right away. */
export const refreshMyPayments = action({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<null> => {
    const ids = await ctx.runQuery(internal.familyPayments.myPending, { leadId: args.leadId });
    for (const paymentId of ids) {
      const payment = await ctx.runQuery(internal.familyPayments.getPayment, { paymentId });
      if (payment?.status !== "pending") continue;
      try {
        const session = await hercules.commerce.checkoutSessions.get(payment.checkoutSessionId, { customer_id: payment.customerId });
        const outcome = paymentOutcome(session, payment._creationTime, Date.now());
        // Leave still-open sessions to the scheduled checks rather than counting an extra attempt
        if (outcome !== "pending") await ctx.runMutation(internal.familyPayments.settle, { paymentId, outcome });
      } catch (err) {
        console.error("Payment refresh failed", err);
      }
    }
    return null;
  },
});
