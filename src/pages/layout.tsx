import { Outlet, NavLink, useLocation } from "react-router-dom";
import { NAV_GROUPS, groupForPath, navItemFor, type NavBadge, type NavItem } from "./_lib/nav-items.ts";
import { useNavAccess } from "./_lib/use-nav-access.ts";
import { useNavFavorites } from "@/hooks/use-nav-favorites.ts";
import { usePermissions } from "@/hooks/use-permissions.ts";
import { useConvexAuth, useQuery } from "convex/react";
import StaffAuthGate from "@/components/offline/staff-auth-gate.tsx";
import OfflineBanner from "@/components/offline/offline-banner.tsx";
import { api } from "@/convex/_generated/api.js";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Building2, ChevronRight, Menu, Search, Star, X } from "lucide-react";
import { lazy, Suspense, useState, useEffect, useMemo } from "react";
import PageLoading from "@/components/page-loading.tsx";
import { useCurrentUserCached } from "@/hooks/use-current-user-cached.ts";
import { cn } from "@/lib/utils.ts";
import NameAvatar from "@/components/name-avatar.tsx";
import { format } from "date-fns";
import { Button } from "@/components/ui/button.tsx";
import NotificationBell from "@/components/notifications/notification-bell.tsx";
import GlobalSearch from "@/components/global-search/global-search.tsx";
import HomeCommunitySwitcher from "@/components/home-community-switcher.tsx";
import FeatureOff from "@/components/feature-off.tsx";
import { useFeatures } from "@/hooks/use-features.ts";
import SessionGate from "@/components/security/session-gate.tsx";
import SharedDeviceToggle from "@/components/auto-lock/shared-device-toggle.tsx";
import ShiftStatusBar from "@/components/shift-status-bar.tsx";
import MobileBottomNav from "@/components/mobile-bottom-nav.tsx";
import QuickAssignDrawer from "@/components/quick-assign/quick-assign-drawer.tsx";
import { QuickAssignCtx } from "@/components/quick-assign/quick-assign-context.ts";
// Chat bubble isn't needed to show the page; load it separately
const SupportChatbot = lazy(() => import("@/components/support-chatbot.tsx"));

const BADGE_COLOR: Record<NavBadge, string> = {
  messages: "bg-primary text-primary-foreground",
  announcements: "bg-amber-700 text-white",
  notifications: "bg-red-600 text-white",
  familyMessages: "bg-green-700 text-white",
  dataHealth: "bg-red-600 text-white"
};

function CountBadge({ count, className }: {count: number;className: string;}) {
  if (count <= 0) return null;
  return (
    <span className={cn("min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center", className)}>
      {count > 99 ? "99+" : count}
    </span>);

}

type Favorites = ReturnType<typeof useNavFavorites>;

function NavRow({ item, counts, onClose, nested, favorites }: {item: NavItem;counts: Record<NavBadge, number>;onClose?: () => void;nested?: boolean;favorites: Favorites;}) {
  const starred = favorites.isStarred(item.to);
  // Dashboard is always first in the menu, so it isn't starrable
  const starrable = item.to !== "/";
  return (
    <div className="group relative">
      <NavLink
        to={item.to}
        end={item.exact}
        onClick={onClose}
        className={({ isActive }) => cn(
          "flex items-center gap-3 px-3 py-2 max-md:min-h-11 rounded-lg text-sm font-medium transition-colors",
          nested && "pl-9",
          starrable && "pr-9",
          isActive ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent/50"
        )}>
        <item.icon className="w-4 h-4 shrink-0" />
        <span className="flex-1 truncate">{item.label}</span>
        {item.badge && <CountBadge count={counts[item.badge]} className={BADGE_COLOR[item.badge]} />}
      </NavLink>
      {starrable &&
      <button
        type="button"
        onClick={() => favorites.toggle(item.to)}
        aria-label={starred ? `Unstar ${item.label}` : `Star ${item.label}`}
        aria-pressed={starred}
        className={cn(
          "absolute right-1.5 top-1/2 -translate-y-1/2 p-1 max-md:p-2.5 max-md:right-0 rounded-md cursor-pointer transition-opacity hover:bg-sidebar-accent",
          starred ? "text-amber-700 opacity-100" : "text-sidebar-foreground/50 opacity-40 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100"
        )}>
        <Star className={cn("w-3.5 h-3.5", starred && "fill-current")} />
      </button>
      }
    </div>);

}

