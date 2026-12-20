import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Copy, Link2, Plus, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { errorMessage } from "@/lib/physician-orders.ts";

const portalUrl = (token: string) => `${window.location.origin}/physician/${token}`;

async function copyLink(token: string) {
  try {
    await navigator.clipboard.writeText(portalUrl(token));
    toast.success("Portal link copied");
  } catch {
    toast.error("Could not copy. Select the link and copy it manually.");
  }
}

function NewLinkDialog({ open, onClose, isCorporate }: { open: boolean; onClose: () => void; isCorporate: boolean }) {
  const createLink = useMutation(api.physicianOrders.createLink);
  const locations = useQuery(api.locations.list, open && isCorporate ? {} : "skip");
  const [name, setName] = useState("");
  const [practice, setPractice] = useState("");
  const [email, setEmail] = useState("");
  const [locationId, setLocationId] = useState<string>("none");

  const close = () => { setName(""); setPractice(""); setEmail(""); setLocationId("none"); onClose(); };

  const handleCreate = async () => {
    try {
      const token = await createLink({
        physicianName: name.trim(),
        practiceName: practice.trim() || undefined,
        email: email.trim() || undefined,
        locationId: locationId === "none" ? undefined : (locationId as Doc<"locations">["_id"]),
      });
      await copyLink(token);
      close();
    } catch (err) {
      toast.error(errorMessage(err, "Could not create link"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New Physician Link</DialogTitle>
          <DialogDescription>Creates a private link the physician can use to send orders without logging in.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label>Physician name *</Label><Input placeholder="Dr. Sarah Chen" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-1.5"><Label>Practice</Label><Input placeholder="Red Rock Family Medicine" value={practice} onChange={(e) => setPractice(e.target.value)} /></div>
          <div className="space-y-1.5"><Label>Email</Label><Input type="email" placeholder="schen@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          {isCorporate && (
            <div className="space-y-1.5">
              <Label>Location</Label>
              <Select value={locationId} onValueChange={setLocationId}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">All locations</SelectItem>
                  {locations?.map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button onClick={handleCreate} disabled={!name.trim()}>Create &amp; Copy Link</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function PhysicianLinks({ isCorporate }: { isCorporate: boolean }) {
  const links = useQuery(api.physicianOrders.listLinks, {});
  const deactivate = useMutation(api.physicianOrders.deactivateLink);
  const [open, setOpen] = useState(false);
  const { confirm, ConfirmDialog } = useConfirm();

  const handleDeactivate = async (link: Doc<"physician_links">) => {
    const ok = await confirm({
      title: "Turn off this link?",
      description: `${link.physicianName} will no longer be able to send orders with it.`,
      confirmLabel: "Turn Off",
      destructive: true,
    });
    if (!ok) return;
    try {
      await deactivate({ id: link._id });
      toast.success("Link turned off");
    } catch (err) {
      toast.error(errorMessage(err, "Could not turn off link"));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Share a link with each physician. Orders they send land in the queue.</p>
        <Button size="sm" className="cursor-pointer shrink-0" onClick={() => setOpen(true)}>
          <Plus className="w-4 h-4 mr-1" /> New Link
        </Button>
      </div>
      {links === undefined ? (
        <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
      ) : links.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Link2 /></EmptyMedia>
            <EmptyTitle>No physician links yet</EmptyTitle>
            <EmptyDescription>Create a link for each physician who sends medication orders.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="divide-y border rounded-xl bg-card">
          {links.map((l) => (
            <div key={l._id} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-sm truncate">{l.physicianName}</p>
                <p className="text-xs text-muted-foreground truncate">{[l.practiceName, l.email].filter(Boolean).join(" · ") || "No details"}</p>
              </div>
              <Button size="sm" variant="secondary" className="cursor-pointer" onClick={() => copyLink(l.token)}>
                <Copy className="w-3.5 h-3.5 sm:mr-1" /><span className="hidden sm:inline">Copy Link</span>
              </Button>
              <Button size="icon" variant="ghost" className="h-8 w-8 cursor-pointer" aria-label="Turn off link" onClick={() => handleDeactivate(l)}>
                <Trash2 className="w-4 h-4 text-muted-foreground" />
              </Button>
            </div>
          ))}
        </div>
      )}
      <NewLinkDialog open={open} onClose={() => setOpen(false)} isCorporate={isCorporate} />
      {ConfirmDialog}
    </div>
  );
}
