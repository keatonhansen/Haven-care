import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Label } from "@/components/ui/label.tsx";
import { toast } from "sonner";
import { Shirt, Smartphone, Tv, Wrench, Plus } from "lucide-react";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { NewWorkOrderDialog, WorkOrderCard } from "@/pages/work-orders/page.tsx";

type Lead = Doc<"leads">;

interface ServicesTabProps {
  lead: Lead;
}

export default function ServicesTab({ lead }: ServicesTabProps) {
  const updateLead = useMutation(api.leads.update);
  const workOrders = useQuery(api.workOrders.listForLead, { leadId: lead._id });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);

  const handleToggle = async (field: "laundryService" | "phoneMount" | "tvMount", value: boolean) => {
    setSaving(field);
    try {
      await updateLead({ id: lead._id, [field]: value });

      // Create a work order automatically when enabling a service
      if (value) {
        const ORDER_TYPES = {
          laundryService: "laundry" as const,
          phoneMount: "phone_mount" as const,
          tvMount: "tv_mount" as const,
        };
        const LABELS = {
          laundryService: "Laundry service enabled",
          phoneMount: "Phone mount installation requested",
          tvMount: "TV mount installation requested",
        };
        // Note: this fires automatically via the work order backend
        toast.success(LABELS[field]);
      } else {
        toast.success("Preference updated");
      }
    } catch {
      toast.error("Failed to update preference");
    } finally {
      setSaving(null);
    }
  };

  const SERVICE_TOGGLES = [
    {
      key: "laundryService" as const,
      icon: Shirt,
      title: "Laundry Service",
      description: "Resident uses facility laundry services",
      orderType: "laundry" as const,
      color: "text-purple-600",
      bg: "bg-purple-100 dark:bg-purple-950/30",
    },
    {
      key: "phoneMount" as const,
      icon: Smartphone,
      title: "Phone Mount",
      description: "Install a phone mount in resident's room",
      orderType: "phone_mount" as const,
      color: "text-blue-600",
      bg: "bg-blue-100 dark:bg-blue-950/30",
    },
    {
      key: "tvMount" as const,
      icon: Tv,
      title: "TV Mount",
      description: "Install a TV mount in resident's room",
      orderType: "tv_mount" as const,
      color: "text-indigo-600",
      bg: "bg-indigo-100 dark:bg-indigo-950/30",
    },
  ];

  return (
    <div className="space-y-4">
      {/* Service toggles */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Resident Services</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {SERVICE_TOGGLES.map(({ key, icon: Icon, title, description, color, bg }) => (
            <div key={key} className="flex items-center gap-4">
              <div className={`w-9 h-9 rounded-lg ${bg} flex items-center justify-center shrink-0`}>
                <Icon className={`w-4.5 h-4.5 ${color}`} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium">{title}</p>
                <p className="text-xs text-muted-foreground">{description}</p>
              </div>
              <Switch
                checked={!!lead[key]}
                onCheckedChange={(v) => handleToggle(key, v)}
                disabled={saving === key}
              />
            </div>
          ))}
          <p className="text-xs text-muted-foreground pt-1">
            Enabling a service will automatically notify the maintenance team.
          </p>
        </CardContent>
      </Card>

      {/* Work orders for this resident */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm">Work Orders</CardTitle>
            <Button size="sm" variant="ghost" onClick={() => setDialogOpen(true)} className="h-7 text-xs">
              <Plus className="w-3.5 h-3.5 mr-1" /> New Order
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {workOrders === undefined && (
            <p className="text-xs text-muted-foreground">Loading...</p>
          )}
          {workOrders?.length === 0 && (
            <div className="text-center py-6 text-sm text-muted-foreground">
              <Wrench className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p>No work orders for this resident.</p>
              <Button
                size="sm"
                variant="ghost"
                className="mt-2 text-xs"
                onClick={() => setDialogOpen(true)}
              >
                Submit a work order
              </Button>
            </div>
          )}
          <div className="space-y-3">
            {workOrders?.map((order) => (
              <WorkOrderCard key={order._id} order={order} />
            ))}
          </div>
        </CardContent>
      </Card>

      <NewWorkOrderDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        leadId={lead._id}
        defaultResidentName={`${lead.firstName} ${lead.lastName}`}
        defaultUnit={lead.unitNumber}
      />
    </div>
  );
}
