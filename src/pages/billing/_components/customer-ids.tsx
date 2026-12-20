import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { MAX_CUSTOMER_ID_LENGTH } from "@/convex/billingExportLogic.ts";
import ExternalIdList, { type LinkedResident } from "@/components/external-id-list.tsx";

export default function CustomerIds({ residents, locationId }: { residents: LinkedResident[]; locationId: Id<"locations"> }) {
  const save = useMutation(api.billingExport.setCustomerId);
  return (
    <ExternalIdList
      residents={residents}
      placeholder="Customer ID"
      maxLength={MAX_CUSTOMER_ID_LENGTH}
      onSave={(leadId, externalId) => save({ locationId, leadId, externalId })}
    />
  );
}
