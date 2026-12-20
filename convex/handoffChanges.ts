// Gathers the "Changed since last shift" items that come from logged records: audit-log entries
// (code status, allergies, med changes, orders, room moves, admissions, discharges, hospital
// transfers), new medications, new physician orders and new notes. Incidents and refused meds are
// added by the report itself because it already loads them.
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { CHANGE_TAB, classifyAuditLog, toneFor, type ChangeItem, type ChangeKind, type ChangeWindow } from "./handoffChangesLogic.ts";

// One shift's worth of logged changes for a whole community stays well under these
const MAX_AUDIT = 3000;
const MAX_PER_RESIDENT = 25;
const MAX_FORMER_RESIDENTS = 50;

type Ref = { leadId: Id<"leads">; residentName: string; unitNumber: string | null };

const refOf = (lead: Doc<"leads">): Ref => ({
  leadId: lead._id, residentName: `${lead.firstName} ${lead.lastName}`.trim(), unitNumber: lead.unitNumber ?? null,
});

function item(ref: Ref, kind: ChangeKind, key: string, text: string, atMs: number, by: string | null, tab?: string): ChangeItem {
  return { ...ref, key, kind, text, at: new Date(atMs).toISOString(), by, tone: toneFor(kind), tab: tab ?? CHANGE_TAB[kind] };
}

export async function collectLoggedChanges(
  ctx: QueryCtx,
  residents: Doc<"leads">[],
  locationId: Id<"locations">,
  w: ChangeWindow,
): Promise<{ items: ChangeItem[]; truncated: boolean }> {
  // Every read below is an index range on creation time, so only this shift's rows are read
  const byId = new Map(residents.map((r) => [r._id, r]));
  const [logs, notes, clinical, meds, orders] = await Promise.all([
    ctx.db.query("audit_logs")
      .withIndex("by_creation_time", (q) => q.gte("_creationTime", w.startMs).lt("_creationTime", w.endMs))
      .take(MAX_AUDIT),
    Promise.all(residents.map((r) => ctx.db.query("activities")
      .withIndex("by_lead", (q) => q.eq("leadId", r._id).gte("_creationTime", w.startMs).lt("_creationTime", w.endMs))
      .take(MAX_PER_RESIDENT))),
    Promise.all(residents.map((r) => ctx.db.query("clinical_notes")
      .withIndex("by_lead", (q) => q.eq("leadId", r._id).gte("_creationTime", w.startMs).lt("_creationTime", w.endMs))
      .take(MAX_PER_RESIDENT))),
    Promise.all(residents.map((r) => ctx.db.query("medications")
      .withIndex("by_lead", (q) => q.eq("leadId", r._id).gte("_creationTime", w.startMs).lt("_creationTime", w.endMs))
      .take(MAX_PER_RESIDENT))),
    Promise.all(residents.map((r) => ctx.db.query("physician_orders")
      .withIndex("by_lead", (q) => q.eq("leadId", r._id).gte("_creationTime", w.startMs).lt("_creationTime", w.endMs))
      .take(MAX_PER_RESIDENT))),
  ]);

  // People who left during the shift are no longer "moved in", but their discharge still matters
  const formerIds = [...new Set(logs.flatMap((l) => (l.leadId && !byId.has(l.leadId) ? [l.leadId] : [])))].slice(0, MAX_FORMER_RESIDENTS);
  const former = await Promise.all(formerIds.map((id) => ctx.db.get("leads", id)));
  for (const lead of former) if (lead && lead.locationId === locationId) byId.set(lead._id, lead);

  const noteDocs = notes.flat().filter((a) => a.type === "note");
  const authorIds = [...new Set(noteDocs.map((a) => a.userId))];
  const authors = await Promise.all(authorIds.map((id) => ctx.db.get("users", id)));
  const authorName = new Map(authors.flatMap((u) => (u ? [[u._id, u.name ?? u.email ?? "Staff"] as const] : [])));

  const items: ChangeItem[] = [];
  for (const log of logs) {
    const lead = log.leadId ? byId.get(log.leadId) : undefined;
    if (!lead) continue;
    classifyAuditLog(log).forEach((c, i) =>
      items.push(item(refOf(lead), c.kind, `${log._id}-${i}`, c.text, log._creationTime, log.userName ?? null, c.tab)),
    );
  }
  for (const a of noteDocs) {
    const lead = byId.get(a.leadId);
    if (lead) items.push(item(refOf(lead), "note", a._id, a.content, a._creationTime, authorName.get(a.userId) ?? null));
  }
  for (const n of clinical.flat()) {
    const lead = byId.get(n.leadId);
    if (lead) items.push(item(refOf(lead), "note", n._id, "Clinical note added", n._creationTime, null, "clinical_notes"));
  }
  // New meds come from the eMAR itself, so pharmacy deliveries count as well as staff entries
  for (const m of meds.flat()) {
    const lead = byId.get(m.leadId);
    if (lead) {
      items.push(item(refOf(lead), "med_change", m._id, `New medication: ${m.name} ${m.dose}${m.type === "prn" ? " (as needed)" : ""}`, m._creationTime, null));
    }
  }
  for (const o of orders.flat()) {
    const lead = o.leadId ? byId.get(o.leadId) : undefined;
    if (lead) {
      items.push(item(refOf(lead), "order", o._id, `New order from ${o.physicianName}: ${o.medicationName} ${o.dose}, ${o.frequency}`, o._creationTime, null));
    }
  }

  const perResidentFull = [notes, clinical, meds, orders].some((lists) => lists.some((l) => l.length >= MAX_PER_RESIDENT));
  return { items, truncated: logs.length >= MAX_AUDIT || perResidentFull };
}
