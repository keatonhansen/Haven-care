import { useState } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * A one-time value passed in the page address (for example `?new=1` from a quick action).
 * Returns the value and a function that removes it, so closing the form doesn't reopen it.
 */
export function useLinkParam(name: string): [string | null, () => void] {
  const [params, setParams] = useSearchParams();
  const clear = () =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.delete(name);
      return next;
    }, { replace: true });
  return [params.get(name), clear];
}

/** A search box pre-filled from `?q=` (search results link here), then typed over freely. */
export function useLinkedSearch(): [string, (value: string) => void] {
  const [linked, clearLinked] = useLinkParam("q");
  const [typed, setTyped] = useState("");
  const set = (value: string) => {
    setTyped(value);
    if (linked !== null) clearLinked();
  };
  return [linked ?? typed, set];
}
