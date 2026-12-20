import { useStaffSession } from "@/lib/staff-session.ts";
import { useLogRecordView, useRecordAccessLog } from "@/hooks/use-record-access-log.ts";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "convex/react";
import { ArrowLeft, FileDown, UserX, XCircle } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import WaitlistBadge from "@/components/waitlist-badge.tsx";
import { generateMoveInPacket } from "@/lib/generate-move-in-packet.ts";
import { useFeatures } from "@/hooks/use-features.ts";
import { useCurrentUserCached } from "@/hooks/use-current-user-cached.ts";
import { cn } from "@/lib/utils.ts";
import { GROUPS, groupOf, resolveSection, sectionsInGroup, type SectionContext } from "./_lib/profile-sections.ts";
import { UnsavedChangesProvider } from "./_lib/unsaved-changes.tsx";
import { useUnsavedChanges } from "./_lib/unsaved-context.ts";
import SafetyHeader from "./_components/safety-header.tsx";
import ProfilePhoto from "./_components/profile-photo.tsx";
import SectionContent from "./_components/section-content.tsx";
import { STAGE_COLORS, stageLabel } from "./_lib/profile-labels.ts";
import { BreakGlassGate, EmergencyAccessBanner } from "./_components/break-glass.tsx";

function NotFoundState() {
  const navigate = useNavigate();
  return (
    <div className="p-6">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><UserX /></EmptyMedia>
          <EmptyTitle>Resident not found</EmptyTitle>
          <EmptyDescription>This record doesn't exist, or it belongs to a community you don't have access to.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button size="sm" onClick={() => navigate("/residents")} className="cursor-pointer">Back to residents</Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}

function ResidentProfile({ lead }: { lead: Doc<"leads"> }) {
  const logAccess = useRecordAccessLog();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { isOn } = useFeatures();
  const me = useCurrentUserCached();
  const users = useQuery(api.users.list);
  const safety = useQuery(api.residentSafety.forResident, { leadId: lead._id });
  const docs = useQuery(api.documents.listForLead, { leadId: lead._id });
  const signRequests = useQuery(api.signRequests.listForLead, { leadId: lead._id });
  const { confirmLeave } = useUnsavedChanges();

  const ctx: SectionContext = {
    stage: lead.stage,
    vaccinesOn: isOn("vaccines"),
    trustOn: isOn("trust_accounts"),
    canSeeAudit: me?.role === "admin" || me?.role === "corporate",
  };

  // The address bar is the source of truth, so Back/Forward and shared links open the same section
  const section = resolveSection(params.get("tab"), ctx);
  const group = groupOf(section);
  const subSections = sectionsInGroup(group, ctx);

  const open = async (tab: string) => {
    const next = resolveSection(tab, ctx);
    if (next === section) return;
    if (!(await confirmLeave())) return;
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (next === "overview") n.delete("tab");
      else n.set("tab", next);
      return n;
    });
    // The safety header stays pinned, so jumping to the top shows the new section's start
    document.getElementById("resident-scroll")?.scrollTo({ top: 0 });
  };

  const goBack = async () => {
    if (await confirmLeave()) navigate(-1);
  };

  const name = `${lead.firstName} ${lead.lastName}`;
  const badges = (
    <>
      <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STAGE_COLORS[lead.stage])}>{stageLabel(lead.stage)}</span>
      {lead.lostAt && <Badge variant="secondary" className="gap-1"><XCircle className="size-3" /> Lost</Badge>}
      {lead.stage !== "moved_in" && lead.stage !== "moved_out" && <WaitlistBadge leadId={lead._id} />}
    </>
  );

  return (
    <div className="h-full overflow-auto" id="resident-scroll">
      <SafetyHeader
        name={name}
        preferredName={lead.preferredName}
        room={safety === undefined ? lead.unitNumber ?? null : safety?.room ?? lead.unitNumber ?? null}
        photo={<ProfilePhoto leadId={lead._id} name={name} size="sm" />}
        summary={safety === undefined ? undefined : safety?.summary ?? null}
        leading={
          <Button variant="ghost" size="icon" onClick={goBack} className="shrink-0 cursor-pointer" aria-label="Back">
            <ArrowLeft className="size-4" />
          </Button>
        }
        badges={badges}
        actions={
          <Button
            variant="ghost"
            size="sm"
            className="cursor-pointer"
            onClick={() => {
              logAccess({ kind: "export", leadId: lead._id, what: "Move-in packet (PDF)" });
              void generateMoveInPacket({ lead, docs: docs ?? [], signRequests: signRequests ?? [] });
            }}
            title="Download move-in packet PDF"
            aria-label="Download move-in packet PDF"
          >
            <FileDown className="size-4" /> <span className="hidden sm:inline">Packet PDF</span>
          </Button>
        }
      />

      <div className="mx-auto max-w-6xl space-y-4 px-3 py-4 sm:px-6" id="profile-content">
        <Tabs value={group} onValueChange={(g) => void open(g)}>
          <TabsList className="h-auto w-full justify-start overflow-x-auto overflow-y-hidden max-md:flex-nowrap">
            {GROUPS.map((g) => (
              <TabsTrigger key={g.key} value={g.key} className="flex-none cursor-pointer px-3">{g.label}</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        {subSections.length > 1 && (
          <nav aria-label={`${GROUPS.find((g) => g.key === group)?.label} sections`} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
            {subSections.map((s) => (
              <button
                key={s.key}
                type="button"
                aria-current={s.key === section ? "page" : undefined}
                onClick={() => void open(s.key)}
                className={cn(
                  "min-h-8 shrink-0 cursor-pointer rounded-full border px-3 text-xs font-medium whitespace-nowrap transition-colors max-md:min-h-11",
                  s.key === section ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-accent",
                )}
              >
                {s.label}
              </button>
            ))}
          </nav>
        )}

        <SectionContent section={section} lead={lead} users={users} onOpen={(t) => void open(t)} />
      </div>
    </div>
  );
}

/** One resident's record. Reached at /residents/:id and the original /leads/:id. */
export default function LeadDetail() {
  const { id } = useParams<{ id: string }>();
  const sessionId = useStaffSession();
  // No session yet (sign-in still finishing): wait rather than ask, so the server never sees an unverified read
  const lead = useQuery(api.leads.get, id && sessionId ? { id, sessionId } : "skip");
  useLogRecordView(lead?._id);
  const access = useQuery(api.security.recordAccess, id ? { id } : "skip");

  if (lead === undefined || access === undefined) {
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (lead === null) return access.status === "restricted" && id ? <BreakGlassGate leadId={id} /> : <NotFoundState />;

  return (
    <UnsavedChangesProvider>
      {access.status === "full" && access.emergencyUntil && <EmergencyAccessBanner until={access.emergencyUntil} />}
      <ResidentProfile key={lead._id} lead={lead} />
    </UnsavedChangesProvider>
  );
}
