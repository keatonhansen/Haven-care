import { cn } from "@/lib/utils.ts";

type Props = { items: readonly { key: string; label: string }[]; selected: Set<string>; onToggle: (k: string) => void };

/** Toggleable chips for picking training subjects. */
export default function ChipGrid({ items, selected, onToggle }: Props) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((i) => (
        <button
          key={i.key}
          type="button"
          onClick={() => onToggle(i.key)}
          aria-pressed={selected.has(i.key)}
          className={cn(
            "rounded-full border px-3 py-1.5 text-xs transition-colors cursor-pointer",
            selected.has(i.key) ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted",
          )}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}
