import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { Authenticated, AuthLoading, Unauthenticated } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Megaphone, Plus, ArrowLeft, Archive, ArchiveRestore, DollarSign, Users, TrendingUp } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/use-confirm.tsx";

type Channel = Doc<"campaigns">["channel"];

const CHANNEL_OPTIONS: { value: Channel; label: string }[] = [
  { value: "event", label: "Event / Open House" },
  { value: "digital_ad", label: "Digital Ad" },
  { value: "print", label: "Print" },
  { value: "direct_mail", label: "Direct Mail" },
  { value: "referral_program", label: "Referral Program" },
  { value: "community_outreach", label: "Community Outreach" },
  { value: "other", label: "Other" },
];

const CHANNEL_LABELS: Record<string, string> = Object.fromEntries(CHANNEL_OPTIONS.map((o) => [o.value, o.label]));

const CHANNEL_COLORS: Record<string, string> = {
  event: "bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300",
  digital_ad: "bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300",
  print: "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  direct_mail: "bg-orange-100 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300",
  referral_program: "bg-green-100 text-green-800 dark:bg-green-950/40 dark:text-green-300",
  community_outreach: "bg-teal-100 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300",
  other: "bg-muted text-muted-foreground",
};

type CampaignFormState = {
  name: string;
  channel: Channel;
  startDate: string;
  endDate: string;
  budget: string;
  notes: string;
};

const EMPTY_FORM: CampaignFormState = {
  name: "", channel: "event", startDate: "", endDate: "", budget: "", notes: "",
};

