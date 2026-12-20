import type { ComponentProps, ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { STATUS_ICONS, STATUS_TONES, STATUS_TONE_LABELS, type StatusTone } from "@/lib/status-tones.ts";

type BadgeProps = {
  tone: StatusTone;
  children: ReactNode;
  /** Strong fill for the single most urgent item in a group */
  solid?: boolean;
  /** Replace the tone's default icon when a more specific one helps (e.g. a pill for meds) */
  icon?: LucideIcon;
  size?: "sm" | "md";
  className?: string;
} & Omit<ComponentProps<"span">, "children">;

/** Pill that always pairs the tone colour with an icon and a hidden label, so status never relies on colour. */
export function StatusBadge({ tone, children, solid = false, icon, size = "sm", className, ...rest }: BadgeProps) {
  const Icon = icon ?? STATUS_ICONS[tone];
  const t = STATUS_TONES[tone];
  return (
    <span
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1 rounded-full border font-semibold whitespace-nowrap",
        size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs",
        solid ? t.solid : t.soft,
        className,
      )}
      {...rest}
    >
      <Icon className={cn("shrink-0", size === "sm" ? "size-3" : "size-3.5", !solid && t.icon)} aria-hidden />
      <span className="sr-only">{STATUS_TONE_LABELS[tone]}: </span>
      {children}
    </span>
  );
}

type BannerProps = {
  tone: StatusTone;
  children: ReactNode;
  icon?: LucideIcon;
  /** Makes the whole banner a link, with the action text on the right */
  to?: string;
  action?: ReactNode;
  className?: string;
};

/** Full-width notice: pale fill, dark text, a tone icon and an optional link. */
export function StatusBanner({ tone, children, icon, to, action, className }: BannerProps) {
  const Icon = icon ?? STATUS_ICONS[tone];
  const t = STATUS_TONES[tone];
  const body = (
    <>
      <Icon className={cn("size-4 shrink-0", t.icon)} aria-hidden />
      <div className="min-w-0 flex-1 text-sm">
        <span className="sr-only">{STATUS_TONE_LABELS[tone]}: </span>
        {children}
      </div>
      {action && (
        <span className="flex shrink-0 items-center gap-0.5 text-xs font-semibold underline-offset-2 group-hover:underline">
          {action}
          {to && <ChevronRight className="size-3.5" aria-hidden />}
        </span>
      )}
    </>
  );
  const base = cn(
    "group flex min-h-11 items-center gap-3 rounded-xl border px-3 py-2.5",
    t.soft,
    to && "cursor-pointer transition-[filter] hover:brightness-[0.97]",
    className,
  );
  return to ? (
    <Link to={to} className={base}>
      {body}
    </Link>
  ) : (
    <div role="status" className={base}>
      {body}
    </div>
  );
}
