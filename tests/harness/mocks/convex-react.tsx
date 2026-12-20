// Stand-in for "convex/react" that calls the harness server instead of a Convex deployment.
import { useEffect, useState, useCallback } from "react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";

const as = new URLSearchParams(location.search).get("as") ?? "admin";
const bus = new EventTarget();
async function call(kind: string, ref: any, args: any) {
  const r = await fetch(`/rpc?as=${as}`, { method: "POST", body: JSON.stringify({ fn: getFunctionName(ref), kind, args: args ?? {} }) });
  const j = await r.json();
  if (j.error) {
    (window as any).__harnessErrors = [...((window as any).__harnessErrors ?? []), { fn: getFunctionName(ref), ...j.error }];
    if (j.error.data) throw new ConvexError(j.error.data);
    throw new Error(j.error.message);
  }
  return j.value;
}
export class ConvexReactClient { constructor(_: string) {} }
export function ConvexProvider({ children }: any) { return children; }
export function useConvexAuth() { return { isLoading: false, isAuthenticated: as !== "anon" }; }
export function useQuery(ref: any, args?: any) {
  const skip = args === "skip";
  const key = skip ? "skip" : JSON.stringify(args ?? {});
  const [value, setValue] = useState<any>(undefined);
  useEffect(() => {
    if (skip) { setValue(undefined); return; }
    let alive = true;
    const run = () => call("query", ref, JSON.parse(key)).then((v) => alive && setValue(v), (e) => { console.error("query failed", getFunctionName(ref), e); });
    run();
    const id = setInterval(run, 1500);
    bus.addEventListener("changed", run);
    return () => { alive = false; clearInterval(id); bus.removeEventListener("changed", run); };
  }, [getFunctionName(ref), key]);
  return value;
}
export function useMutation(ref: any) {
  return useCallback(async (args?: any) => {
    try { return await call("mutation", ref, args); } finally { bus.dispatchEvent(new Event("changed")); }
  }, [getFunctionName(ref)]);
}
export const useAction = useMutation;
