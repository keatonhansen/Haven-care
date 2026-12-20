import { useFeatures } from "@/hooks/use-features.ts";
import { usePermissions } from "@/hooks/use-permissions.ts";
import { useCurrentUserCached } from "@/hooks/use-current-user-cached.ts";
import type { NavItem } from "./nav-items.ts";

/** Whether this person can open a menu page: its section is on and their access allows it. */
export function useNavAccess() {
  const me = useCurrentUserCached();
  const { offFeatureFor } = useFeatures();
  const perms = usePermissions();
  const canOpen = (item: NavItem) => {
    if (offFeatureFor(item.to)) return false;
    const need = item.needs;
    if (!need) return true;
    if ("roles" in need) return need.roles.includes(me?.role ?? "");
    // Restricted pages stay hidden until levels load, so they never flash in and out
    return perms.loaded && perms.can(need.area, need.level);
  };
  return { canOpen, loaded: perms.loaded };
}
