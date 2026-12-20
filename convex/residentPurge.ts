import type { MutationCtx } from "./_generated/server";
import type { Doc, Id, TableNames } from "./_generated/dataModel.d.ts";

// Every record tied to a resident, children before parents so nothing is left behind.
// Audit logs are kept on purpose: they record who did what, even for removed residents.
type Batch = { ids: Id<TableNames>[]; files?: Id<"_storage">[] };
type Step = (ctx: MutationCtx, leadId: Id<"leads">, limit: number) => Promise<Batch>;

const STEPS: Step[] = [
  async (ctx, id, n) => {
    const rows = (await Promise.all(
      (await ctx.db.query("medications").withIndex("by_lead", (q) => q.eq("leadId", id)).take(200)).map((p) =>
        ctx.db.query("controlled_counts").withIndex("by_medication", (q) => q.eq("medicationId", p._id)).take(n),
      ),
    )).flat().slice(0, n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = (await Promise.all(
      (await ctx.db.query("care_tasks").withIndex("by_lead", (q) => q.eq("leadId", id)).take(200)).map((p) =>
        ctx.db.query("care_charts").withIndex("by_task_and_date_and_shift", (q) => q.eq("taskId", p._id)).take(n),
      ),
    )).flat().slice(0, n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = (await Promise.all(
      (await ctx.db.query("trust_accounts").withIndex("by_lead", (q) => q.eq("leadId", id)).take(200)).map((p) =>
        ctx.db.query("trust_transactions").withIndex("by_account_and_date", (q) => q.eq("accountId", p._id)).take(n),
      ),
    )).flat().slice(0, n);
    return { ids: rows.map((d) => d._id), files: rows.flatMap((d) => d.receiptStorageId ? [d.receiptStorageId!] : []) };
  },
  async (ctx, id, n) => {
    const rows = (await Promise.all(
      (await ctx.db.query("message_threads").withIndex("by_lead", (q) => q.eq("leadId", id)).take(200)).map((p) =>
        ctx.db.query("messages").withIndex("by_thread", (q) => q.eq("threadId", p._id)).take(n),
      ),
    )).flat().slice(0, n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = (await Promise.all(
      (await ctx.db.query("message_threads").withIndex("by_lead", (q) => q.eq("leadId", id)).take(200)).map((p) =>
        ctx.db.query("thread_members").withIndex("by_thread_and_user", (q) => q.eq("threadId", p._id)).take(n),
      ),
    )).flat().slice(0, n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = (await Promise.all(
      (await ctx.db.query("incidents").withIndex("by_lead", (q) => q.eq("leadId", id)).take(200)).map((p) =>
        ctx.db.query("incidentActions").withIndex("by_incident", (q) => q.eq("incidentId", p._id)).take(n),
      ),
    )).flat().slice(0, n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = (await Promise.all(
      (await ctx.db.query("tasks").withIndex("by_lead", (q) => q.eq("leadId", id)).take(200)).map((p) =>
        ctx.db.query("task_comments").withIndex("by_task", (q) => q.eq("taskId", p._id)).take(n),
      ),
    )).flat().slice(0, n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("emergency_contacts").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("med_administrations").withIndex("by_lead_and_date", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("recordings").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id), files: rows.flatMap((d) => d.storageId ? [d.storageId!] : []) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("sign_requests").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id), files: rows.flatMap((d) => d.signatureStorageId ? [d.signatureStorageId!] : []) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("documents").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id), files: rows.flatMap((d) => d.storageId ? [d.storageId!] : []) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("handoff_notes").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("resident_care_partners").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("activities").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("work_orders").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id), files: rows.flatMap((d) => d.photoStorageId ? [d.photoStorageId!] : []) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("billing_rates").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("billing_customer_links").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("pharmacy_patient_links").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("provider_patient_links").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("lab_orders").withIndex("by_lead_and_ordered", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id), files: rows.flatMap((d) => d.reportStorageId ? [d.reportStorageId] : []) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("charge_suggestions").withIndex("by_lead_and_status", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("resident_charges").withIndex("by_lead_and_status", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("family_payments").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("invoices").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("move_out_checklists").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("rides").withIndex("by_lead_and_pickup", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("appointments").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("housekeeping_schedules").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("housekeeping_logs").withIndex("by_lead_and_date", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("dining_orders").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("diet_consults").withIndex("by_lead_and_date", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("ecp_exports").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("discharge_notices").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("assessments").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("state_assessments").withIndex("by_lead_and_date", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("service_plans").withIndex("by_lead_and_date", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("significant_changes").withIndex("by_lead_and_observed", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("med_cosigns").withIndex("by_lead_and_entered", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("med_reviews").withIndex("by_lead_and_date", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("med_dispositions").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("refill_requests").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("waitlist_entries").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("onboarding_checklists").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("move_in_tracking").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("care_plan_interventions").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("care_plans").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("vitals").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("resident_reviews").withIndex("by_lead_and_kind", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("family_feedback").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("family_messages").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("family_message_reads").withIndex("by_lead_and_reader", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("family_threads").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("family_access").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("welcome_prep").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("form_submissions").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("event_enrollments").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("family_updates").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id), files: rows.flatMap((d) => d.photoStorageId ? [d.photoStorageId!] : []) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("clinical_notes").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("chart_imports").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id), files: rows.flatMap((d) => d.storageId ? [d.storageId!] : []) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("medications").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("care_tasks").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("trust_accounts").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("message_threads").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("incidents").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
  async (ctx, id, n) => {
    const rows = await ctx.db.query("tasks").withIndex("by_lead", (q) => q.eq("leadId", id)).take(n);
    return { ids: rows.map((d) => d._id) };
  },
];

/** Marker the import tool wrote into synthetic residents' notes. */
export function isTestResident(lead: Pick<Doc<"leads">, "notes">): boolean {
  return /TEST RESIDENT|synthetic data/i.test(lead.notes ?? "");
}

/** Names that usually mean someone typed in a practice record. Never removed without being picked. */
export function looksLikeTestName(lead: Pick<Doc<"leads">, "firstName" | "lastName">): boolean {
  return /\b(test|demo|sample|doe|fake|asdf)\b/i.test(`${lead.firstName} ${lead.lastName}`);
}

/**
 * Deletes up to `budget` records tied to a resident. Returns true once nothing is left and the
 * resident itself has been removed; false means call again for the rest.
 */
export async function purgeResidentBatch(ctx: MutationCtx, leadId: Id<"leads">, budget: number): Promise<boolean> {
  let left = budget;
  for (const step of STEPS) {
    if (left <= 0) return false;
    const { ids, files } = await step(ctx, leadId, left);
    for (const f of files ?? []) await ctx.storage.delete(f).catch(() => undefined);
    for (const id of ids) await ctx.db.delete(id);
    left -= ids.length;
  }
  if (left <= 0) return false;

  const lead = await ctx.db.get(leadId);
  if (!lead) return true;
  // Free the apartment they were in or held, so the board stays accurate
  const rooms = lead.locationId
    ? await ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", lead.locationId)).take(1000)
    : [];
  const today = new Date().toISOString().slice(0, 10);
  for (const r of rooms) {
    if (r.currentLeadId !== leadId && r.holdLeadId !== leadId) continue;
    await ctx.db.patch(r._id, {
      status: "available", currentLeadId: undefined, holdLeadId: undefined, holdUntil: undefined,
      turnoverSince: undefined, readyOn: undefined, statusChangedOn: today,
    });
  }
  // Records that only optionally point at a resident are unlinked rather than deleted
  const orders = await ctx.db.query("physician_orders").withIndex("by_lead", (q) => q.eq("leadId", leadId)).take(2000);
  for (const o of orders) await ctx.db.patch(o._id, { leadId: undefined });
  if (lead.locationId) {
    const grievances = await ctx.db.query("grievances").withIndex("by_location_and_received", (q) => q.eq("locationId", lead.locationId!)).take(2000);
    for (const g of grievances) if (g.leadId === leadId) await ctx.db.patch(g._id, { leadId: undefined });
  }
  if (lead.photoStorageId) await ctx.storage.delete(lead.photoStorageId).catch(() => undefined);
  await ctx.db.delete(leadId);
  return true;
}