function CampaignDialog({
  open, onClose, editing,
}: { open: boolean; onClose: () => void; editing: (Doc<"campaigns"> & { id: Id<"campaigns"> }) | null }) {
  const createCampaign = useMutation(api.campaigns.create);
  const updateCampaign = useMutation(api.campaigns.update);
  const [form, setForm] = useState<CampaignFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // Sync form when opening for edit vs create
  const key = editing?.id ?? "new";
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setForm(
      editing
        ? {
            name: editing.name,
            channel: editing.channel,
            startDate: editing.startDate ?? "",
            endDate: editing.endDate ?? "",
            budget: editing.budget != null ? String(editing.budget) : "",
            notes: editing.notes ?? "",
          }
        : EMPTY_FORM,
    );
  }

  const set = <K extends keyof CampaignFormState>(k: K, v: CampaignFormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const handleSubmit = async () => {
    if (!form.name.trim()) {
      toast.error("Campaign name is required");
      return;
    }
    const budget = form.budget ? Number(form.budget) : undefined;
    if (budget !== undefined && (Number.isNaN(budget) || budget < 0)) {
      toast.error("Budget must be a valid non-negative number");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateCampaign({
          id: editing.id,
          name: form.name.trim(),
          channel: form.channel,
          startDate: form.startDate || undefined,
          endDate: form.endDate || undefined,
          budget,
          notes: form.notes || undefined,
        });
        toast.success("Campaign updated");
      } else {
        await createCampaign({
          name: form.name.trim(),
          channel: form.channel,
          startDate: form.startDate || undefined,
          endDate: form.endDate || undefined,
          budget,
          notes: form.notes || undefined,
        });
        toast.success("Campaign created");
      }
      onClose();
    } catch {
      toast.error("Failed to save campaign");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit Campaign" : "New Marketing Campaign"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input placeholder="e.g. Fall Open House" value={form.name} onChange={(e) => set("name", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Channel</Label>
            <Select value={form.channel} onValueChange={(v) => set("channel", v as Channel)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {CHANNEL_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Start Date</Label>
              <Input type="date" value={form.startDate} onChange={(e) => set("startDate", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>End Date</Label>
              <Input type="date" value={form.endDate} onChange={(e) => set("endDate", e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Budget ($)</Label>
            <Input type="number" min="0" step="0.01" placeholder="500.00" value={form.budget} onChange={(e) => set("budget", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Notes</Label>
            <Textarea rows={2} placeholder="Optional details..." value={form.notes} onChange={(e) => set("notes", e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={handleSubmit} disabled={saving} className="cursor-pointer">
            {saving ? "Saving..." : editing ? "Save Changes" : "Create Campaign"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CampaignCard({
  campaign, onEdit,
}: {
  campaign: {
    campaignId: Id<"campaigns">; name: string; channel: string; budget: number | null;
    isActive: boolean; leadCount: number; moveInCount: number; conversionRate: number; costPerLead: number | null;
  };
  onEdit: () => void;
}) {
  const updateCampaign = useMutation(api.campaigns.update);
  const { confirm, ConfirmDialog } = useConfirm();

  const handleToggleArchive = async () => {
    if (campaign.isActive) {
      const ok = await confirm({
        title: "Archive this campaign?",
        description: "It will be hidden from the new-lead campaign picker but its history stays intact.",
        confirmLabel: "Archive",
      });
      if (!ok) return;
    }
    try {
      await updateCampaign({ id: campaign.campaignId, isActive: !campaign.isActive });
      toast.success(campaign.isActive ? "Campaign archived" : "Campaign restored");
    } catch {
      toast.error("Failed to update campaign");
    }
  };

  return (
    <Card className={!campaign.isActive ? "opacity-60" : undefined}>
      <CardContent className="pt-4 pb-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-medium text-sm">{campaign.name}</p>
              <Badge className={CHANNEL_COLORS[campaign.channel] ?? "bg-muted text-muted-foreground"}>
                {CHANNEL_LABELS[campaign.channel] ?? campaign.channel}
              </Badge>
              {!campaign.isActive && <Badge variant="secondary" className="text-xs">Archived</Badge>}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button size="icon" variant="ghost" className="h-7 w-7 cursor-pointer" onClick={onEdit}>
              <Megaphone className="w-3.5 h-3.5" />
            </Button>
            <Button size="icon" variant="ghost" className="h-7 w-7 cursor-pointer" onClick={handleToggleArchive}>
              {campaign.isActive ? <Archive className="w-3.5 h-3.5" /> : <ArchiveRestore className="w-3.5 h-3.5" />}
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-2 text-center border-t pt-3">
          <div>
            <p className="text-lg font-bold tabular-nums flex items-center justify-center gap-1">
              <Users className="w-3.5 h-3.5 text-muted-foreground" /> {campaign.leadCount}
            </p>
            <p className="text-[10px] text-muted-foreground">Leads</p>
          </div>
          <div>
            <p className="text-lg font-bold tabular-nums text-teal-700 dark:text-teal-400">{campaign.moveInCount}</p>
            <p className="text-[10px] text-muted-foreground">Move-Ins</p>
          </div>
          <div>
            <p className="text-lg font-bold tabular-nums flex items-center justify-center gap-1">
              <TrendingUp className="w-3.5 h-3.5 text-muted-foreground" /> {campaign.conversionRate}%
            </p>
            <p className="text-[10px] text-muted-foreground">Conversion</p>
          </div>
          <div>
            <p className="text-lg font-bold tabular-nums flex items-center justify-center gap-1">
              <DollarSign className="w-3.5 h-3.5 text-muted-foreground" />
              {campaign.costPerLead != null ? campaign.costPerLead.toFixed(0) : "—"}
            </p>
            <p className="text-[10px] text-muted-foreground">Cost / Lead</p>
          </div>
        </div>
        {campaign.budget != null && (
          <p className="text-xs text-muted-foreground">Budget: ${campaign.budget.toLocaleString()}</p>
        )}
      </CardContent>
      {ConfirmDialog}
    </Card>
  );
}

function CampaignsInner() {
  const performance = useQuery(api.campaigns.performance, {});
  const campaigns = useQuery(api.campaigns.list, { includeArchived: true });
  const currentUser = useQuery(api.users.getCurrentUser);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<Id<"campaigns"> | null>(null);

  const canManage = currentUser && ["corporate", "admin", "sales", "marketing"].includes(currentUser.role ?? "");
  const editingCampaign = editingId ? campaigns?.find((c) => c._id === editingId) : null;

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <Link to="/pipeline" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary mb-2">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Pipeline
          </Link>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Megaphone className="w-6 h-6 text-primary" />
            Marketing Campaigns
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Track outreach efforts and see which campaigns drive leads and move-ins.
          </p>
        </div>
        {canManage && (
          <Button onClick={() => { setEditingId(null); setDialogOpen(true); }} size="sm">
            <Plus className="w-4 h-4 mr-1.5" /> New Campaign
          </Button>
        )}
      </div>

      {performance === undefined ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-40 w-full" />)}
        </div>
      ) : performance.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Megaphone /></EmptyMedia>
            <EmptyTitle>No campaigns yet</EmptyTitle>
            <EmptyDescription>
              Create a campaign to track leads from open houses, ads, and other outreach efforts.
            </EmptyDescription>
          </EmptyHeader>
          {canManage && (
            <EmptyContent>
              <Button size="sm" onClick={() => { setEditingId(null); setDialogOpen(true); }}>New Campaign</Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {performance.map((c) => (
            <CampaignCard
              key={c.campaignId}
              campaign={c}
              onEdit={() => { setEditingId(c.campaignId); setDialogOpen(true); }}
            />
          ))}
        </div>
      )}

      <CampaignDialog
        open={dialogOpen}
        onClose={() => { setDialogOpen(false); setEditingId(null); }}
        editing={editingCampaign ? { ...editingCampaign, id: editingCampaign._id } : null}
      />
    </div>
  );
}

export default function CampaignsPage() {
  return (
    <>
      <AuthLoading>
        <div className="p-8 space-y-4">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-32 w-full" />)}
        </div>
      </AuthLoading>
      <Unauthenticated>
        <div className="p-8 flex flex-col items-center gap-4">
          <p className="text-muted-foreground">Please sign in to view marketing campaigns.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated>
        <CampaignsInner />
      </Authenticated>
    </>
  );
}
