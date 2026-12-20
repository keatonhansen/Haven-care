import { useRef, useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.js";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty.tsx";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { MessageSquare, Plus, Pencil, Trash2, EyeOff, Eye, Heart, Activity, Star, Bell, Info, ImagePlus, X } from "lucide-react";
import { format } from "date-fns";

const CATEGORY_CONFIG = {
  general: { label: "General", Icon: Info, color: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300" },
  health: { label: "Health", Icon: Heart, color: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300" },
  activity: { label: "Activity", Icon: Activity, color: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300" },
  milestone: { label: "Milestone", Icon: Star, color: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300" },
  reminder: { label: "Reminder", Icon: Bell, color: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300" },
} as const;

type Category = Doc<"family_updates">["category"];

function UpdateDialog({
  leadId,
  update,
  onClose,
}: {
  leadId: Id<"leads">;
  update?: Doc<"family_updates"> & { photoUrl?: string | null };
  onClose: () => void;
}) {
  const post = useMutation(api.familyPortal.postFamilyUpdate);
  const edit = useMutation(api.familyPortal.editFamilyUpdate);
  const generateUploadUrl = useMutation(api.familyPortal.generateUpdatePhotoUploadUrl);
  const [content, setContent] = useState(update?.content ?? "");
  const [category, setCategory] = useState<Category>(update?.category ?? "general");
  const [visibleToFamily, setVisibleToFamily] = useState(update?.visibleToFamily ?? true);
  const [saving, setSaving] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(update?.photoUrl ?? null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handlePhotoSelect = (file: File | null) => {
    setPhotoFile(file);
    setRemovePhoto(false);
    if (file) {
      setPhotoPreview(URL.createObjectURL(file));
    }
  };

  const handleRemovePhoto = () => {
    setPhotoFile(null);
    setPhotoPreview(null);
    setRemovePhoto(true);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSave = async () => {
    if (!content.trim()) { toast.error("Content is required"); return; }
    setSaving(true);
    try {
      let photoStorageId: Id<"_storage"> | undefined;
      if (photoFile) {
        const uploadUrl = await generateUploadUrl();
        const result = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": photoFile.type },
          body: photoFile,
        });
        if (!result.ok) throw new Error("Photo upload failed");
        const { storageId } = await result.json();
        photoStorageId = storageId as Id<"_storage">;
      }

      if (update) {
        await edit({
          id: update._id,
          content: content.trim(),
          category,
          visibleToFamily,
          photoStorageId: removePhoto ? undefined : photoStorageId ?? update.photoStorageId,
        });
        toast.success("Update saved");
      } else {
        await post({ leadId, content: content.trim(), category, visibleToFamily, photoStorageId });
        toast.success("Update posted");
      }
      onClose();
    } catch {
      toast.error("Failed to save update");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{update ? "Edit Update" : "Post Family Update"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Category</Label>
            <Select value={category} onValueChange={(v) => setCategory(v as Category)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.entries(CATEGORY_CONFIG) as [Category, typeof CATEGORY_CONFIG[Category]][]).map(([k, v]) => (
                  <SelectItem key={k} value={k}>{v.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Update <span className="text-destructive">*</span></Label>
            <Textarea
              rows={4}
              placeholder="Write a brief update for the family about their loved one..."
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Photo (optional)</Label>
            {photoPreview ? (
              <div className="relative w-full h-36 rounded-lg overflow-hidden border">
                <img src={photoPreview} alt="Update attachment" className="w-full h-full object-cover" />
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  className="absolute top-2 right-2 h-7 w-7"
                  onClick={handleRemovePhoto}
                >
                  <X className="w-3.5 h-3.5" />
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="secondary"
                className="w-full gap-2"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImagePlus className="w-4 h-4" /> Attach a photo
              </Button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handlePhotoSelect(e.target.files?.[0] ?? null)}
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="visible"
              checked={visibleToFamily}
              onChange={(e) => setVisibleToFamily(e.target.checked)}
              className="rounded"
            />
            <label htmlFor="visible" className="text-sm cursor-pointer">
              Visible to family in portal
            </label>
          </div>
          {!visibleToFamily && (
            <p className="text-xs text-muted-foreground bg-muted rounded-lg p-2">
              This update is saved as an internal note and won&apos;t appear in the family portal.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? "Saving..." : update ? "Save Changes" : "Post Update"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function FamilyUpdatesTab({ leadId }: { leadId: Id<"leads"> }) {
  const updates = useQuery(api.familyPortal.listUpdatesForLead, { leadId });
  const deleteUpdate = useMutation(api.familyPortal.deleteFamilyUpdate);
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<(Doc<"family_updates"> & { photoUrl?: string | null }) | null>(null);
  const { confirm, ConfirmDialog } = useConfirm();

  const handleDelete = async (id: Id<"family_updates">) => {
    const ok = await confirm({ title: "Delete this family update?", destructive: true, confirmLabel: "Delete" });
    if (!ok) return;
    try {
      await deleteUpdate({ id });
      toast.success("Update deleted");
    } catch {
      toast.error("Failed to delete");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium">Family Updates</p>
          <p className="text-xs text-muted-foreground">Brief notes visible to family in the portal</p>
        </div>
        <Button size="sm" onClick={() => setShowAdd(true)} className="gap-1">
          <Plus className="w-3.5 h-3.5" /> Post Update
        </Button>
      </div>

      {updates === undefined ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
      ) : updates.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><MessageSquare /></EmptyMedia>
            <EmptyTitle>No updates yet</EmptyTitle>
            <EmptyDescription>Post a brief update for the family to see in their portal.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={() => setShowAdd(true)}>Post First Update</Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="space-y-3">
          {updates.map((u) => {
            const cfg = CATEGORY_CONFIG[u.category];
            const CatIcon = cfg.Icon;
            return (
              <Card key={u._id}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2 flex-1 min-w-0">
                      <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${cfg.color}`}>
                        <CatIcon className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${cfg.color}`}>{cfg.label}</span>
                          {!u.visibleToFamily && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground flex items-center gap-1">
                              <EyeOff className="w-3 h-3" /> Internal
                            </span>
                          )}
                          {u.visibleToFamily && (
                            <span className="text-xs text-muted-foreground flex items-center gap-1">
                              <Eye className="w-3 h-3" /> Visible to family
                            </span>
                          )}
                        </div>
                        <p className="text-sm">{u.content}</p>
                        {u.photoUrl && (
                          <img
                            src={u.photoUrl}
                            alt="Update attachment"
                            className="mt-2 w-full max-w-xs h-32 object-cover rounded-lg border"
                          />
                        )}
                        <p className="text-xs text-muted-foreground mt-1">
                          {u.posterName} · {format(new Date(u._creationTime), "MMM d, h:mm a")}
                          {u.editedAt && " (edited)"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setEditing(u)}>
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive hover:text-destructive"
                        onClick={() => handleDelete(u._id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {showAdd && <UpdateDialog leadId={leadId} onClose={() => setShowAdd(false)} />}
      {editing && <UpdateDialog leadId={leadId} update={editing} onClose={() => setEditing(null)} />}
      {ConfirmDialog}
    </div>
  );
}
