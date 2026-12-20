import { v } from "convex/values";

// The outside systems a community can connect. Real data connections come in later
// milestones; this tracks which software each community uses and how far setup has got.

export const SYSTEMS = [
  {
    key: "billing", label: "Billing & Accounting", needsBaa: true,
    description: "Resident invoices, payments and the general ledger",
    examples: "QuickBooks, Yardi, Sage Intacct, ALIS",
    sends: "Charges, invoices and payments",
  },
  {
    key: "pharmacy", label: "Pharmacy", needsBaa: true,
    description: "Medication orders, refills and the eMAR",
    examples: "Your contract pharmacy's ordering portal",
    sends: "New orders, refills and medication changes",
  },
  {
    key: "providers", label: "Providers", needsBaa: true,
    description: "Doctors, home health and hospice partners",
    examples: "Physician office, home health or hospice record systems",
    sends: "Visit notes, orders and appointment updates",
  },
  {
    key: "vendors", label: "Vendors & Supplies", needsBaa: false,
    description: "Supply ordering and maintenance vendors",
    examples: "Medline, McKesson, food service suppliers",
    sends: "Supply orders and invoices",
  },
] as const satisfies readonly { key: string; label: string; needsBaa: boolean; description: string; examples: string; sends: string }[];

export type SystemKey = (typeof SYSTEMS)[number]["key"];
export const systemValidator = v.union(...SYSTEMS.map((s) => v.literal(s.key)));
export const systemDef = (key: SystemKey) => SYSTEMS.find((s) => s.key === key)!;

export const API_ACCESS = ["unknown", "yes", "no"] as const;
export type ApiAccess = (typeof API_ACCESS)[number];
export const apiAccessValidator = v.union(v.literal("unknown"), v.literal("yes"), v.literal("no"));

export const eventKindValidator = v.union(v.literal("setup"), v.literal("sync"), v.literal("error"));

export const LIMITS = { vendorName: 80, contactName: 80, contactEmail: 120, notes: 1000 } as const;

export type IntegrationDetails = {
  vendorName?: string;
  contactName?: string;
  contactEmail?: string;
  apiAccess: ApiAccess;
  baaSigned: boolean;
  notes?: string;
};

export type IntegrationState = IntegrationDetails & {
  enabled: boolean;
  lastSyncAt?: string;
  lastError?: string;
};

export type Status = "not_set_up" | "in_progress" | "fallback" | "ready" | "connected" | "error" | "off";

export const STATUS_LABELS: Record<Status, string> = {
  not_set_up: "Not set up",
  in_progress: "Setting up",
  fallback: "Spreadsheet / fax",
  ready: "Ready to connect",
  connected: "Connected",
  error: "Needs attention",
  off: "Turned off",
};

export function statusOf(system: SystemKey, s: IntegrationState | null): Status {
  if (!s?.vendorName) return "not_set_up";
  if (!s.enabled) return "off";
  if (s.lastError) return "error";
  if (s.lastSyncAt) return "connected";
  if (s.apiAccess === "no") return "fallback";
  if (s.apiAccess === "unknown" || (systemDef(system).needsBaa && !s.baaSigned)) return "in_progress";
  return "ready";
}

/** The one thing to do next, in plain words. Null once nothing is left for staff to do. */
export function nextStep(system: SystemKey, s: IntegrationState | null): string | null {
  const def = systemDef(system);
  if (!s?.vendorName) return `Find out which ${def.label.toLowerCase()} software this community uses`;
  if (s.apiAccess === "unknown") return `Ask ${s.vendorName} whether other software can connect to it`;
  if (def.needsBaa && !s.baaSigned) return `Get a HIPAA business associate agreement signed with ${s.vendorName}`;
  if (s.apiAccess === "no") return null;
  if (!s.lastSyncAt) return "Ready for the connection to be built";
  return null;
}

/** Trims fields and checks lengths and the email shape. Returns an error message or the clean details. */
export function cleanDetails(d: IntegrationDetails): { ok: true; value: IntegrationDetails } | { ok: false; message: string } {
  const trim = (s: string | undefined) => {
    const t = s?.trim();
    return t ? t : undefined;
  };
  const value: IntegrationDetails = {
    vendorName: trim(d.vendorName),
    contactName: trim(d.contactName),
    contactEmail: trim(d.contactEmail),
    apiAccess: d.apiAccess,
    baaSigned: d.baaSigned,
    notes: trim(d.notes),
  };
  for (const key of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    const val = value[key];
    if (val && val.length > LIMITS[key]) return { ok: false, message: `Keep ${key === "notes" ? "notes" : "each field"} under ${LIMITS[key]} characters` };
  }
  if (value.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.contactEmail)) return { ok: false, message: "Enter a valid contact email" };
  if (!value.vendorName && (value.apiAccess !== "unknown" || value.baaSigned)) return { ok: false, message: "Enter the software name first" };
  return { ok: true, value };
}

/** Plain-language list of what changed, for the sync log and audit trail. */
export function describeChanges(before: IntegrationDetails | null, after: IntegrationDetails): string[] {
  const out: string[] = [];
  if (before?.vendorName !== after.vendorName) out.push(after.vendorName ? `Software set to ${after.vendorName}` : "Software name removed");
  if ((before?.apiAccess ?? "unknown") !== after.apiAccess) {
    out.push(after.apiAccess === "yes" ? "Connection access confirmed" : after.apiAccess === "no" ? "No connection access; using spreadsheet or fax" : "Connection access unknown");
  }
  if ((before?.baaSigned ?? false) !== after.baaSigned) out.push(after.baaSigned ? "Business associate agreement signed" : "Business associate agreement marked not signed");
  if ((before?.contactName ?? "") !== (after.contactName ?? "") || (before?.contactEmail ?? "") !== (after.contactEmail ?? "")) out.push("Contact updated");
  if ((before?.notes ?? "") !== (after.notes ?? "")) out.push("Notes updated");
  return out;
}
