import { Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { lazyPage } from "@/lib/lazy-page.ts";
import PageLoading from "@/components/page-loading.tsx";
import { useServiceWorker } from "@/hooks/use-service-worker.ts";
import { usePreloadPages } from "@/hooks/use-preload-pages.ts";
import { DefaultProviders } from "./components/providers/default.tsx";
import AuthCallback from "./pages/auth/Callback.tsx";
import SignInPage from "./pages/auth/SignIn.tsx";
import NotFound from "./pages/NotFound.tsx";
import AppLayout from "./pages/layout.tsx";
// Pages that work without internet; preloaded so they open offline
const OFFLINE_PAGES = {
  medications: () => import("./pages/medications/page.tsx"),
  care_charting: () => import("./pages/care-charting/page.tsx"),
  transportation: () => import("./pages/transportation/page.tsx"),
};
const Index = lazyPage(() => import("./pages/Index.tsx"));
const Pipeline = lazyPage(() => import("./pages/pipeline/page.tsx"));
const LeadDetail = lazyPage(() => import("./pages/leads/[id]/page.tsx"));
const Residents = lazyPage(() => import("./pages/residents/page.tsx"));
const Settings = lazyPage(() => import("./pages/settings/page.tsx"));
const PermissionsPage = lazyPage(() => import("./pages/settings/permissions/page.tsx"));
const IntegrationsPage = lazyPage(() => import("./pages/settings/integrations/page.tsx"));
const ImprovementResearchPage = lazyPage(() => import("./pages/improvement-research/page.tsx"));
const RegulationWatchPage = lazyPage(() => import("./pages/regulation-watch/page.tsx"));
const DietaryAdvisorPage = lazyPage(() => import("./pages/dietary-advisor/page.tsx"));
const ResidentChecksPage = lazyPage(() => import("./pages/resident-checks/page.tsx"));
const MaintenanceSupervisorPage = lazyPage(() => import("./pages/maintenance-supervisor/page.tsx"));
const SurveyorResearchPage = lazyPage(() => import("./pages/surveyor-research/page.tsx"));
const FutureTellerPage = lazyPage(() => import("./pages/future-teller/page.tsx"));
const HrAssistantPage = lazyPage(() => import("./pages/hr-assistant/page.tsx"));
const SocialMediaPage = lazyPage(() => import("./pages/social-media/page.tsx"));
const SignPage = lazyPage(() => import("./pages/sign/page.tsx"));
const WorkOrders = lazyPage(() => import("./pages/work-orders/page.tsx"));
const FrontDesk = lazyPage(() => import("./pages/front-desk/page.tsx"));
const EcpExportPage = lazyPage(() => import("./pages/ecp/page.tsx"));
const AnalyticsPage = lazyPage(() => import("./pages/analytics/page.tsx"));
const BillingPage = lazyPage(() => import("./pages/billing/page.tsx"));
const CalendarPage = lazyPage(() => import("./pages/calendar/page.tsx"));
const MoveOutPage = lazyPage(() => import("./pages/move-out/page.tsx"));
const MessagingPage = lazyPage(() => import("./pages/messages/page.tsx"));
const DocumentsOverviewPage = lazyPage(() => import("./pages/documents/page.tsx"));
const CensusPage = lazyPage(() => import("./pages/census/page.tsx"));
const IncidentsPage = lazyPage(() => import("./pages/incidents/page.tsx"));
const InfectionControlPage = lazyPage(() => import("./pages/infection-control/page.tsx"));
const HospitalStaysPage = lazyPage(() => import("./pages/hospital-stays/page.tsx"));
const QualityAssurancePage = lazyPage(() => import("./pages/quality-assurance/page.tsx"));
const AnnouncementsPage = lazyPage(() => import("./pages/announcements/page.tsx"));
const FamilyPortalPage = lazyPage(() => import("./pages/family-portal/page.tsx"));
const VisitPage = lazyPage(() => import("./pages/visit/page.tsx"));
const FamilyFeedbackPage = lazyPage(() => import("./pages/family-feedback/page.tsx"));
const CampaignsPage = lazyPage(() => import("./pages/campaigns/page.tsx"));
const PlacementAgenciesPage = lazyPage(() => import("./pages/placement-agencies/page.tsx"));
const CarePartnersPage = lazyPage(() => import("./pages/care-partners/page.tsx"));
const LostLeadsPage = lazyPage(() => import("./pages/lost-leads/page.tsx"));
const AuditLogPage = lazyPage(() => import("./pages/audit-log/page.tsx"));
const OnboardingOverviewPage = lazyPage(() => import("./pages/onboarding/page.tsx"));
const StaffDirectoryPage = lazyPage(() => import("./pages/staff/page.tsx"));
const TasksPage = lazyPage(() => import("./pages/tasks/page.tsx"));
const NotificationsPage = lazyPage(() => import("./pages/notifications/page.tsx"));
const FormsPage = lazyPage(() => import("./pages/forms/page.tsx"));
const ReportsPage = lazyPage(() => import("./pages/reports/page.tsx"));
const FamilyMessagingPage = lazyPage(() => import("./pages/family-messaging/page.tsx"));
const ActivitiesCalendarPage = lazyPage(() => import("./pages/activities/page.tsx"));
const CompliancePage = lazyPage(() => import("./pages/compliance/page.tsx"));
const SchedulingPage = lazyPage(() => import("./pages/scheduling/page.tsx"));
const RaiseTrackerPage = lazyPage(() => import("./pages/raise-tracker/page.tsx"));
const DiningPage = lazyPage(() => import("./pages/dining/page.tsx"));
const MedicationPassPage = lazyPage(OFFLINE_PAGES.medications);
const MoveInWorkflowPage = lazyPage(() => import("./pages/move-in-workflow/page.tsx"));
const VendorsPage = lazyPage(() => import("./pages/vendors/page.tsx"));
const HRPage = lazyPage(() => import("./pages/hr/page.tsx"));
const ClinicalDashboardPage = lazyPage(() => import("./pages/clinical/page.tsx"));
const PharmacyOrdersPage = lazyPage(() => import("./pages/pharmacy-orders/page.tsx"));
const MedSafetyPage = lazyPage(() => import("./pages/med-safety/page.tsx"));
const SalesInsightsPage = lazyPage(() => import("./pages/sales-insights/page.tsx"));
const SurveyReportsPage = lazyPage(() => import("./pages/survey-reports/page.tsx"));
const PhysicianPortalPage = lazyPage(() => import("./pages/physician/page.tsx"));
const DataHealthPage = lazyPage(() => import("./pages/data-health/page.tsx"));
const TransportationPage = lazyPage(OFFLINE_PAGES.transportation);
const HousekeepingPage = lazyPage(() => import("./pages/housekeeping/page.tsx"));
const SuppliesPage = lazyPage(() => import("./pages/supplies/page.tsx"));
const BuildingSafetyPage = lazyPage(() => import("./pages/building-safety/page.tsx"));
const MaintenanceSchedulePage = lazyPage(() => import("./pages/maintenance-schedule/page.tsx"));
const MaintenanceOverviewPage = lazyPage(() => import("./pages/maintenance/page.tsx"));
const PestControlPage = lazyPage(() => import("./pages/pest-control/page.tsx"));
const VehiclesPage = lazyPage(() => import("./pages/vehicles/page.tsx"));
const MaintenanceBudgetPage = lazyPage(() => import("./pages/maintenance-budget/page.tsx"));
const TurnoverPage = lazyPage(() => import("./pages/turnover/page.tsx"));
const VisitorsPage = lazyPage(() => import("./pages/visitors/page.tsx"));
const VisitorKioskPage = lazyPage(() => import("./pages/visitors/kiosk/page.tsx"));
const PackagesPage = lazyPage(() => import("./pages/packages/page.tsx"));
const ResidentCouncilPage = lazyPage(() => import("./pages/resident-council/page.tsx"));
const CouncilMeetingPage = lazyPage(() => import("./pages/resident-council/[id]/page.tsx"));
const VolunteersPage = lazyPage(() => import("./pages/volunteers/page.tsx"));
const VolunteerDetailPage = lazyPage(() => import("./pages/volunteers/[id]/page.tsx"));
const VolunteerSignupPage = lazyPage(() => import("./pages/volunteer/page.tsx"));
const ScanInboxPage = lazyPage(() => import("./pages/scan-inbox/page.tsx"));
const VaccineTrackerPage = lazyPage(() => import("./pages/vaccines/page.tsx"));
const CodeStatusPage = lazyPage(() => import("./pages/code-status/page.tsx"));
const LabsPage = lazyPage(() => import("./pages/labs/page.tsx"));
const EvacuationRosterPage = lazyPage(() => import("./pages/evacuation-roster/page.tsx"));
const RecognitionPage = lazyPage(() => import("./pages/recognition/page.tsx"));
const OutsideAppointmentsPage = lazyPage(() => import("./pages/outside-appointments/page.tsx"));
const CallLightsPage = lazyPage(() => import("./pages/call-lights/page.tsx"));
const TrustAccountsPage = lazyPage(() => import("./pages/trust-accounts/page.tsx"));
const TimeClockPage = lazyPage(() => import("./pages/time-clock/page.tsx"));
const TrainingPage = lazyPage(() => import("./pages/training/page.tsx"));
const CareChartingPage = lazyPage(OFFLINE_PAGES.care_charting);
const ShiftHandoffPage = lazyPage(() => import("./pages/shift-handoff/page.tsx"));
const AssistantPage = lazyPage(() => import("./pages/assistant/page.tsx"));
const CustomerServicePage = lazyPage(() => import("./pages/customer-service/page.tsx"));
const BillingHelpPage = lazyPage(() => import("./pages/billing-help/page.tsx"));
const TechSupportPage = lazyPage(() => import("./pages/tech-support/page.tsx"));
const WalkthroughsPage = lazyPage(() => import("./pages/walkthroughs/page.tsx"));
const AssetsPage = lazyPage(() => import("./pages/assets/page.tsx"));
const LeadershipPage = lazyPage(() => import("./pages/leadership/page.tsx"));
const PoliciesPage = lazyPage(() => import("./pages/policies/page.tsx"));
const PolicyPage = lazyPage(() => import("./pages/policies/[id]/page.tsx"));
const AssetDetailPage = lazyPage(() => import("./pages/assets/[id]/page.tsx"));

export default function App() {
  useServiceWorker();
  usePreloadPages(Object.values(OFFLINE_PAGES));
  return (
    <DefaultProviders>
      <BrowserRouter>
        <Suspense fallback={<PageLoading />}>
          <Routes>
          <Route path="/auth/callback" element={<AuthCallback />} />
          <Route path="/sign-in" element={<SignInPage />} />
          <Route path="/sign/:token" element={<SignPage />} />
          <Route path="/physician/:token" element={<PhysicianPortalPage />} />
          <Route path="/family-portal" element={<FamilyPortalPage />} />
          <Route path="/visit" element={<VisitPage />} />
          <Route path="/visit/:slug" element={<VisitPage />} />
          <Route path="/visitors/kiosk" element={<VisitorKioskPage />} />
          <Route path="/volunteer" element={<VolunteerSignupPage />} />
          <Route path="/volunteer/:slug" element={<VolunteerSignupPage />} />
          <Route element={<AppLayout />}>
            <Route path="/" element={<Index />} />
            <Route path="/visitors" element={<VisitorsPage />} />
            <Route path="/packages" element={<PackagesPage />} />
            <Route path="/resident-council" element={<ResidentCouncilPage />} />
            <Route path="/resident-council/:id" element={<CouncilMeetingPage />} />
            <Route path="/volunteers" element={<VolunteersPage />} />
            <Route path="/volunteers/:id" element={<VolunteerDetailPage />} />
            <Route path="/code-status" element={<CodeStatusPage />} />
            <Route path="/labs" element={<LabsPage />} />
            <Route path="/evacuation-roster" element={<EvacuationRosterPage />} />
            <Route path="/recognition" element={<RecognitionPage />} />
            <Route path="/outside-appointments" element={<OutsideAppointmentsPage />} />
            <Route path="/assistant" element={<AssistantPage />} />
            <Route path="/customer-service" element={<CustomerServicePage />} />
            <Route path="/billing-help" element={<BillingHelpPage />} />
            <Route path="/tech-support" element={<TechSupportPage />} />
            <Route path="/call-lights" element={<CallLightsPage />} />
            <Route path="/pipeline" element={<Pipeline />} />
            <Route path="/campaigns" element={<CampaignsPage />} />
            <Route path="/placement-agencies" element={<PlacementAgenciesPage />} />
            <Route path="/care-partners" element={<CarePartnersPage />} />
            <Route path="/lost-leads" element={<LostLeadsPage />} />
            <Route path="/leads/:id" element={<LeadDetail />} />
            {/* Same page as /leads/:id; residents are still stored as leads */}
            <Route path="/residents/:id" element={<LeadDetail />} />
            <Route path="/residents" element={<Residents />} />
            <Route path="/work-orders" element={<WorkOrders />} />
            <Route path="/front-desk" element={<FrontDesk />} />
            <Route path="/ecp-export" element={<EcpExportPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/billing" element={<BillingPage />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/move-out" element={<MoveOutPage />} />
            <Route path="/messages" element={<MessagingPage />} />
            <Route path="/documents" element={<DocumentsOverviewPage />} />
            <Route path="/census" element={<CensusPage />} />
            <Route path="/incidents" element={<IncidentsPage />} />
            <Route path="/infection-control" element={<InfectionControlPage />} />
            <Route path="/hospital-stays" element={<HospitalStaysPage />} />
            <Route path="/quality-assurance" element={<QualityAssurancePage />} />
            <Route path="/announcements" element={<AnnouncementsPage />} />
            <Route path="/audit-log" element={<AuditLogPage />} />
            <Route path="/onboarding" element={<OnboardingOverviewPage />} />
            <Route path="/staff" element={<StaffDirectoryPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/forms" element={<FormsPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/settings/permissions" element={<PermissionsPage />} />
            <Route path="/settings/integrations" element={<IntegrationsPage />} />
            <Route path="/improvement-research" element={<ImprovementResearchPage />} />
            <Route path="/regulation-watch" element={<RegulationWatchPage />} />
            <Route path="/dietary-advisor" element={<DietaryAdvisorPage />} />
            <Route path="/resident-checks" element={<ResidentChecksPage />} />
            <Route path="/maintenance-supervisor" element={<MaintenanceSupervisorPage />} />
            <Route path="/hr-assistant" element={<HrAssistantPage />} />
            <Route path="/social-media" element={<SocialMediaPage />} />
            <Route path="/surveyor-research" element={<SurveyorResearchPage />} />
            <Route path="/future-teller" element={<FutureTellerPage />} />
            <Route path="/family-messaging" element={<FamilyMessagingPage />} />
            <Route path="/family-feedback" element={<FamilyFeedbackPage />} />
            <Route path="/activities" element={<ActivitiesCalendarPage />} />
            <Route path="/compliance" element={<CompliancePage />} />
            <Route path="/scheduling" element={<SchedulingPage />} />
            <Route path="/raise-tracker" element={<RaiseTrackerPage />} />
            <Route path="/dining" element={<DiningPage />} />
            <Route path="/medications" element={<MedicationPassPage />} />
            <Route path="/pharmacy-orders" element={<PharmacyOrdersPage />} />
            <Route path="/med-safety" element={<MedSafetyPage />} />
            <Route path="/sales-insights" element={<SalesInsightsPage />} />
            <Route path="/survey-reports" element={<SurveyReportsPage />} />
            <Route path="/data-health" element={<DataHealthPage />} />
            <Route path="/transportation" element={<TransportationPage />} />
            <Route path="/housekeeping" element={<HousekeepingPage />} />
            <Route path="/supplies" element={<SuppliesPage />} />
            <Route path="/building-safety" element={<BuildingSafetyPage />} />
            <Route path="/walkthroughs" element={<WalkthroughsPage />} />
            <Route path="/assets" element={<AssetsPage />} />
            <Route path="/leadership" element={<LeadershipPage />} />
            <Route path="/policies" element={<PoliciesPage />} />
            <Route path="/policies/:id" element={<PolicyPage />} />
            <Route path="/assets/:id" element={<AssetDetailPage />} />
            <Route path="/maintenance-schedule" element={<MaintenanceSchedulePage />} />
            <Route path="/maintenance" element={<MaintenanceOverviewPage />} />
            <Route path="/pest-control" element={<PestControlPage />} />
            <Route path="/vehicles" element={<VehiclesPage />} />
            <Route path="/maintenance-budget" element={<MaintenanceBudgetPage />} />
            <Route path="/turnover" element={<TurnoverPage />} />
            <Route path="/scan-inbox" element={<ScanInboxPage />} />
            <Route path="/vaccines" element={<VaccineTrackerPage />} />
            <Route path="/trust-accounts" element={<TrustAccountsPage />} />
            <Route path="/time-clock" element={<TimeClockPage />} />
            <Route path="/training" element={<TrainingPage />} />
            <Route path="/care-charting" element={<CareChartingPage />} />
            <Route path="/shift-handoff" element={<ShiftHandoffPage />} />
            <Route path="/clinical" element={<ClinicalDashboardPage />} />
            <Route path="/move-in-workflow" element={<MoveInWorkflowPage />} />
            <Route path="/vendors" element={<VendorsPage />} />
            <Route path="/hr" element={<HRPage />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
      </BrowserRouter>
    </DefaultProviders>
  );
}
