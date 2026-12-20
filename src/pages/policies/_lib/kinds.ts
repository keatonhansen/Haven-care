import { POLICY_KINDS, type PolicyKind } from "@/convex/policyLogic.ts";

export { POLICY_KINDS };
export const labelOfKind = (k: PolicyKind) => POLICY_KINDS.find((x) => x.key === k)?.label ?? k;
