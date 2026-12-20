import { ConciergeBell, HeartHandshake } from "lucide-react";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import FieldsSection from "./fields-section.tsx";

type Lead = Doc<"leads">;

/** Front-desk and care details. Read-only until someone presses Edit on a card. */
export default function WelcomeInfoTab({ lead }: { lead: Lead }) {
  const chalkPreview = lead.chalkName || lead.preferredName || lead.firstName;
  return (
    <div className="space-y-4">
      <Card className="border-amber-200 bg-amber-50/60">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <ConciergeBell className="size-4" /> Chalk Sign Preview
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border border-amber-200 bg-background/60 py-4 text-center">
            <p className="mb-1 text-xs uppercase tracking-widest text-muted-foreground">Welcome</p>
            <p className="font-serif text-5xl font-bold tracking-wide">{chalkPreview}</p>
          </div>
          <p className="mt-2 text-center text-xs text-muted-foreground">
            This is how the front desk will spell the name on the welcome chalk board.
          </p>
        </CardContent>
      </Card>

      <FieldsSection
        lead={lead}
        sectionKey="welcome-front-desk"
        title="Welcome & front desk"
        icon={ConciergeBell}
        fields={[
          { key: "preferredName", label: "Preferred name (what they go by)", placeholder: lead.firstName },
          { key: "chalkName", label: "Chalk sign spelling (if different)", placeholder: lead.preferredName || lead.firstName },
          { key: "shirtSize", label: "Welcome shirt size", placeholder: "M" },
          { key: "hobbies", label: "Hobbies & interests (for Activities)", placeholder: "Reading, gardening, bingo..." },
        ]}
      />

      <FieldsSection
        lead={lead}
        sectionKey="welcome-care"
        title="Care & dining"
        icon={HeartHandshake}
        fields={[
          { key: "dietaryRestrictions", label: "Diet / texture (for Dining)", placeholder: "Low sodium, mechanical soft..." },
          { key: "allergies", label: "Allergies (CNA / Med Tech)", placeholder: "Penicillin, latex, or NKDA" },
          { key: "mobilityAids", label: "Mobility aids (CNA / Driver)", placeholder: "Walker, wheelchair..." },
          { key: "transportNeeds", label: "Transport needs (Driver)", placeholder: "Weekly doctor visits..." },
          { key: "primaryPhysician", label: "Primary physician (Nursing / Clinical)", placeholder: "Dr. Smith, (555) 555-1234" },
          { key: "insuranceInfo", label: "Insurance info (Billing)", placeholder: "Medicare #, private insurance..." },
        ]}
      />
    </div>
  );
}