function Sidebar({ mobile, onClose }: {mobile?: boolean;onClose?: () => void;}) {
  const currentUser = useCurrentUserCached();
  const locations = useQuery(api.locations.list);
  const msgUnread = useQuery(api.messaging.unreadCount, {});
  const announcementsUnread = useQuery(api.announcements.unreadCount, {});
  const notificationsUnread = useQuery(api.notifications.unreadCount);
  const familyMsgUnread = useQuery(api.familyMessaging.staffUnreadCount, {});
  // Only people who review records get the data health badge; skip the query for everyone else
  const canSeeDataHealth = usePermissions().can("data_health", "edit");
  const dataHealthCount = useQuery(
    api.dataHealth.issueCount,
    canSeeDataHealth ? { today: format(new Date(), "yyyy-MM-dd") } : "skip"
  );

  const { pathname } = useLocation();
  const { canOpen } = useNavAccess();
  const favorites = useNavFavorites();
  // Pages turned off, or outside this person's access, drop out of the menu; empty groups disappear
  const groups = NAV_GROUPS
    .map((g) => ({ ...g, items: g.items.filter(canOpen) }))
    .filter((g) => g.items.length > 0);
  const starredItems = favorites.paths.map(navItemFor).filter((i): i is NavItem => !!i && canOpen(i));
  const activeGroup = groupForPath(pathname);
  // Groups open for the current page unless the user collapsed or expanded them
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const counts: Record<NavBadge, number> = {
    messages: msgUnread ?? 0,
    announcements: announcementsUnread ?? 0,
    notifications: notificationsUnread ?? 0,
    familyMessages: familyMsgUnread ?? 0,
    dataHealth: dataHealthCount ?? 0
  };

  const userLocationName = locations?.find((l) => l._id === currentUser?.locationId)?.name;

  return (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <div className="px-6 py-5 border-b border-sidebar-border">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-sidebar-primary flex items-center justify-center shadow-sm shrink-0">
            <Building2 className="w-4.5 h-4.5 text-sidebar-primary-foreground" />
          </div>
          <div className="min-w-0">
            <p className="text-sidebar-foreground font-serif font-semibold text-base leading-tight truncate">The Abbington</p>
            <HomeCommunitySwitcher fallbackName={userLocationName ?? "St. George CRM"} />
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-auto">
        {starredItems.length > 0 &&
        <>
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">Starred</p>
            {starredItems.map((item) => <NavRow key={`star-${item.to}`} item={item} counts={counts} onClose={onClose} favorites={favorites} />)}
            <div className="h-px bg-sidebar-border my-3" />
          </>
        }
        {groups.map((group) => {
          const open = toggled[group.id] ?? group.id === activeGroup;
          const groupCount = group.items.reduce((s, i) => s + (i.badge ? counts[i.badge] : 0), 0);
          return (
            <div key={group.id}>
              <button
                type="button"
                onClick={() => setToggled((t) => ({ ...t, [group.id]: !open }))}
                aria-expanded={open}
                className={cn(
                  "w-full flex items-center gap-3 px-3 py-2 max-md:min-h-11 rounded-lg text-sm font-semibold transition-colors cursor-pointer",
                  group.id === activeGroup ? "text-sidebar-foreground" : "text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent/50"
                )}>
                
                <group.icon className="w-4 h-4 shrink-0" />
                <span className="flex-1 text-left">{group.label}</span>
                {!open && <CountBadge count={groupCount} className="bg-sidebar-primary text-sidebar-primary-foreground" />}
                <ChevronRight className={cn("w-3.5 h-3.5 shrink-0 opacity-60 transition-transform", open && "rotate-90")} />
              </button>
              {open &&
              <div className="space-y-0.5 pb-1">
                  {group.items.map((item) => <NavRow key={item.to} item={item} counts={counts} onClose={onClose} nested favorites={favorites} />)}
                </div>
              }
            </div>);

        })}
      </nav>

      {/* User */}
      <div className="px-4 py-4 border-t border-sidebar-border space-y-3">
        <SharedDeviceToggle />
        {currentUser ?
        <div className="flex items-center gap-3">
            <NameAvatar name={currentUser.name} className="size-8 text-xs" />
            <div className="min-w-0">
              <p className="text-sidebar-foreground text-sm font-medium truncate">{currentUser.name ?? "User"}</p>
              <p className="text-sidebar-foreground/50 text-xs capitalize">{currentUser.role ?? "staff"}</p>
            </div>
          </div> :

        <Skeleton className="h-8 w-full opacity-30" />
        }
      </div>
    </div>);

}

