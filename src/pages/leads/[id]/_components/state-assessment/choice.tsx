import { cn } from "@/lib/utils.ts";

/** A row of pill buttons for picking one value; used for ADL levels and similar short choices. */
export default function Choice<K extends string>({
  options, value, onChange, disabled, label,
}: {
  options: Record<K, string>;
  value: K | undefined;
  onChange: (v: K) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {(Object.keys(options) as K[]).map((k) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          disabled={disabled}
          onClick={() => onChange(k)}
          className={cn(
            "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer disabled:cursor-default",
            value === k
              ? "border-primary bg-primary text-primary-foreground"
              : "bg-background text-muted-foreground hover:text-foreground hover:bg-muted disabled:hover:bg-background",
          )}
        >
          {options[k]}
        </button>
      ))}
    </div>
  );
}
