import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { ClipboardPlus, Inbox, Pill } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { ErrorState, ErrorStateDescription, ErrorStateHeader, ErrorStateTitle } from "@/components/ui/error-state.tsx";
import type { OrderStatus } from "@/lib/physician-orders.ts";
import OrderCard, { type QueueOrder } from "./_components/order-card.tsx";
import { DeliverDialog, MatchResidentDialog, RejectDialog } from "./_components/order-dialogs.tsx";
import PhysicianLinks from "./_components/physician-links.tsx";
import RefillRequests from "./_components/refill-requests.tsx";
import StaffOrderDialog from "./_components/staff-order-dialog.tsx";
import { usePermissions } from "@/hooks/use-permissions.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { useSearchParams } from "react-router-dom";
import PharmacyConnection from "./_components/pharmacy-connection.tsx";

const QUEUE_TABS: { value: string; label: string; statuses: OrderStatus[]; empty: string }[] = [
  { value: "received", label: "To Match", statuses: ["received"], empty: "New physician orders appear here to be matched to a resident." },
  { value: "processing", label: "To Fill", statuses: ["processing"], empty: "Matched orders waiting for the pharmacy to fill them." },
  { value: "filled", label: "To Deliver", statuses: ["filled"], empty: "Filled orders waiting to be delivered to the community." },
  { value: "done", label: "Done", statuses: ["delivered", "rejected"], empty: "Delivered and rejected orders show up here." },
];

type DialogState = { kind: "match" | "deliver" | "reject"; order: QueueOrder } | null;

function OrderQueue() {
  const orders = useQuery(api.physicianOrders.listOrders, {});
  const [dialog, setDialog] = useState<DialogState>(null);
  const pick = (kind: "match" | "deliver" | "reject") => (dialog?.kind === kind ? dialog.order : null);
  const close = () => setDialog(null);

  return (
    <Tabs defaultValue="received" className="space-y-4">
      <TabsList className="h-auto flex-wrap justify-start">
        {QUEUE_TABS.map((t) => {
          const count = t.value === "done" ? null : orders?.filter((o) => t.statuses.includes(o.status)).length;
          return (
            <TabsTrigger key={t.value} value={t.value} className="cursor-pointer">
              {t.label}{count ? <span className="ml-1.5 rounded-full bg-primary text-primary-foreground text-[10px] px-1.5 py-0.5 tabular-nums">{count}</span> : null}
            </TabsTrigger>
          );
        })}
      </TabsList>
      {QUEUE_TABS.map((t) => {
        const list = orders?.filter((o) => t.statuses.includes(o.status));
        return (
          <TabsContent key={t.value} value={t.value}>
            {list === undefined ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-44 w-full" />)}</div>
            ) : list.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon"><Inbox /></EmptyMedia>
                  <EmptyTitle>Nothing here</EmptyTitle>
                  <EmptyDescription>{t.empty}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {list.map((o) => (
                  <OrderCard
                    key={o._id}
                    order={o}
                    onMatch={() => setDialog({ kind: "match", order: o })}
                    onDeliver={() => setDialog({ kind: "deliver", order: o })}
                    onReject={() => setDialog({ kind: "reject", order: o })}
                  />
                ))}
              </div>
            )}
          </TabsContent>
        );
      })}
      <MatchResidentDialog order={pick("match")} onClose={close} />
      <DeliverDialog order={pick("deliver")} onClose={close} />
      <RejectDialog order={pick("reject")} onClose={close} />
    </Tabs>
  );
}

function PharmacyOrdersInner() {
  const currentUser = useQuery(api.users.getCurrentUser);
  const [searchParams, setSearchParams] = useSearchParams();
  const view = searchParams.get("tab") ?? "queue";
  const setView = (tab: string) => setSearchParams(tab === "queue" ? {} : { tab }, { replace: true });
  const { homeId } = useHomeCommunity();
  const [manualOpen, setManualOpen] = useState(false);
  const perms = usePermissions();
  const canView = perms.can("pharmacy_orders", "edit");
  const refills = useQuery(api.refills.listRequests, canView ? {} : "skip");
  const pendingRefills = refills?.filter((r) => r.status === "pending" || r.status === "declined").length;

  if (currentUser === undefined || !perms.loaded) {
    return <div className="p-6 space-y-4 max-w-6xl mx-auto"><Skeleton className="h-12 w-72" /><Skeleton className="h-64 w-full" /></div>;
  }
  if (!canView) {
    return (
      <div className="p-6">
        <ErrorState>
          <ErrorStateHeader>
            <ErrorStateTitle>No access</ErrorStateTitle>
            <ErrorStateDescription>Pharmacy orders are available to nursing, clinical, med tech, and admin staff.</ErrorStateDescription>
          </ErrorStateHeader>
        </ErrorState>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Pill className="w-6 h-6 text-primary" /> Pharmacy Orders</h1>
          <p className="text-sm text-muted-foreground mt-1">Physician orders move from received, to filled, to delivered. Low-supply meds are sent back to the physician for a refill.</p>
        </div>
        <Button size="sm" className="cursor-pointer" onClick={() => setManualOpen(true)}>
          <ClipboardPlus className="w-4 h-4 mr-1.5" /> Enter Order
        </Button>
      </div>

      <Tabs value={view} onValueChange={setView}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="queue" className="cursor-pointer">Order Queue</TabsTrigger>
          <TabsTrigger value="refills" className="cursor-pointer">
            Refills{pendingRefills ? <span className="ml-1.5 rounded-full bg-amber-700 text-white text-[10px] px-1.5 py-0.5 tabular-nums">{pendingRefills}</span> : null}
          </TabsTrigger>
          <TabsTrigger value="links" className="cursor-pointer">Physician Links</TabsTrigger>
          <TabsTrigger value="pharmacy" className="cursor-pointer">Pharmacy Connection</TabsTrigger>
        </TabsList>
        <TabsContent value="queue" className="pt-4"><OrderQueue /></TabsContent>
        <TabsContent value="refills" className="pt-4"><RefillRequests /></TabsContent>
        <TabsContent value="links" className="pt-4"><PhysicianLinks isCorporate={currentUser?.role === "corporate"} /></TabsContent>
        <TabsContent value="pharmacy" className="pt-4"><PharmacyConnection locationId={homeId} /></TabsContent>
      </Tabs>

      <StaffOrderDialog open={manualOpen} onClose={() => setManualOpen(false)} />
    </div>
  );
}

export default function PharmacyOrdersPage() {
  return (
    <>
      <AuthLoading><div className="p-6"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="p-8 flex flex-col items-center gap-4">
          <p className="text-muted-foreground">Please sign in to view pharmacy orders.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><PharmacyOrdersInner /></Authenticated>
    </>
  );
}
