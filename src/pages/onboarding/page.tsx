import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Link } from "react-router-dom";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { motion } from "motion/react";
import { ClipboardList, CheckCircle2, User, ChevronRight } from "lucide-react";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty.tsx";
import { format } from "date-fns";

const PHASE_LABELS = [
  "Welcome Prep",
  "Room Setup",
  "Dept Intros",
  "Follow-ups",
];

function getPhase(progress: number): number {
  if (progress === 0) return 0;
  if (progress < 40) return 1;
  if (progress < 70) return 2;
  if (progress < 100) return 3;
  return 4;
}

export default function OnboardingOverviewPage() {
  const residents = useQuery(api.onboarding.overview, {});

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <div className="rounded-lg bg-primary/10 p-2">
          <ClipboardList className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h1 className="text-2xl font-bold">Resident Onboarding</h1>
          <p className="text-sm text-muted-foreground">Move-in checklist progress for all current residents</p>
        </div>
      </div>

      {/* Summary cards */}
      {residents && (
        <div className="grid grid-cols-3 gap-4 mb-6">
          {[
            { label: "Total Residents", value: residents.length, color: "text-foreground" },
            { label: "Onboarding Complete", value: residents.filter((r) => r.checklist?.completedAt).length, color: "text-green-700" },
            { label: "In Progress", value: residents.filter((r) => r.progress > 0 && !r.checklist?.completedAt).length, color: "text-amber-700" },
          ].map((stat) => (
            <Card key={stat.label}>
              <CardContent className="pt-4 pb-4 text-center">
                <p className={`text-2xl font-bold ${stat.color}`}>{stat.value}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{stat.label}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Resident list */}
      {residents === undefined ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
        </div>
      ) : residents.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ClipboardList /></EmptyMedia>
            <EmptyTitle>No current residents</EmptyTitle>
            <EmptyDescription>Move a lead to "Moved In" stage to start their onboarding checklist.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-3">
          {residents
            .sort((a, b) => b.progress - a.progress === 0 ? 0 : a.progress > b.progress ? -1 : 1)
            .map(({ lead, checklist, progress }, i) => {
              const isComplete = !!checklist?.completedAt;
              const phase = getPhase(progress);
              return (
                <motion.div
                  key={lead._id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04 }}
                >
                  <Link to={`/leads/${lead._id}`}>
                    <Card className="hover:shadow-md transition-shadow cursor-pointer">
                      <CardContent className="pt-4 pb-4 flex items-center gap-4">
                        <div className="rounded-full bg-muted p-2 shrink-0">
                          <User className="w-4 h-4 text-muted-foreground" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <span className="font-medium">{lead.firstName} {lead.lastName}</span>
                            {lead.unitNumber && (
                              <span className="text-xs text-muted-foreground">Room {lead.unitNumber}</span>
                            )}
                            {isComplete ? (
                              <Badge className="bg-green-700 text-white text-xs gap-1 ml-auto">
                                <CheckCircle2 className="w-3 h-3" /> Complete
                              </Badge>
                            ) : (
                              <Badge variant="secondary" className="ml-auto text-xs">
                                Phase {phase}: {PHASE_LABELS[phase] ?? "Done"}
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            <Progress value={progress} className="flex-1 h-1.5" />
                            <span className="text-xs font-medium w-10 text-right shrink-0">{progress}%</span>
                          </div>
                          {checklist?.completedAt && (
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Completed {format(new Date(checklist.completedAt), "MMM d, yyyy")}
                            </p>
                          )}
                          {lead.moveInDate && !isComplete && (
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Move-in: {format(new Date(lead.moveInDate), "MMM d, yyyy")}
                            </p>
                          )}
                        </div>
                        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                      </CardContent>
                    </Card>
                  </Link>
                </motion.div>
              );
            })}
        </div>
      )}
    </div>
  );
}
