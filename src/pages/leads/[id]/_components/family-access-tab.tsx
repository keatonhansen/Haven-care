import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.js";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { UserPlus, Pencil, Trash2, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { ConvexError } from "convex/values";
import { Switch } from "@/components/ui/switch.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty.tsx";

type FamilyMember = {
  _id: Id<"family_access">;
  leadId: Id<"leads">;
  inviteEmail: string;
  name: string;
  relationship?: string;
  accessLevel: "view" | "view_documents";
  billingAccess?: boolean;
  active: boolean;
  tokenIdentifier?: string;
};

function FamilyMemberDialog({
  leadId,
  member,
  onClose,
}: {
  leadId: Id<"leads">;
  member?: FamilyMember;
  onClose: () => void;
}) {
  const addMember = useMutation(api.familyPortal.addFamilyMember);
  const updateMember = useMutation(api.familyPortal.updateFamilyMember);

  const [name, setName] = useState(member?.name ?? "");
  const [email, setEmail] = useState(member?.inviteEmail ?? "");
  const [relationship, setRelationship] = useState(member?.relationship ?? "");
  const [accessLevel, setAccessLevel] = useState<"view" | "view_documents">(member?.accessLevel ?? "view");
  const [billingAccess, setBillingAccess] = useState(member?.billingAccess === true);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!name.trim() || !email.trim()) {
      toast.error("Name and email are required");
      return;
    }
    setSaving(true);
    try {
      if (member) {
        await updateMember({ id: member._id, name, relationship: relationship || undefined, accessLevel, billingAccess });
        toast.success("Family member updated");
      } else {
        await addMember({ leadId, inviteEmail: email, name, relationship: relationship || undefined, accessLevel, billingAccess });
        toast.success("Family member added — they can now sign in at /family-portal");
      }
      onClose();
    } catch (e) {
      toast.error(e instanceof ConvexError && typeof e.data?.message === "string" ? e.data.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{member ? "Edit Family Member" : "Add Family Member"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div>
            <Label>Full Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Smith" className="mt-1" />
          </div>
          <div>
            <Label>Email Address</Label>
            <Input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jane@example.com"
              disabled={!!member}
              className="mt-1"
            />
            {!member && (
              <p className="text-xs text-muted-foreground mt-1">
                They'll sign in with this email at the Family Portal.
              </p>
            )}
          </div>
          <div>
            <Label>Relationship (optional)</Label>
            <Input value={relationship} onChange={(e) => setRelationship(e.target.value)} placeholder="Daughter, Son, Spouse..." className="mt-1" />
          </div>
          <div>
            <Label>Access Level</Label>
            <Select value={accessLevel} onValueChange={(v) => setAccessLevel(v as "view" | "view_documents")}>
              <SelectTrigger className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="view">View profile & appointments</SelectItem>
                <SelectItem value="view_documents">View profile, appointments & documents</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-start justify-between gap-3 rounded-lg border p-3">
            <div>
              <Label htmlFor="billing-access">Statements and online payments</Label>
              <p className="text-xs text-muted-foreground mt-0.5">Billing office only. Lets them see statements and pay by card.</p>
            </div>
            <Switch id="billing-access" checked={billingAccess} onCheckedChange={setBillingAccess} className="cursor-pointer" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? "Saving..." : member ? "Save Changes" : "Add Member"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function FamilyAccessTab({ leadId }: { leadId: Id<"leads"> }) {
  const members = useQuery(api.familyPortal.listForLead, { leadId });
  const removeMember = useMutation(api.familyPortal.removeFamilyMember);
  const updateMember = useMutation(api.familyPortal.updateFamilyMember);

  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<FamilyMember | null>(null);
  const { confirm, ConfirmDialog } = useConfirm();

  const handleRemove = async (id: Id<"family_access">, name: string) => {
    const ok = await confirm({ title: `Remove ${name} from family access?`, destructive: true, confirmLabel: "Remove" });
    if (!ok) return;
    await removeMember({ id });
    toast.success("Family member removed");
  };

  const handleToggleActive = async (member: FamilyMember) => {
    await updateMember({ id: member._id, active: !member.active });
    toast.success(member.active ? "Access deactivated" : "Access reactivated");
  };

  const portalUrl = `${window.location.origin}/family-portal`;

  return (
    <div className="space-y-4">
      {/* Portal link */}
      <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/40 text-sm">
        <div>
          <p className="font-medium text-xs text-muted-foreground mb-0.5">Family Portal URL</p>
          <p className="font-mono text-xs">{portalUrl}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => window.open(portalUrl, "_blank")} className="gap-1">
          <ExternalLink className="w-3.5 h-3.5" /> Open
        </Button>
      </div>

      {/* Members list */}
      {members === undefined ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : members.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><UserPlus /></EmptyMedia>
            <EmptyTitle>No family members</EmptyTitle>
            <EmptyDescription>Add family members to give them read-only portal access.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={() => setShowAdd(true)}>Add Family Member</Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <div className="flex justify-between items-center">
            <p className="text-sm font-medium">{members.length} member{members.length !== 1 ? "s" : ""}</p>
            <Button size="sm" onClick={() => setShowAdd(true)} className="gap-1">
              <UserPlus className="w-3.5 h-3.5" /> Add Member
            </Button>
          </div>
          <div className="space-y-2">
            {(members as FamilyMember[]).map((m) => (
              <Card key={m._id}>
                <CardContent className="pt-3 pb-3 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm">{m.name}</span>
                      {m.relationship && (
                        <span className="text-xs text-muted-foreground capitalize">({m.relationship})</span>
                      )}
                      {!m.active && <Badge variant="secondary" className="text-xs">Inactive</Badge>}
                      {m.tokenIdentifier && (
                        <Badge variant="default" className="text-xs">Linked</Badge>
                      )}
                      {m.billingAccess && <Badge variant="secondary" className="text-xs">Pays online</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">{m.inviteEmail}</p>
                    <p className="text-xs text-muted-foreground">
                      {m.accessLevel === "view_documents" ? "Can view profile, appointments & documents" : "Can view profile & appointments"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs h-7 px-2"
                      onClick={() => handleToggleActive(m)}
                    >
                      {m.active ? "Deactivate" : "Activate"}
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setEditing(m)}>
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      onClick={() => handleRemove(m._id, m.name)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {showAdd && <FamilyMemberDialog leadId={leadId} onClose={() => setShowAdd(false)} />}
      {editing && <FamilyMemberDialog leadId={leadId} member={editing} onClose={() => setEditing(null)} />}
      {ConfirmDialog}
    </div>
  );
}
