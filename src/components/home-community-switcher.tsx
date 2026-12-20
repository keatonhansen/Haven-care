import { useQuery } from "convex/react";
import { Check, ChevronsUpDown } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";

/** Sidebar subtitle. Corporate users click it to change the community every page opens on. */
export default function HomeCommunitySwitcher({ fallbackName }: { fallbackName: string }) {
  const { isCorporate, homeId, choose } = useHomeCommunity();
  const locations = useQuery(api.locations.list, isCorporate ? {} : "skip");

  if (!isCorporate) return <p className="text-sidebar-foreground/50 text-xs truncate">{fallbackName}</p>;

  const current = locations?.find((l) => l._id === homeId)?.name ?? "All Locations";
  const options = [{ id: undefined, name: "All Locations" }, ...(locations ?? []).map((l) => ({ id: l._id, name: l.name }))];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Switch community"
        className="flex items-center gap-1 text-xs text-sidebar-foreground/70 hover:text-sidebar-foreground cursor-pointer max-w-full rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
      >
        <span className="truncate">{current}</span>
        <ChevronsUpDown className="w-3 h-3 shrink-0 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">Pages open on</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {options.map((o) => (
          <DropdownMenuItem key={o.id ?? "all"} onSelect={() => choose(o.id)} className="cursor-pointer">
            <span className="flex-1 truncate">{o.name}</span>
            {o.id === homeId && <Check className="w-4 h-4 text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
