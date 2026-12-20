import { useRef, useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { toast } from "sonner";
import { Camera } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import NameAvatar from "@/components/name-avatar.tsx";
import { cn } from "@/lib/utils.ts";

type Props = {
  leadId: Id<"leads">;
  name: string;
  /** "sm" for the pinned header, "lg" for the Overview card */
  size?: "sm" | "lg";
  /** Shows a "Change photo" button; the header photo is read-only */
  editable?: boolean;
};

const SIZES = { sm: "size-11 sm:size-14 text-sm sm:text-base", lg: "size-24 text-2xl" };

export default function ProfilePhoto({ leadId, name, size = "lg", editable = false }: Props) {
  const photoUrl = useQuery(api.residentProfile.getPhotoUrl, { leadId });
  const generateUploadUrl = useMutation(api.residentProfile.generatePhotoUploadUrl);
  const savePhoto = useMutation(api.residentProfile.saveProfilePhoto);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    setPreview(objectUrl);
    setUploading(true);
    try {
      const uploadUrl = await generateUploadUrl();
      const result = await fetch(uploadUrl, { method: "POST", headers: { "Content-Type": file.type }, body: file });
      const { storageId } = (await result.json()) as { storageId: Id<"_storage"> };
      await savePhoto({ leadId, storageId });
      toast.success("Profile photo updated");
    } catch {
      toast.error("Failed to upload photo");
      setPreview(null);
    } finally {
      setUploading(false);
      URL.revokeObjectURL(objectUrl);
      e.target.value = "";
    }
  };

  const displayUrl = preview ?? photoUrl;
  const sizeClass = SIZES[size];

  const photo =
    photoUrl === undefined && !preview ? (
      <Skeleton className={cn("shrink-0 rounded-full", sizeClass)} />
    ) : displayUrl ? (
      <img src={displayUrl} alt={name} className={cn("shrink-0 rounded-full border-2 border-border object-cover", sizeClass)} />
    ) : (
      <NameAvatar name={name} className={sizeClass} />
    );

  if (!editable) return photo;
  return (
    <div className="flex flex-col items-center gap-2">
      {photo}
      <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading} className="cursor-pointer">
        <Camera className="size-3.5" /> {uploading ? "Uploading..." : "Change photo"}
      </Button>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} aria-label="Upload profile photo" />
    </div>
  );
}