/** Blocks pages whose section is turned off for this community. */
function GuardedOutlet() {
  const { pathname } = useLocation();
  const off = useFeatures().offFeatureFor(pathname);
  return off ? <FeatureOff feature={off} /> : <Outlet />;
}

function AuthGate() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-background to-muted/40 px-4">
      <div className="text-center space-y-7 max-w-sm w-full">
        <div className="flex justify-center">
          <div className="w-16 h-16 rounded-2xl flex items-center justify-center bg-primary shadow-lg shadow-primary/20">
            <Building2 className="w-8 h-8 text-primary-foreground" />
          </div>
        </div>
        <div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight">Haven “Care all in one place”</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            Sign in to access your staff dashboard
          </p>
        </div>
        <SignInButton className="w-full" size="lg" />
      </div>
    </div>);

}

export default function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const quickAssign = useMemo(() => ({ open: () => setAssignOpen(true) }), []);
  const alertCount = useAlertCount();
  // The Staff Assistant page is a full chat, so the floating help bubble would only overlap it
  const onAssistant = useLocation().pathname === "/assistant";

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  return (
    <>
      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
      <StaffAuthGate
        loading={
        <div className="min-h-screen flex items-center justify-center">
            <Skeleton className="h-12 w-48" />
          </div>
        }
        signedOut={<AuthGate />}>
        <QuickAssignCtx.Provider value={quickAssign}>
        <div className="flex h-screen overflow-hidden bg-background">
          {/* Desktop sidebar */}
          <aside className="hidden md:flex md:w-60 flex-col bg-sidebar shrink-0">
            <Sidebar />
          </aside>

          {/* Mobile sidebar overlay */}
          {mobileOpen &&
          <div className="fixed inset-0 z-50 md:hidden">
              <div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
              <aside className="absolute left-0 top-0 bottom-0 w-64 bg-sidebar flex flex-col">
                <div className="absolute top-3 right-3">
                  <Button variant="ghost" size="icon" onClick={() => setMobileOpen(false)} className="text-sidebar-foreground/70 hover:text-sidebar-foreground">
                    <X className="w-4 h-4" />
                  </Button>
                </div>
                <Sidebar mobile onClose={() => setMobileOpen(false)} />
              </aside>
            </div>
          }

          {/* Main content */}
          <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
            {/* Mobile topbar */}
            <header className="md:hidden flex items-center gap-3 px-4 py-3 border-b bg-background">
              <Button variant="ghost" size="icon" onClick={() => setMobileOpen(true)}>
                <Menu className="w-5 h-5" />
              </Button>
              <span className="font-serif font-semibold text-base flex-1"></span>
              <Button variant="ghost" size="icon" onClick={() => setSearchOpen(true)}>
                <Search className="w-4 h-4" />
              </Button>
              <NotificationBell />
            </header>

            {/* Desktop topbar */}
            <div className="hidden md:flex items-center justify-between px-4 py-2 border-b bg-background">
              <button
                onClick={() => setSearchOpen(true)}
                className="flex items-center gap-2 text-sm text-muted-foreground bg-muted hover:bg-muted/80 transition-colors px-3 py-1.5 rounded-lg cursor-pointer">
                
                <Search className="w-3.5 h-3.5" />
                <span>Search...</span>
                <kbd className="ml-4 hidden lg:inline-flex h-5 items-center gap-1 rounded border bg-background px-1.5 text-[10px] font-medium text-muted-foreground">
                  ⌘K
                </kbd>
              </button>
              <NotificationBell />
            </div>

            <OfflineBanner />
            <ShiftStatusBar />
            <main className="flex-1 overflow-auto pb-16 md:pb-0">
              <Suspense fallback={<PageLoading />}>
                <GuardedOutlet />
              </Suspense>
            </main>
          </div>
        </div>
        <MobileBottomNav onMore={() => setMobileOpen(true)} alertCount={alertCount ?? 0} />
        <QuickAssignDrawer open={assignOpen} onOpenChange={setAssignOpen} />
        <Suspense fallback={null}>
          {!onAssistant && <SupportChatbot />}
        </Suspense>
        <SessionGate />
        </QuickAssignCtx.Provider>
      </StaffAuthGate>
    </>);

}

/** Unread alerts for the bottom nav badge; only asked once signed in. */
function useAlertCount() {
  const { isAuthenticated } = useConvexAuth();
  return useQuery(api.notifications.unreadCount, isAuthenticated ? {} : "skip");
}