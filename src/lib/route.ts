import { useEffect, useState } from "react";

/** Tiny hash router: "#/residents/abc" -> ["residents", "abc"]. */
export function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const on = () => setParts(read());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return parts;
}
export const go = (...p: string[]) => { location.hash = "/" + p.map(encodeURIComponent).join("/"); };
export const href = (...p: string[]) => "#/" + p.map(encodeURIComponent).join("/");
