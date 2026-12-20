import { cn } from "@/lib/utils.ts";

/** Multi-select as wrapping toggle chips. */
export default function ChipPicker({ options, value, onChange, label }: {
  options: readonly string[]; value: string[]; onChange: (next: string[]) => void; label: string;
}) {
  const toggle = (o: string) => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o]);
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o);
        return (
          <button key={o} type="button" aria-pressed={on} onClick={() => toggle(o)}
            className={cn("rounded-full border px-2.5 py-1 text-xs cursor-pointer transition-colors",
              on ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted")}>
            {o}
          </button>
        );
      })}
    </div>
  );
}
