import { createContext, useContext, useEffect, useRef, type ComponentProps, type RefObject } from "react";
import { cn } from "@/lib/utils.ts";

type ScrollerCtx = { viewport: RefObject<HTMLDivElement | null>; autoScroll: boolean };
const Ctx = createContext<ScrollerCtx | null>(null);

function useScroller() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("MessageScroller parts must be inside MessageScrollerProvider");
  return ctx;
}

/** Holds the scroll area; with autoScroll it follows new content unless the user scrolled up. */
export function MessageScrollerProvider({ autoScroll = false, children }: { autoScroll?: boolean; children: React.ReactNode }) {
  const viewport = useRef<HTMLDivElement | null>(null);
  return <Ctx.Provider value={{ viewport, autoScroll }}>{children}</Ctx.Provider>;
}

export function MessageScroller({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("relative min-h-0 flex-1", className)} {...props} />;
}

export function MessageScrollerViewport({ className, ...props }: ComponentProps<"div">) {
  const { viewport } = useScroller();
  return <div ref={viewport} className={cn("absolute inset-0 overflow-y-auto", className)} {...props} />;
}

export function MessageScrollerContent({ className, ...props }: ComponentProps<"div">) {
  const { viewport, autoScroll } = useScroller();
  const content = useRef<HTMLDivElement | null>(null);
  const pinned = useRef(true);

  // Follow streaming text: content grows without React telling us, so watch its size.
  useEffect(() => {
    const view = viewport.current;
    const inner = content.current;
    if (!autoScroll || !view || !inner) return;
    const onScroll = () => {
      pinned.current = view.scrollHeight - view.scrollTop - view.clientHeight < 80;
    };
    const observer = new ResizeObserver(() => {
      if (pinned.current) view.scrollTop = view.scrollHeight;
    });
    view.addEventListener("scroll", onScroll);
    observer.observe(inner);
    view.scrollTop = view.scrollHeight;
    return () => {
      view.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, [viewport, autoScroll]);

  return <div ref={content} className={cn("flex flex-col gap-3 p-4", className)} {...props} />;
}

export function MessageScrollerItem({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("w-full", className)} {...props} />;
}
