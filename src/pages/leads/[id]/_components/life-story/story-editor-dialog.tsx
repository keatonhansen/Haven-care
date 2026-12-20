import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { LIMITS, SECTIONS, type StorySections } from "@/convex/lifeStoryLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import type { LifeStoryView } from "./life-story-lib.ts";

export default function StoryEditorDialog({ leadId, view, onClose }: { leadId: Id<"leads">; view: LifeStoryView; onClose: () => void }) {
  const save = useMutation(api.lifeStory.save);
  const [preferredName, setPreferredName] = useState(view.story?.preferredName ?? "");
  const [sections, setSections] = useState<StorySections>(view.story?.sections ?? {});
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await save({ leadId, preferredName, sections });
      toast.success("Life story saved");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't save the life story"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{view.resident.firstName}'s life story</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ls-name">Likes to be called</Label>
            <Input id="ls-name" value={preferredName} maxLength={LIMITS.preferredName}
              onChange={(e) => setPreferredName(e.target.value)} placeholder="Bea, Mrs. Hale, Grandma" />
          </div>
          {SECTIONS.map((s) => (
            <div key={s.key} className="space-y-1.5">
              <Label htmlFor={`ls-${s.key}`}>{s.label}</Label>
              <Textarea id={`ls-${s.key}`} rows={3} maxLength={LIMITS.section} placeholder={s.hint}
                value={sections[s.key] ?? ""}
                onChange={(e) => setSections((prev) => ({ ...prev, [s.key]: e.target.value }))} />
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={handleSave} disabled={saving} className="cursor-pointer">{saving ? "Saving..." : "Save story"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
