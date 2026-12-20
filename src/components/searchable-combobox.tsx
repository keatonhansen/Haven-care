import { useState, type ReactNode } from "react";
import { Check, ChevronsUpDown, History } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.tsx";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { rememberRecent, useRecentIds } from "@/lib/recent-picks.ts";
import { cn } from "@/lib/utils.ts";

export type ComboOption = {
  id: string;
  label: string;
  /** Small grey text after the label (unit, role) */
  hint?: string;
  /** Optional short badge on the right, e.g. "On shift" */
  tag?: ReactNode;
};

type Props = {
  options: ComboOption[] | undefined;
  value: string | null;
  onChange: (id: string | null) => void;
  placeholder: string;
  searchPlaceholder?: string;
  emptyText?: string;
  /** Remembers picks under this key and lists them first */
  recentKey?: string;
  /** Adds a "None" row that clears the choice */
  allowClear?: boolean;
  clearLabel?: string;
  id?: string;
  className?: string;
  disabled?: boolean;
};

/** Searchable dropdown for long live lists (residents, staff, departments). Recently used first. */
export default function SearchableCombobox({
  options, value, onChange, placeholder, searchPlaceholder = "Search…", emptyText = "No matches",
  recentKey, allowClear, clearLabel = "None", id, className, disabled,
}: Props) {
  const [open, setOpen] = useState(false);
  const recentIds = useRecentIds(recentKey);

  if (options === undefined) return <Skeleton className={cn("h-10 w-full", className)} />;

  const selected = options.find((o) => o.id === value);
  const byId = new Map(options.map((o) => [o.id, o]));
  const recent = recentIds.map((r) => byId.get(r)).filter((o): o is ComboOption => !!o);
  const recentSet = new Set(recent.map((o) => o.id));
  const rest = options.filter((o) => !recentSet.has(o.id));

  const pick = (next: string | null) => {
    if (next && recentKey) rememberRecent(recentKey, next);
    onChange(next);
    setOpen(false);
  };

  const row = (o: ComboOption) => (
    // Search matches the label and hint, not the id
    <CommandItem key={o.id} value={`${o.label} ${o.hint ?? ""} ${o.id}`} onSelect={() => pick(o.id)} className="cursor-pointer">
      <Check className={cn("size-4", o.id === value ? "opacity-100" : "opacity-0")} />
      <span className="truncate">{o.label}</span>
      {o.hint && <span className="truncate text-xs text-muted-foreground">{o.hint}</span>}
      {o.tag && <span className="ml-auto shrink-0">{o.tag}</span>}
    </CommandItem>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="secondary"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn("h-10 w-full justify-between border border-input bg-transparent font-normal shadow-xs hover:bg-accent cursor-pointer max-md:min-h-11", !selected && "text-muted-foreground", className)}
        >
          <span className="truncate">{selected ? selected.label : placeholder}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            {allowClear && (
              <CommandGroup>
                <CommandItem value="__none" onSelect={() => pick(null)} className="cursor-pointer">
                  <Check className={cn("size-4", value === null ? "opacity-100" : "opacity-0")} />
                  {clearLabel}
                </CommandItem>
              </CommandGroup>
            )}
            {recent.length > 0 && (
              <CommandGroup heading={<span className="flex items-center gap-1"><History className="size-3" />Recent</span>}>
                {recent.map(row)}
              </CommandGroup>
            )}
            <CommandGroup heading={recent.length > 0 ? "All" : undefined}>{rest.map(row)}</CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
