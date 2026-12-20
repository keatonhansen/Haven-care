import { lazy, Suspense } from "react";
import { useQuery } from "convex/react";
import { Contact, NotebookPen, User } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import type { SectionKey } from "../_lib/profile-sections.ts";
import FieldsSection from "./fields-section.tsx";
import ProfilePhoto from "./profile-photo.tsx";
import LeadScoreCard from "./lead-score-card.tsx";
import RelatedRecords from "./related-records.tsx";
import StageControls from "./stage-controls.tsx";
import ReferralAgencyCard from "./referral-agency-card.tsx";
import { ActivitySection, AuditSection, HandoffNotesSection, MovesSection } from "./history-sections.tsx";
import SensitiveIdentifiersCard from "./sensitive-identifiers-card.tsx";
import SectionErrorBoundary from "@/components/section-error-boundary.tsx";

// Sections load on demand so the resident record opens fast
const DocumentChecklist = lazy(() => import("./document-checklist.tsx"));
const ChartImportCard = lazy(() => import("./chart-import/chart-import-card.tsx"));
const SignHistory = lazy(() => import("./sign-history.tsx"));
const VoiceRecorder = lazy(() => import("./voice-recorder.tsx"));
const ServicesTab = lazy(() => import("./services-tab.tsx"));
const WelcomeInfoTab = lazy(() => import("./welcome-info-tab.tsx"));
const EcpExportTab = lazy(() => import("./ecp-export-tab.tsx"));
const BillingTab = lazy(() => import("./billing-tab.tsx"));
const TrustLedger = lazy(() => import("@/components/trust/trust-ledger.tsx"));
const AppointmentsTab = lazy(() => import("./appointments-tab.tsx"));
const MoveOutTab = lazy(() => import("./move-out-tab.tsx"));
const AssessmentsTab = lazy(() => import("./assessments-tab.tsx"));
const IncidentsTab = lazy(() => import("./incidents-tab.tsx"));
const FamilyAccessTab = lazy(() => import("./family-access-tab.tsx"));
const FamilyUpdatesTab = lazy(() => import("@/pages/family-portal/_components/family-updates-tab.tsx"));
const OnboardingTab = lazy(() => import("./onboarding-tab.tsx"));
const EmergencyContactsTab = lazy(() => import("./emergency-contacts-tab.tsx"));
const MedicalTab = lazy(() => import("./medical-tab.tsx"));
const InsuranceTab = lazy(() => import("./insurance-tab.tsx"));
const ResidentTasksTab = lazy(() => import("./tasks-tab.tsx"));
const ResidentDiningTab = lazy(() => import("../../../dining/_components/dining-print.tsx").then((m) => ({ default: m.ResidentDiningTab })));
const MedicationsTab = lazy(() => import("./medications-tab.tsx"));
const VitalsTab = lazy(() => import("./vitals-tab.tsx"));
const VaccinesTab = lazy(() => import("./vaccines-tab.tsx"));
const CarePlansTab = lazy(() => import("./care-plans-tab.tsx"));
const ServicePlanTab = lazy(() => import("./service-plan/service-plan-tab.tsx"));
const ClinicalNotesTab = lazy(() => import("./clinical-notes-tab.tsx"));
const BelongingsTab = lazy(() => import("./belongings/belongings-tab.tsx"));
const LifeStoryTab = lazy(() => import("./life-story/life-story-tab.tsx"));
const KnowMeGlance = lazy(() => import("./life-story/know-me-glance.tsx"));

function DiningSection({ leadId, lead }: { leadId: Id<"leads">; lead: Doc<"leads"> }) {
  const orders = useQuery(api.dining.getOrdersForResident, { leadId }) ?? [];
  return <ResidentDiningTab lead={lead} orders={orders} />;
}

function SectionLoading() {
  return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;
}

const isResident = (lead: Doc<"leads">) => lead.stage === "approved" || lead.stage === "moved_in" || lead.stage === "moved_out";
const isProspect = (lead: Doc<"leads">) => lead.stage !== "moved_in" && lead.stage !== "moved_out";

function Overview({ lead, users, onOpen }: { lead: Doc<"leads">; users: Doc<"users">[] | undefined; onOpen: (tab: string) => void }) {
  const name = `${lead.firstName} ${lead.lastName}`;
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        {isProspect(lead) && <StageControls lead={lead} />}
        <FieldsSection
          lead={lead}
          sectionKey="details"
          title="Resident details"
          icon={User}
          fields={[
            { key: "firstName", label: "First name", placeholder: "Jane" },
            { key: "lastName", label: "Last name", placeholder: "Smith" },
            { key: "dateOfBirth", label: "Date of birth", type: "date", sensitive: "dob" },
            { key: "phone", label: "Phone", type: "tel", placeholder: "(555) 555-5555" },
            { key: "email", label: "Email", type: "email", placeholder: "jane@example.com" },
            { key: "careLevel", label: "Care level", placeholder: "Memory Care" },
            { key: "unitNumber", label: "Unit number", placeholder: "101" },
            { key: "moveInDate", label: "Move-in date", type: "date" },
            { key: "address", label: "Address", placeholder: "123 Main St", wide: true },
          ]}
        />
      </div>
      <div className="space-y-4">
        <Card>
          <CardContent className="flex justify-center"><ProfilePhoto leadId={lead._id} name={name} editable /></CardContent>
        </Card>
        {lead.stage === "moved_in" && <RelatedRecords leadId={lead._id} onOpenTab={onOpen} />}
        <SensitiveIdentifiersCard lead={lead} />
        {isResident(lead) && (
          <Suspense fallback={null}>
            <KnowMeGlance leadId={lead._id} onOpen={() => onOpen("life_story")} />
          </Suspense>
        )}
        <LeadScoreCard lead={lead} users={users} />
        <ReferralAgencyCard lead={lead} />
      </div>
    </div>
  );
}

