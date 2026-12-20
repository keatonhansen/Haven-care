import { useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Guard } from "../lib/Guard";
import { href, useRoute } from "../lib/route";
import { saveSessionId, useSession } from "../lib/session";
import { AuditScreen, NotificationsScreen, StaffScreen } from "./Admin";
import { MarScreen, MedPassScreen } from "./Emar";
import { NewResidentScreen, ResidentRecord, ResidentsScreen } from "./Residents";

const ROLE_LABEL: Record<string, string> = {
  corporate: "Corporate", admin: "Administrator", nurse: "Nurse", med_tech: "Med tech", caregiver: "Caregiver", sales: "Sales",
};
export const roleLabel = (r: string | null | undefined) => (r ? ROLE_LABEL[r] ?? r : "No role");

export function Shell() {
  const { sessionId, can, user } = useSession();
  const route = useRoute();
  const lock = useMutation(api.sessions.lock);
  const end = useMutation(api.sessions.end);
  const { signOut } = useAuthActions();
  const notes = useQuery(api.staff.myNotifications, { sessionId }) ?? [];
  const unread = notes.filter((n: { readAt?: number }) => !n.readAt).length;
  const [section = can("resident.list") ? "residents" : can("emar.use") ? "medpass" : "notifications"] = route;

  const nav: { key: string; label: string; show: boolean; badge?: number }[] = [
    { key: "residents", label: "Residents", show: can("resident.list") },
    { key: "medpass", label: "Med pass", show: can("emar.use") },
    { key: "audit", label: "Audit log", show: can("audit.view") },
    { key: "staff", label: "Staff", show: can("staff.manage") },
    { key: "notifications", label: "Alerts", show: true, badge: unread },
  ];

  return (
    <div className="app">
      <header className="topbar no-print">
        <a className="brand" href={href("residents")}>Haven</a>
        <nav aria-label="Main">
          {nav.filter((n) => n.show).map((n) => (
            <a key={n.key} href={href(n.key)} className={section === n.key ? "active" : ""} aria-current={section === n.key ? "page" : undefined}>
              {n.label}{n.badge ? <span className="badge alert" aria-label={`${n.badge} unread`}>{n.badge}</span> : null}
            </a>
          ))}
        </nav>
        <div className="who">
          <span>{user.name} · {roleLabel(user.role)}</span>
          <button className="btn small" onClick={() => void lock({ sessionId })}>Lock</button>
          <button className="btn small" onClick={async () => { await end({ sessionId }).catch(() => {}); saveSessionId(null); await signOut(); }}>Sign out</button>
        </div>
      </header>
      <main className="content">
        <Guard resetKey={route.join("/")} onCode={(c) => {
          // Queries can't see time pass, so flip the session state here and let the gate take over.
          if (c === "LOCKED") void lock({ sessionId }).catch(() => {});
          if (c === "EXPIRED") void end({ sessionId }).catch(() => {});
        }}>
          <Route route={route} section={section} />
        </Guard>
      </main>
    </div>
  );
}

function Route({ route, section }: { route: string[]; section: string }) {
  const { can } = useSession();
  switch (section) {
    case "residents":
      if (route[1] === "new") return <NewResidentScreen />;
      if (route[1]) return <ResidentRecord key={route[1]} residentId={route[1] as Id<"residents">} />;
      return <ResidentsScreen />;
    case "medpass": return <MedPassScreen />;
    case "mar": return <MarScreen residentId={route[1] as Id<"residents">} month={route[2] ?? new Date().toISOString().slice(0, 7)} />;
    case "audit": return <AuditScreen />;
    case "staff": return <StaffScreen />;
    case "notifications": return <NotificationsScreen />;
    default: return <p>{can("resident.list") ? "Page not found." : "Nothing to show for your role yet."}</p>;
  }
}
