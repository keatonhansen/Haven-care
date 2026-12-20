import { NavLink } from "react-router-dom";
import { Bell, LayoutDashboard, Menu, Pill, UserCheck, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils.ts";

const TABS: { to: string; label: string; icon: LucideIcon; exact?: boolean }[] = [
  { to: "/", label: "Today", icon: LayoutDashboard, exact: true },
  { to: "/residents", label: "Residents", icon: UserCheck },
  { to: "/medications", label: "Med Pass", icon: Pill },
  { to: "/notifications", label: "Alerts", icon: Bell },
];

const tabClass = (active: boolean) =>
  cn(
    "relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer transition-colors",
    active ? "text-primary" : "text-muted-foreground hover:text-foreground",
  );

/** Five-tab bar on phones. "More" opens the full menu. */
export default function MobileBottomNav({ onMore, alertCount }: { onMore: () => void; alertCount: number }) {
  return (
    <nav aria-label="Main" className="no-print fixed inset-x-0 bottom-0 z-40 flex border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden">
      {TABS.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.exact} className={({ isActive }) => tabClass(isActive)}>
          {({ isActive }) => (
            <>
              <span className="relative">
                <t.icon className={cn("size-5", isActive && "stroke-[2.5]")} aria-hidden />
                {t.to === "/notifications" && alertCount > 0 && (
                  <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground">
                    {alertCount > 99 ? "99+" : alertCount}
                  </span>
                )}
              </span>
              {t.label}
            </>
          )}
        </NavLink>
      ))}
      <button type="button" onClick={onMore} className={tabClass(false)}>
        <Menu className="size-5" aria-hidden />More
      </button>
    </nav>
  );
}
