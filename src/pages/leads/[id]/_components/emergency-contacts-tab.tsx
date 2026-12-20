import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Phone, Mail, Star, ShieldCheck } from "lucide-react";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty.tsx";

type Contact = Doc<"emergency_contacts">;

const BLANK: Omit<Contact, "_id" | "_creationTime" | "createdBy" | "leadId" | "order"> = {
  name: "",
  relationship: "",
  phone: "",
  altPhone: "",
  email: "",
  isPrimary: false,
  canMakeDecisions: false,
};

export default function EmergencyContactsTab({ leadId }: { leadId: Id<"leads"> }) {
  const contacts = useQuery(api.residentProfile.listEmergencyContacts, { leadId });
  const addContact = useMutation(api.residentProfile.addEmergencyContact);
  const updateContact = useMutation(api.residentProfile.updateEmergencyContact);
  const deleteContact = useMutation(api.residentProfile.deleteEmergencyContact);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);

  const openAdd = () => {
    setEditing(null);
    setForm({ ...BLANK });
    setOpen(true);
  };

  const openEdit = (c: Contact) => {
    setEditing(c);
    setForm({
      name: c.name,
      relationship: c.relationship,
      phone: c.phone,
      altPhone: c.altPhone ?? "",
      email: c.email ?? "",
      isPrimary: c.isPrimary,
      canMakeDecisions: c.canMakeDecisions,
    });
    setOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim() || !form.phone.trim() || !form.relationship.trim()) {
      toast.error("Name, relationship, and phone are required");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateContact({ id: editing._id, ...form, altPhone: form.altPhone || undefined, email: form.email || undefined });
        toast.success("Contact updated");
      } else {
        await addContact({ leadId, ...form, altPhone: form.altPhone || undefined, email: form.email || undefined });
        toast.success("Contact added");
      }
      setOpen(false);
    } catch {
      toast.error("Failed to save contact");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: Id<"emergency_contacts">) => {
    try {
      await deleteContact({ id });
      toast.success("Contact removed");
    } catch {
      toast.error("Failed to remove contact");
    }
  };

  const sf = (key: keyof typeof form, value: string | boolean) =>
    setForm((f) => ({ ...f, [key]: value }));

  if (contacts === undefined) return <Skeleton className="h-40 w-full" />;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Emergency Contacts</h3>
        <Button size="sm" onClick={openAdd}>
          <Plus className="w-4 h-4 mr-1" /> Add Contact
        </Button>
      </div>

      {contacts.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Phone /></EmptyMedia>
            <EmptyTitle>No emergency contacts</EmptyTitle>
            <EmptyDescription>Add contacts who should be reached in an emergency</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={openAdd}><Plus className="w-4 h-4 mr-1" /> Add Contact</Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="space-y-3">
          {contacts.map((c) => (
            <Card key={c._id}>
              <CardContent className="pt-4 pb-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium">{c.name}</span>
                      <span className="text-sm text-muted-foreground">· {c.relationship}</span>
                      {c.isPrimary && (
                        <Badge variant="secondary" className="text-xs gap-1">
                          <Star className="w-3 h-3" /> Primary
                        </Badge>
                      )}
                      {c.canMakeDecisions && (
                        <Badge variant="secondary" className="text-xs gap-1 bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                          <ShieldCheck className="w-3 h-3" /> Decision Maker
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                      <span className="flex items-center gap-1"><Phone className="w-3 h-3" />{c.phone}</span>
                      {c.altPhone && <span className="flex items-center gap-1"><Phone className="w-3 h-3" />{c.altPhone} (alt)</span>}
                      {c.email && <span className="flex items-center gap-1"><Mail className="w-3 h-3" />{c.email}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button variant="ghost" size="sm" onClick={() => openEdit(c)}><Pencil className="w-3.5 h-3.5" /></Button>
                    <Button variant="ghost" size="sm" onClick={() => handleDelete(c._id)}><Trash2 className="w-3.5 h-3.5 text-destructive" /></Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Contact" : "Add Emergency Contact"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Full Name *</Label>
                <Input value={form.name} onChange={(e) => sf("name", e.target.value)} placeholder="Jane Smith" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Relationship *</Label>
                <Input value={form.relationship} onChange={(e) => sf("relationship", e.target.value)} placeholder="Daughter" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Phone *</Label>
                <Input value={form.phone} onChange={(e) => sf("phone", e.target.value)} placeholder="(555) 555-5555" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Alt Phone</Label>
                <Input value={form.altPhone} onChange={(e) => sf("altPhone", e.target.value)} placeholder="(555) 555-5556" />
              </div>
              <div className="col-span-2 space-y-1.5">
                <Label className="text-xs">Email</Label>
                <Input value={form.email} onChange={(e) => sf("email", e.target.value)} placeholder="jane@example.com" />
              </div>
            </div>
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <Switch id="primary" checked={form.isPrimary} onCheckedChange={(v) => sf("isPrimary", v)} />
                <div>
                  <Label htmlFor="primary" className="text-sm cursor-pointer">Primary contact</Label>
                  <p className="text-xs text-muted-foreground">First person to call in an emergency</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Switch id="decisions" checked={form.canMakeDecisions} onCheckedChange={(v) => sf("canMakeDecisions", v)} />
                <div>
                  <Label htmlFor="decisions" className="text-sm cursor-pointer">Authorized decision maker</Label>
                  <p className="text-xs text-muted-foreground">Can make medical or financial decisions</p>
                </div>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>{saving ? "Saving..." : "Save"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
