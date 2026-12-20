import { AUDIT_ACTIONS } from "@/convex/securityLogic.ts";

export const RESOURCE_TYPE_OPTIONS = [
  { value: "all", label: "All records" },
  { value: "lead", label: "Residents & leads" },
  { value: "medication", label: "Medications" },
  { value: "document", label: "Documents" },
  { value: "sign_request", label: "Sign requests" },
  { value: "billing", label: "Billing" },
  { value: "incident", label: "Incidents" },
  { value: "work_order", label: "Work orders" },
  { value: "task", label: "Tasks" },
  { value: "settings", label: "Settings" },
  { value: "user", label: "Users" },
  { value: "audit_log", label: "Audit log" },
];

export const ACTION_OPTIONS = [
  { value: "all", label: "All actions" },
  { value: AUDIT_ACTIONS.PHI_VIEW, label: "Sensitive field viewed (PHI_VIEW)" },
  { value: AUDIT_ACTIONS.BREAK_GLASS, label: "Emergency access (BREAK_GLASS)" },
  { value: AUDIT_ACTIONS.AUDIT_EXPORT, label: "Audit log exported" },
  { value: "lead.create", label: "Lead created" },
  { value: "lead.update", label: "Lead updated" },
  { value: "lead.stage_change", label: "Stage changed" },
  { value: "quick_assign.work_order", label: "Quick Assign work order" },
  { value: "quick_assign.task", label: "Quick Assign task" },
];

export type AuditFilterState = {
  resourceType: string;
  action: string;
  userId: string | null;
  leadId: string | null;
  from: string;
  to: string;
};

export const EMPTY_FILTERS: AuditFilterState = { resourceType: "all", action: "all", userId: null, leadId: null, from: "", to: "" };

export const hasFilters = (f: AuditFilterState) =>
  f.resourceType !== "all" || f.action !== "all" || !!f.userId || !!f.leadId || !!f.from || !!f.to;