type Props = {
  section: SectionKey;
  lead: Doc<"leads">;
  users: Doc<"users">[] | undefined;
  /** Opens another section (accepts old tab names too) */
  onOpen: (tab: string) => void;
};

/** What each section shows. Every feature the old tabs had is here; only where it lives changed. */
export default function SectionContent(props: Props) {
  return (
    <SectionErrorBoundary resetKey={props.section}>
      <Suspense fallback={<SectionLoading />}>{renderSection(props)}</Suspense>
    </SectionErrorBoundary>
  );
}

function renderSection({ section, lead, users, onOpen }: Props) {
  const id = lead._id;
  const name = `${lead.firstName} ${lead.lastName}`;
  switch (section) {
      case "overview": return <Overview lead={lead} users={users} onOpen={onOpen} />;
      case "welcome": return <WelcomeInfoTab lead={lead} />;
      case "life_story": return <LifeStoryTab leadId={id} />;
      case "services": return <ServicesTab lead={lead} />;
      case "tasks": return <ResidentTasksTab leadId={id} />;
      case "onboarding": return <OnboardingTab leadId={id} />;
      case "belongings": return <BelongingsTab leadId={id} />;
      case "care_plans": return <CarePlansTab leadId={id} />;
      case "service_plan": return <ServicePlanTab leadId={id} />;
      case "medications": return <MedicationsTab lead={lead} />;
      case "medical": return <MedicalTab lead={lead} />;
      case "assessments": return <AssessmentsTab leadId={id} />;
      case "vitals": return <VitalsTab leadId={id} />;
      case "vaccines": return <VaccinesTab leadId={id} />;
      case "dining": return <DiningSection leadId={id} lead={lead} />;
      case "appointments": return <AppointmentsTab leadId={id} />;
      case "incidents": return <IncidentsTab leadId={id} />;
      case "poa":
        return (
          <FieldsSection
            lead={lead}
            sectionKey="poa"
            title="POA & responsible party"
            icon={Contact}
            fields={[
              { key: "poaName", label: "POA name", placeholder: "John Smith" },
              { key: "poaRelationship", label: "Relationship", placeholder: "Son" },
              { key: "poaPhone", label: "POA phone", type: "tel", placeholder: "(555) 555-5555" },
              { key: "poaEmail", label: "POA email", type: "email", placeholder: "john@example.com" },
              { key: "responsiblePartyName", label: "Responsible party", placeholder: "Mary Smith", heading: "Responsible party (if different from POA)" },
              { key: "responsiblePartyRelationship", label: "Relationship", placeholder: "Daughter" },
              { key: "responsiblePartyPhone", label: "Phone", type: "tel", placeholder: "(555) 555-5555" },
            ]}
          />
        );
      case "emergency": return <EmergencyContactsTab leadId={id} />;
      case "family":
        return (
          <Tabs defaultValue="access">
            <TabsList className="mb-2">
              <TabsTrigger value="access" className="cursor-pointer">Family access</TabsTrigger>
              <TabsTrigger value="updates" className="cursor-pointer">Family updates</TabsTrigger>
            </TabsList>
            <TabsContent value="access"><FamilyAccessTab leadId={id} /></TabsContent>
            <TabsContent value="updates"><FamilyUpdatesTab leadId={id} /></TabsContent>
          </Tabs>
        );
      case "insurance": return <InsuranceTab lead={lead} />;
      case "billing": return <BillingTab leadId={id} residentName={name} locationId={lead.locationId} />;
      case "trust": return <TrustLedger leadId={id} residentName={name} />;
      case "documents":
        return (
          <div className="space-y-4">
            <ChartImportCard leadId={id} residentName={name} />
            <DocumentChecklist leadId={id} lead={lead} />
          </div>
        );
      case "signatures": return <SignHistory leadId={id} />;
      case "recordings": return <VoiceRecorder leadId={id} />;
      case "ecp": return <EcpExportTab leadId={id} />;
      case "notes":
        return (
          <div className="space-y-4">
            <FieldsSection
              lead={lead}
              sectionKey="notes"
              title="Notes"
              icon={NotebookPen}
              emptyText="No notes yet."
              fields={[{ key: "notes", label: "General notes", type: "textarea", placeholder: "Add notes about this resident..." }]}
            />
            <HandoffNotesSection leadId={id} />
            <ActivitySection lead={lead} />
          </div>
        );
      case "clinical_notes": return <ClinicalNotesTab leadId={id} />;
      case "moves": return <MovesSection leadId={id} />;
      case "move_out":
        return (
          <MoveOutTab
            leadId={id}
            onOpenBelongings={() => onOpen("belongings")}
            poaName={lead.poaName ? `${lead.poaName}${lead.poaRelationship ? ` (${lead.poaRelationship})` : ""}` : ""}
          />
        );
      case "audit": return <AuditSection leadId={id} />;
  }
}
