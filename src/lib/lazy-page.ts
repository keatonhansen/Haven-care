import { lazy, type ComponentType } from "react";

const RELOAD_KEY = "chunk-reload-at";

/**
 * Lazy-loads a page so its code is only downloaded when opened.
 * After a new publish, old page files no longer exist; reload once to pick up the new build.
 */
export function lazyPage(load: () => Promise<{ default: ComponentType }>) {
  return lazy(async () => {
    try {
      return await load();
    } catch (err) {
      const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
      if (Date.now() - last > 10_000) {
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
        window.location.reload();
        // Keep suspense showing while the page reloads
        return new Promise<never>(() => {});
      }
      throw err;
    }
  });
}
