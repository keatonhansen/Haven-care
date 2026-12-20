import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { Authenticated, Unauthenticated, AuthLoading } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.js";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog.tsx";
import {
  Building2,
  CalendarDays,
  FileText,
  Megaphone,
  User,
  Heart,
  CheckCircle2,
  Clock,
  XCircle,
  MessageSquare,
  Activity,
  Star,
  Bell,
  Info,
  CalendarClock,
  Users,
  ClipboardList,
  Target,
  ThumbsUp,
} from "lucide-react";
import FamilyMessagingTab from "./_components/family-messaging-tab.tsx";
import FamilyRides from "./_components/family-rides.tsx";
import FamilyStatement from "./_components/family-statement.tsx";
import FamilyLifeStory from "./_components/family-life-story.tsx";
import FamilyWeeklySummary from "./_components/family-weekly-summary.tsx";
import { useSearchParams } from "react-router-dom";
import { format } from "date-fns";
import { motion } from "motion/react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth.ts";

// ─── Category display ─────────────────────────────────────────────────────────

const CATEGORY_CONFIG = {
  general:   { label: "General",   Icon: Info,     color: "bg-blue-100 text-blue-700"   },
  health:    { label: "Health",    Icon: Heart,    color: "bg-red-100 text-red-700"     },
  activity:  { label: "Activity",  Icon: Activity, color: "bg-green-100 text-green-800" },
  milestone: { label: "Milestone", Icon: Star,     color: "bg-yellow-100 text-yellow-700" },
  reminder:  { label: "Reminder",  Icon: Bell,     color: "bg-purple-100 text-purple-700" },
} as const;

type Category = keyof typeof CATEGORY_CONFIG;

// ─── Doc status badge ─────────────────────────────────────────────────────────

function DocStatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
    signed:      { label: "Signed",           variant: "default"   },
    received:    { label: "Received",         variant: "default"   },
    sent:        { label: "Pending Signature", variant: "secondary" },
    not_started: { label: "Not Started",      variant: "outline"   },
    na:          { label: "N/A",              variant: "outline"   },
  };
  const s = map[status] ?? { label: status, variant: "outline" as const };
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

// ─── Stage badge ──────────────────────────────────────────────────────────────

