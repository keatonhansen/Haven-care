import { cn } from "@/lib/utils.ts";
import { avatarTone, initialsOf } from "@/lib/avatar-colors.ts";

type Props = {
  name: string | null | undefined;
  /** Seeds the colour when the shown name can change (e.g. preferred name); defaults to the name */
  colorKey?: string;
  /** Red ring for a real alarm only, e.g. a resident with a recorded allergy */
  alert?: boolean;
  className?: string;
};

/** Round initials avatar on a calm colour picked from the name. */
export default function NameAvatar({ name, colorKey, alert = false, className }: Props) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
        avatarTone(colorKey ?? name).className,
        alert && "ring-2 ring-red-600 ring-offset-2 ring-offset-card",
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
