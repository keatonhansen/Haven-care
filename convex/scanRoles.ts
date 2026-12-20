import type { Doc } from "./_generated/dataModel.d.ts";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { can } from "./permissionGuard.ts";

type Ctx = QueryCtx | MutationCtx;

/** Default recipients of paperwork alerts (alert routing only; access is checked with the permission helpers below). */
export const INBOX_ROLES = new Set(["corporate", "admin", "nursing", "clinical", "scheduling", "front_desk"]);
/** Default recipients of staff-file alerts. */
export const STAFF_FILE_ROLES = new Set(["corporate", "admin", "nursing", "scheduling"]);

export const canUseInbox = (ctx: Ctx, user: Doc<"users"> | null | undefined) => can(ctx, user, "scan_inbox", "edit");
/** Personnel files (I-9s, background checks) are limited to people who manage staff. */
export const canFileStaff = (ctx: Ctx, user: Doc<"users"> | null | undefined) => can(ctx, user, "personnel_files", "edit");
export const canRecordTraining = (ctx: Ctx, user: Doc<"users"> | null | undefined) => can(ctx, user, "training", "manage");
/** Resident immunization records are health information, kept to clinical staff and administrators. */
export const canRecordVaccines = (ctx: Ctx, user: Doc<"users"> | null | undefined) => can(ctx, user, "vaccines", "edit");

/** Staff paperwork stays hidden from roles that can't file it; training sheets also open to whoever records training. */
export const canOpenStaffScan = async (ctx: Ctx, user: Doc<"users">, isTraining: boolean) =>
  (await canFileStaff(ctx, user)) || (isTraining && (await canRecordTraining(ctx, user)));
