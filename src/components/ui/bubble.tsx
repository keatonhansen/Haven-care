import type { ComponentProps } from "react";
import { cn } from "@/lib/utils.ts";

type Align = "start" | "end";

export function Message({ align = "start", className, ...props }: ComponentProps<"div"> & { align?: Align }) {
  return <div className={cn("flex w-full", align === "end" ? "justify-end" : "justify-start", className)} {...props} />;
}

export function MessageContent({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex max-w-[85%] flex-col gap-1.5", className)} {...props} />;
}

export function Bubble({
  align = "start",
  variant = "muted",
  className,
  ...props
}: ComponentProps<"div"> & { align?: Align; variant?: "default" | "muted" }) {
  return (
    <div
      className={cn(
        "rounded-2xl px-4 py-2.5 text-sm leading-relaxed break-words",
        variant === "default" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
        align === "end" ? "rounded-br-md" : "rounded-bl-md",
        className,
      )}
      {...props}
    />
  );
}

// Markdown output: keep paragraphs and lists readable inside the bubble
export function BubbleContent({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "[&_a]:underline [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:pt-2 [&_ul]:list-disc [&_ul]:pl-5 [&_pre]:overflow-x-auto",
        className,
      )}
      {...props}
    />
  );
}
