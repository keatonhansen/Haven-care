import { useEffect } from "react";

/**
 * Downloads page code in the background once the browser is idle,
 * so those pages open instantly and keep working offline.
 */
export function usePreloadPages(loaders: Array<() => Promise<unknown>>) {
  useEffect(() => {
    const run = () => loaders.forEach((load) => void load().catch(() => {}));
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(run, { timeout: 5000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(run, 2000);
    return () => clearTimeout(id);
    // Loaders are static module imports; run once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