function StageBadge({ stage }: { stage: string }) {
  const colors: Record<string, string> = {
    inquiry:    "bg-slate-100 text-slate-700",
    tour:       "bg-blue-100 text-blue-700",
    application:"bg-yellow-100 text-yellow-700",
    approved:   "bg-purple-100 text-purple-700",
    moved_in:   "bg-green-100 text-green-800",
    moved_out:  "bg-gray-100 text-gray-600",
  };
  const labels: Record<string, string> = {
    inquiry: "Inquiry", tour: "Tour Scheduled", application: "Application",
    approved: "Approved", moved_in: "Resident", moved_out: "Moved Out",
  };
  return (
    <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${colors[stage] ?? "bg-muted text-muted-foreground"}`}>
      {labels[stage] ?? stage}
    </span>
  );
}

// ─── Family Updates feed (family view) ───────────────────────────────────────

function FamilyUpdatesFeed({ leadId }: { leadId: Id<"leads"> }) {
  const updates = useQuery(api.familyPortal.familyGetUpdates, { leadId });

  if (updates === undefined) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
      </div>
    );
  }

  if (updates.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <MessageSquare className="w-8 h-8 mx-auto mb-2 opacity-30" />
        <p className="text-sm">No updates yet.</p>
        <p className="text-xs mt-1">Staff will post updates here when there&apos;s something to share.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {updates.map((u) => {
        const cfg = CATEGORY_CONFIG[u.category as Category] ?? CATEGORY_CONFIG.general;
        const CatIcon = cfg.Icon;
        return (
          <motion.div
            key={u._id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex gap-3 p-4 rounded-xl border bg-card"
          >
            <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${cfg.color}`}>
              <CatIcon className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${cfg.color}`}>{cfg.label}</span>
              </div>
              <p className="text-sm leading-relaxed">{u.content}</p>
              {u.photoUrl && (
                <img
                  src={u.photoUrl}
                  alt="Update photo"
                  className="mt-3 w-full max-h-64 object-cover rounded-lg border"
                />
              )}
              <p className="text-xs text-muted-foreground mt-2">
                {u.posterName} · {format(new Date(u._creationTime), "MMMM d, yyyy · h:mm a")}
              </p>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}

// ─── Care plan summary (family view) ─────────────────────────────────────────

const CARE_CATEGORY_LABELS: Record<string, string> = {
  mobility: "Mobility",
  nutrition: "Nutrition",
  cognitive: "Cognitive",
  social: "Social",
  safety: "Safety",
  personal_care: "Personal Care",
  pain: "Pain Management",
  other: "Other",
};

function CarePlanSummary({ leadId }: { leadId: Id<"leads"> }) {
  const plans = useQuery(api.familyPortal.familyGetCarePlanSummary, { leadId });

  if (plans === undefined) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
      </div>
    );
  }

  if (plans.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <ClipboardList className="w-8 h-8 mx-auto mb-2 opacity-30" />
        <p className="text-sm">No active care plan goals to show right now.</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {plans.map((p, i) => (
        <div key={i} className="flex items-start gap-3 p-3 rounded-lg border bg-card">
          <div className="rounded-lg bg-primary/10 p-2 shrink-0">
            <Target className="w-4 h-4 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <Badge variant="secondary" className="text-xs mb-1">
              {CARE_CATEGORY_LABELS[p.category] ?? p.category}
            </Badge>
            <p className="text-sm">{p.goal}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Satisfaction survey ─────────────────────────────────────────────────────

function SatisfactionSurveyDialog({ leadId, onClose }: { leadId: Id<"leads">; onClose: () => void }) {
  const submitFeedback = useMutation(api.familyPortal.submitFamilyFeedback);
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (rating === 0) {
      toast.error("Please select a star rating");
      return;
    }
    setSubmitting(true);
    try {
      await submitFeedback({ leadId, rating, comment: comment.trim() || undefined });
      toast.success("Thank you for your feedback!");
      onClose();
    } catch {
      toast.error("Failed to submit feedback");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Share Your Feedback</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <p className="text-sm text-muted-foreground">
            How satisfied are you with the care your loved one is receiving?
          </p>
          <div className="flex items-center justify-center gap-1">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                className="cursor-pointer p-1"
                onMouseEnter={() => setHoverRating(star)}
                onMouseLeave={() => setHoverRating(0)}
                onClick={() => setRating(star)}
              >
                <Star
                  className={`w-8 h-8 ${
                    star <= (hoverRating || rating)
                      ? "fill-yellow-400 text-yellow-700"
                      : "text-muted-foreground"
                  }`}
                />
              </button>
            ))}
          </div>
          <Textarea
            rows={3}
            placeholder="Tell us more (optional)..."
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? "Submitting..." : "Submit Feedback"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Upcoming events ──────────────────────────────────────────────────────────

function UpcomingEvents({ leadId }: { leadId: Id<"leads"> }) {
  const events = useQuery(api.familyPortal.familyGetUpcomingEvents, { leadId });

  if (events === undefined) return <Skeleton className="h-24 w-full" />;
  if (events.length === 0) {
    return (
      <div className="text-center py-6 text-muted-foreground text-sm">
        <CalendarClock className="w-6 h-6 mx-auto mb-1.5 opacity-30" />
        No upcoming events
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {events.slice(0, 5).map((e) => (
        <div key={e._id} className="flex items-start gap-3 p-3 rounded-lg border bg-card">
          <div className="rounded-lg bg-primary/10 p-2 shrink-0">
            <CalendarDays className="w-4 h-4 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-medium text-sm">{e.title}</p>
            <p className="text-xs text-muted-foreground">
              {format(new Date(e.startTime), "EEEE, MMMM d · h:mm a")}
            </p>
            {e.location && <p className="text-xs text-muted-foreground">{e.location}</p>}
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Resident photo ───────────────────────────────────────────────────────────

function ResidentPhoto({ leadId }: { leadId: Id<"leads"> }) {
  const photoUrl = useQuery(api.familyPortal.familyGetResidentPhoto, { leadId });
  if (!photoUrl) return null;
  return (
    <img
      src={photoUrl}
      alt="Resident photo"
      className="w-20 h-20 rounded-full object-cover border-4 border-background shadow-md"
    />
  );
}

// ─── Resident card (tabbed) ───────────────────────────────────────────────────

function ResidentCard({
  leadId,
  accessLevel,
  resident,
}: {
  leadId: Id<"leads">;
  accessLevel: "view" | "view_documents";
  resident: {
    firstName: string; lastName: string; unitNumber?: string; stage: string;
    careLevel?: string; moveInDate?: string; dietaryRestrictions?: string;
    allergies?: string; primaryPhysician?: string; dateOfBirth?: string;
  };
}) {
  const appointments = useQuery(api.familyPortal.residentAppointments, { leadId });
  const documents = useQuery(
    api.familyPortal.residentDocuments,
    accessLevel === "view_documents" ? { leadId } : "skip"
  );
  const canBill = useQuery(api.familyPayments.hasBillingAccess, { leadId });
  const [searchParams] = useSearchParams();
  const backFromCheckout = searchParams.get("paid") === "1";
  const [showSurvey, setShowSurvey] = useState(false);

  return (
    <div className="space-y-6">
      {/* Resident header */}
      <div className="flex items-start gap-4">
        <ResidentPhoto leadId={leadId} />
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <h2 className="text-xl font-bold">{resident.firstName} {resident.lastName}</h2>
            <Button size="sm" variant="secondary" className="gap-1.5" onClick={() => setShowSurvey(true)}>
              <ThumbsUp className="w-3.5 h-3.5" /> Share Feedback
            </Button>
          </div>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <StageBadge stage={resident.stage} />
            {resident.unitNumber && (
              <span className="text-sm text-muted-foreground">Room {resident.unitNumber}</span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 mt-3">
            {resident.careLevel && (
              <div className="text-sm">
                <span className="text-muted-foreground">Care Level: </span>
                <span className="font-medium">{resident.careLevel}</span>
              </div>
            )}
            {resident.moveInDate && (
              <div className="text-sm">
                <span className="text-muted-foreground">Move-In: </span>
                <span className="font-medium">{format(new Date(resident.moveInDate), "MMM d, yyyy")}</span>
              </div>
            )}
            {resident.primaryPhysician && (
              <div className="text-sm">
                <span className="text-muted-foreground">Physician: </span>
                <span className="font-medium">{resident.primaryPhysician}</span>
              </div>
            )}
            {resident.dietaryRestrictions && (
              <div className="text-sm">
                <span className="text-muted-foreground">Diet: </span>
                <span className="font-medium">{resident.dietaryRestrictions}</span>
              </div>
            )}
            {resident.allergies && (
              <div className="text-sm">
                <span className="text-muted-foreground">Allergies: </span>
                <span className="font-medium">{resident.allergies}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <Tabs defaultValue={backFromCheckout && canBill ? "statement" : "updates"} key={backFromCheckout && canBill ? "pay" : "main"}>
        <TabsList className="w-full justify-start overflow-x-auto overflow-y-hidden">
          <TabsTrigger value="updates">Updates</TabsTrigger>
          {canBill && <TabsTrigger value="statement">Statement</TabsTrigger>}
          <TabsTrigger value="care-plan">Care Plan</TabsTrigger>
          <TabsTrigger value="life-story">Life Story</TabsTrigger>
          <TabsTrigger value="events">Events</TabsTrigger>
          <TabsTrigger value="appointments">Appointments</TabsTrigger>
          {accessLevel === "view_documents" && <TabsTrigger value="documents">Documents</TabsTrigger>}
          <TabsTrigger value="messages">
            <MessageSquare className="w-3.5 h-3.5 mr-1" />Messages
          </TabsTrigger>
        </TabsList>

        {/* Updates tab */}
        <TabsContent value="updates" className="mt-4 space-y-4">
          <FamilyWeeklySummary leadId={leadId} firstName={resident.firstName} />
          <div className="flex items-center gap-2 mb-3">
            <p className="text-sm text-muted-foreground">
              Staff posts updates here when there&apos;s something to share about {resident.firstName}.
            </p>
          </div>
          <FamilyUpdatesFeed leadId={leadId} />
        </TabsContent>

        {/* Statement tab: only for family the billing office has enabled */}
        {canBill && (
          <TabsContent value="statement" className="mt-4">
            <FamilyStatement leadId={leadId} />
          </TabsContent>
        )}

        {/* Care plan tab */}
        <TabsContent value="care-plan" className="mt-4">
          <p className="text-sm text-muted-foreground mb-3">
            Current care goals our team is working on with {resident.firstName}.
          </p>
          <CarePlanSummary leadId={leadId} />
        </TabsContent>

        <TabsContent value="life-story" className="mt-4">
          <FamilyLifeStory leadId={leadId} firstName={resident.firstName} />
        </TabsContent>

        {/* Upcoming events tab */}
        <TabsContent value="events" className="mt-4">
          <p className="text-sm text-muted-foreground mb-3">Upcoming activities and events at The Abbington.</p>
          <UpcomingEvents leadId={leadId} />
        </TabsContent>

        {/* Appointments tab */}
        <TabsContent value="appointments" className="mt-4 space-y-4">
          <FamilyRides leadId={leadId} />
          {appointments === undefined ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
            </div>
          ) : appointments.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <CalendarDays className="w-8 h-8 mx-auto mb-2 opacity-40" />
              <p className="text-sm">No upcoming appointments</p>
            </div>
          ) : (
            <div className="space-y-3">
              {appointments.map((apt) => (
                <Card key={apt._id}>
                  <CardContent className="pt-4 pb-4 flex items-start gap-3">
                    <div className="rounded-full bg-primary/10 p-2">
                      <CalendarDays className="w-4 h-4 text-primary" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm">{apt.title}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {format(new Date(apt.startTime), "EEEE, MMMM d · h:mm a")}
                      </p>
                      {apt.location && <p className="text-xs text-muted-foreground">{apt.location}</p>}
                    </div>
                    <Badge variant={apt.status === "scheduled" ? "default" : "secondary"} className="shrink-0">
                      {apt.status}
                    </Badge>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Documents tab */}
        {accessLevel === "view_documents" && (
          <TabsContent value="documents" className="mt-4">
            {documents === undefined ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
              </div>
            ) : documents.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <FileText className="w-8 h-8 mx-auto mb-2 opacity-40" />
                <p className="text-sm">No documents yet</p>
              </div>
            ) : (
              <div className="space-y-2">
                {documents.map((doc) => (
                  <div key={doc._id} className="flex items-center justify-between p-3 rounded-lg border bg-card">
                    <div className="flex items-center gap-2">
                      {doc.status === "signed" || doc.status === "received" ? (
                        <CheckCircle2 className="w-4 h-4 text-green-700" />
                      ) : doc.status === "sent" ? (
                        <Clock className="w-4 h-4 text-amber-700" />
                      ) : doc.status === "na" ? (
                        <XCircle className="w-4 h-4 text-muted-foreground" />
                      ) : (
                        <FileText className="w-4 h-4 text-muted-foreground" />
                      )}
                      <span className="text-sm">
                        {doc.docType.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
                      </span>
                    </div>
                    <DocStatusBadge status={doc.status} />
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
        )}

        {/* Messages tab */}
        <TabsContent value="messages" className="mt-4">
          <FamilyMessagingTab leadId={leadId} />
        </TabsContent>
      </Tabs>

      {showSurvey && <SatisfactionSurveyDialog leadId={leadId} onClose={() => setShowSurvey(false)} />}
    </div>
  );
}

// ─── Announcements panel ──────────────────────────────────────────────────────

function AnnouncementsPanel() {
  const announcements = useQuery(api.familyPortal.familyAnnouncements, {});
  if (!announcements) return <Skeleton className="h-32 w-full" />;
  if (announcements.length === 0) return (
    <div className="text-center py-6 text-muted-foreground text-sm">No announcements at this time.</div>
  );
  return (
    <div className="space-y-3">
      {announcements.map((a) => (
        <div key={a._id} className={`p-4 rounded-xl border ${a.pinned ? "border-primary/40 bg-primary/5" : "bg-card"}`}>
          <div className="flex items-start gap-2 mb-1">
            {a.pinned && <Badge variant="secondary" className="text-xs shrink-0">Pinned</Badge>}
            <p className="font-semibold text-sm">{a.title}</p>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">{a.body}</p>
          <p className="text-xs text-muted-foreground mt-2">{format(new Date(a._creationTime), "MMMM d, yyyy")}</p>
        </div>
      ))}
    </div>
  );
}

// ─── Inner portal page ────────────────────────────────────────────────────────

function FamilyPortalInner() {
  const { user } = useAuth();
  const residents = useQuery(api.familyPortal.myResidents, {});
  const linkAccount = useMutation(api.familyPortal.linkFamilyAccount);

  // Auto-link on first load
  const email = user?.profile?.email;
  if (email) {
    linkAccount({ inviteEmail: email }).catch(() => {/* already linked */});
  }

  return (
    <div className="min-h-screen" style={{ background: "linear-gradient(135deg, oklch(0.97 0.01 280) 0%, oklch(0.99 0.005 200) 100%)" }}>
      {/* Header */}
      <header className="border-b px-6 py-4 flex items-center gap-3 bg-white/80 backdrop-blur-sm sticky top-0 z-10">
        <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center shadow-sm">
          <Building2 className="w-5 h-5 text-primary-foreground" />
        </div>
        <div>
          <h1 className="font-bold text-sm leading-tight">The Abbington at St. George</h1>
          <p className="text-xs text-muted-foreground">Family Portal</p>
        </div>
        <div className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
          <User className="w-4 h-4" />
          <span className="hidden sm:inline">{user?.profile?.name ?? user?.profile?.email ?? "Family Member"}</span>
        </div>
      </header>

      <div className="max-w-3xl mx-auto px-4 py-8 space-y-8">
        {/* Welcome */}
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
          <h2 className="text-2xl font-bold tracking-tight mb-1">
            Welcome{user?.profile?.name ? `, ${user.profile.name.split(" ")[0]}` : " back"}
          </h2>
          <p className="text-muted-foreground text-sm">
            Here&apos;s the latest from The Abbington about your loved one.
          </p>
        </motion.div>

        {/* Community announcements */}
        <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}>
          <div className="flex items-center gap-2 mb-3">
            <Megaphone className="w-4 h-4 text-primary" />
            <h3 className="font-semibold text-base">Community Announcements</h3>
          </div>
          <AnnouncementsPanel />
        </motion.section>

        {/* Residents */}
        {residents === undefined ? (
          <div className="space-y-4">
            <Skeleton className="h-64 w-full" />
          </div>
        ) : residents.length === 0 ? (
          <Card>
            <CardContent className="pt-10 pb-10 text-center">
              <div className="w-14 h-14 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
                <Users className="w-7 h-7 text-muted-foreground" />
              </div>
              <h3 className="font-semibold mb-2">No residents linked to your account</h3>
              <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                Please contact The Abbington staff to receive access to your loved one&apos;s profile.
                Make sure to use the same email address for your account.
              </p>
              <p className="text-xs text-muted-foreground mt-3">
                Signed in as <span className="font-medium">{user?.profile?.email}</span>
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-8">
            {residents.map(({ accessEntry, resident }, i) => (
              <motion.div
                key={accessEntry._id}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 + i * 0.05 }}
              >
                <Card className="shadow-sm">
                  <CardHeader className="pb-0">
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-1">
                      <Heart className="w-3.5 h-3.5 text-rose-700" />
                      {accessEntry.relationship
                        ? `Your ${accessEntry.relationship}`
                        : "Your loved one"}
                    </div>
                  </CardHeader>
                  <CardContent className="pt-3">
                    {resident ? (
                      <ResidentCard
                        leadId={resident._id as Id<"leads">}
                        accessLevel={accessEntry.accessLevel}
                        resident={resident}
                      />
                    ) : (
                      <p className="text-sm text-muted-foreground">Resident information unavailable.</p>
                    )}
                  </CardContent>
                </Card>
              </motion.div>
            ))}
          </div>
        )}

        <footer className="text-center text-xs text-muted-foreground pt-4 pb-8">
          <p>The Abbington at St. George · Family Portal</p>
          <p className="mt-1">Questions? Contact us at the front desk.</p>
        </footer>
      </div>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function FamilyPortalPage() {
  return (
    <>
      <AuthLoading>
        <div className="min-h-screen flex items-center justify-center">
          <div className="text-center space-y-3">
            <Skeleton className="h-12 w-12 rounded-xl mx-auto" />
            <Skeleton className="h-4 w-48 mx-auto" />
            <Skeleton className="h-3 w-32 mx-auto" />
          </div>
        </div>
      </AuthLoading>
      <Unauthenticated>
        <div
          className="min-h-screen flex items-center justify-center"
          style={{ background: "linear-gradient(135deg, oklch(0.97 0.01 280) 0%, oklch(0.99 0.005 200) 100%)" }}
        >
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center max-w-sm px-4"
          >
            <div className="w-16 h-16 rounded-2xl bg-primary flex items-center justify-center mx-auto mb-5 shadow-lg">
              <Building2 className="w-8 h-8 text-primary-foreground" />
            </div>
            <h1 className="text-3xl font-bold mb-2 tracking-tight">Family Portal</h1>
            <p className="text-base text-muted-foreground mb-1 font-medium">The Abbington at St. George</p>
            <p className="text-muted-foreground mb-8 text-sm">
              Sign in to view updates, upcoming events, and messages from the care team about your loved one.
            </p>
            <SignInButton className="w-full h-11 text-base" />
            <p className="text-xs text-muted-foreground mt-4">
              Access granted by facility staff. Contact the front desk if you need help.
            </p>
          </motion.div>
        </div>
      </Unauthenticated>
      <Authenticated>
        <FamilyPortalInner />
      </Authenticated>
    </>
  );
}
