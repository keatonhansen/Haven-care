import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  Search,
  UserCheck,
  Home,
  AlertTriangle,
  LayoutGrid,
  List,
  Utensils,
  Heart,
  Phone,
  ShieldAlert,
  Activity,
  Filter,
  HeartPulse,
  X,
} from "lucide-react";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty.tsx";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { cn } from "@/lib/utils.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { ALLERGY_STATUS_LABELS, allergyStatus, type AllergyStatus } from "@/convex/allergyLogic.ts";
import { isDnrOrDni } from "@/convex/codeStatusLogic.ts";
import { plural } from "@/lib/plural.ts";
import AllergyTag from "./_components/allergy-tag.tsx";
import NameAvatar from "@/components/name-avatar.tsx";
import CodeStatusBadge from "@/components/code-status-badge.tsx";
import { StatusBadge } from "@/components/status-badge.tsx";

type Resident = Doc<"leads">;

const ALLERGY_FILTERS: AllergyStatus[] = ["allergies", "nkda", "not_recorded"];

// Care level color mapping
const careLevelColor = (level: string | undefined): string => {
  const l = (level ?? "").toLowerCase();
  if (l.includes("memory") || l.includes("dementia")) return "bg-violet-100 text-violet-900";
  if (l.includes("skilled") || l.includes("nursing")) return "bg-sky-100 text-sky-900";
  if (l.includes("assisted") || l.includes("al")) return "bg-teal-100 text-teal-900";
  if (l.includes("independent") || l.includes("il")) return "bg-stone-200 text-stone-800";
  return "bg-muted text-muted-foreground";
};

function ResidentCard({ resident, view }: { resident: Resident; view: "grid" | "list" }) {
  const navigate = useNavigate();
  // NKDA and blank entries are not allergies; only real listed allergies raise the alert
  const hasAllergies = allergyStatus(resident.allergies) === "allergies";
  const hasDiet = !!(resident.dietaryRestrictions?.trim());
  const hasMobility = !!(resident.mobilityAids?.trim());
  // Full code is the default, so only show the badge when there is something to know
  const showDirective = !!resident.advanceDirective && resident.advanceDirective !== "full_code";
  const displayName = resident.preferredName
    ? `${resident.preferredName} ${resident.lastName}`
    : `${resident.firstName} ${resident.lastName}`;

  if (view === "list") {
    return (
      <button
        onClick={() => navigate(`/residents/${resident._id}`)}
        className="w-full text-left bg-card border rounded-xl p-4 hover:shadow-md hover:border-primary/30 transition-all cursor-pointer"
      >
        <div className="flex items-start gap-4">
          {/* Avatar */}
          <NameAvatar name={`${resident.firstName} ${resident.lastName}`} alert={hasAllergies} className="size-11" />

          {/* Main info */}
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{displayName}</span>
              {resident.unitNumber && (
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <Home className="w-3 h-3" /> Unit {resident.unitNumber}
                </span>
              )}
              {resident.careLevel && (
                <span className={cn("text-[10px] font-semibold px-1.5 py-0.5 rounded-full", careLevelColor(resident.careLevel))}>
                  {resident.careLevel}
                </span>
              )}
              {showDirective && <CodeStatusBadge status={resident.advanceDirective} className="text-[10px]" />}
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-3">
              <AllergyTag allergies={resident.allergies} />
              {hasDiet && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Utensils className="w-3 h-3" />
                  {resident.dietaryRestrictions}
                </span>
              )}
              {hasMobility && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Activity className="w-3 h-3" />
                  {resident.mobilityAids}
                </span>
              )}
              {resident.phone && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Phone className="w-3 h-3" />
                  {resident.phone}
                </span>
              )}
              {resident.poaName && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <UserCheck className="w-3 h-3" />
                  POA: {resident.poaName}
                </span>
              )}
            </div>
          </div>

          {/* Right side flags */}
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            {hasAllergies && (
              <StatusBadge tone="critical">Allergies</StatusBadge>
            )}
            {resident.primaryPhysician && (
              <span className="text-[10px] text-muted-foreground truncate max-w-[120px]">
                Dr. {resident.primaryPhysician}
              </span>
            )}
          </div>
        </div>
      </button>
    );
  }

  // Grid view
  return (
    <button
      onClick={() => navigate(`/residents/${resident._id}`)}
      className="w-full text-left bg-card border rounded-xl p-4 hover:shadow-md hover:border-primary/30 transition-all cursor-pointer flex flex-col gap-3"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <NameAvatar name={`${resident.firstName} ${resident.lastName}`} alert={hasAllergies} />
          <div>
            <p className="font-semibold text-sm leading-tight">{displayName}</p>
            {resident.unitNumber && (
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <Home className="w-3 h-3" /> Unit {resident.unitNumber}
              </p>
            )}
          </div>
        </div>
        {hasAllergies && (
          <StatusBadge tone="critical">Allergies</StatusBadge>
        )}
      </div>

      {/* Care level + directive */}
      <div className="flex flex-wrap gap-1.5">
        {resident.careLevel && (
          <span className={cn("text-[10px] font-semibold px-1.5 py-0.5 rounded-full", careLevelColor(resident.careLevel))}>
            {resident.careLevel}
          </span>
        )}
        {showDirective && <CodeStatusBadge status={resident.advanceDirective} className="text-[10px]" />}
      </div>

      {/* Divider */}
      <div className="border-t" />

      {/* Clinical flags */}
      <div className="space-y-1.5">
        <AllergyTag allergies={resident.allergies} />
        {hasDiet && (
          <div className="flex items-start gap-1.5">
            <Utensils className="w-3 h-3 text-muted-foreground mt-0.5 shrink-0" />
            <span className="text-xs text-muted-foreground leading-tight">{resident.dietaryRestrictions}</span>
          </div>
        )}
        {hasMobility && (
          <div className="flex items-start gap-1.5">
            <Activity className="w-3 h-3 text-muted-foreground mt-0.5 shrink-0" />
            <span className="text-xs text-muted-foreground leading-tight">{resident.mobilityAids}</span>
          </div>
        )}
      </div>

      {/* Footer */}
      {(resident.poaName || resident.phone) && (
        <>
          <div className="border-t" />
          <div className="space-y-1">
            {resident.phone && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Phone className="w-3 h-3" /> {resident.phone}
              </div>
            )}
            {resident.poaName && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <UserCheck className="w-3 h-3" />
                <span>POA: {resident.poaName}</span>
              </div>
            )}
          </div>
        </>
      )}
    </button>
  );
}

export default function Residents() {
  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list);
  const isCorporate = currentUser?.role === "corporate";
  const { filterValue: locationFilter, setFilter: setLocationFilter } = useHomeCommunity();
  const leads = useQuery(
    api.leads.list,
    isCorporate && locationFilter !== "all"
      ? { stage: "moved_in", locationId: locationFilter as Id<"locations"> }
      : { stage: "moved_in" },
  );
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"grid" | "list">("list");
  const [filterCareLevel, setFilterCareLevel] = useState("all");
  const [filterAllergies, setFilterAllergies] = useState("all");
  const [filterDirective, setFilterDirective] = useState("all");
  const [sortBy, setSortBy] = useState<"name" | "unit" | "care_level">("name");

  const careLevels = useMemo(() => {
    if (!leads) return [];
    const levels = new Set(leads.map((r) => r.careLevel).filter(Boolean) as string[]);
    return Array.from(levels).sort();
  }, [leads]);

  const activeFilters =
    (filterCareLevel !== "all" ? 1 : 0) +
    (filterAllergies !== "all" ? 1 : 0) +
    (filterDirective !== "all" ? 1 : 0);

  const filtered = useMemo(() => {
    if (!leads) return [];
    let result = leads.filter((r) => {
      const name = `${r.firstName} ${r.lastName} ${r.preferredName ?? ""}`.toLowerCase();
      const matchSearch =
        name.includes(search.toLowerCase()) ||
        (r.unitNumber ?? "").toLowerCase().includes(search.toLowerCase());

      const matchCareLevel =
        filterCareLevel === "all" || r.careLevel === filterCareLevel;

      const matchAllergies =
        filterAllergies === "all" || allergyStatus(r.allergies) === filterAllergies;

      const matchDirective =
        filterDirective === "all" || r.advanceDirective === filterDirective;

      return matchSearch && matchCareLevel && matchAllergies && matchDirective;
    });

    result = [...result].sort((a, b) => {
      if (sortBy === "unit") {
        return (a.unitNumber ?? "").localeCompare(b.unitNumber ?? "");
      }
      if (sortBy === "care_level") {
        return (a.careLevel ?? "").localeCompare(b.careLevel ?? "");
      }
      return `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`);
    });

    return result;
  }, [leads, search, filterCareLevel, filterAllergies, filterDirective, sortBy]);

  const stats = useMemo(() => {
    if (!leads) return null;
    return {
      total: leads.length,
      withAllergies: leads.filter((r) => allergyStatus(r.allergies) === "allergies").length,
      dnr: leads.filter((r) => isDnrOrDni(r.advanceDirective)).length,
    };
  }, [leads]);

  const clearFilters = () => {
    setFilterCareLevel("all");
    setFilterAllergies("all");
    setFilterDirective("all");
    setSearch("");
  };

  if (leads === undefined) {
    return (
      <div className="p-6 space-y-4 max-w-6xl mx-auto">
        <Skeleton className="h-8 w-48" />
        <div className="flex gap-3">
          <Skeleton className="h-10 flex-1" />
          <Skeleton className="h-10 w-36" />
          <Skeleton className="h-10 w-36" />
        </div>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-44 w-full" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-semibold tracking-tight">Resident Care Directory</h1>
          <p className="text-sm text-muted-foreground mt-1">{plural(leads.length, "current resident")}</p>
        </div>
        {stats && (
          <div className="flex gap-3">
            {[
              { label: "Allergies", value: stats.withAllergies, icon: AlertTriangle },
              { label: "DNR/DNI", value: stats.dnr, icon: HeartPulse },
              { label: "Total", value: stats.total, icon: UserCheck },
            ].map((s) => (
              <div key={s.label} className="flex min-w-16 flex-col items-center justify-center rounded-xl border bg-card px-3.5 py-2">
                <p className="text-lg font-bold tabular-nums leading-tight">{s.value}</p>
                <p className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                  <s.icon className="size-3" aria-hidden /> {s.label}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Search + filters row */}
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search by name or unit..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>

        <Select value={filterCareLevel} onValueChange={setFilterCareLevel}>
          <SelectTrigger className="w-40">
            <SelectValue placeholder="Care Level" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Care Levels</SelectItem>
            {careLevels.map((cl) => (
              <SelectItem key={cl} value={cl}>{cl}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        {isCorporate && locations && locations.length > 0 && (
          <Select value={locationFilter} onValueChange={setLocationFilter}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder="Location" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Locations</SelectItem>
              {locations.map((loc) => (
                <SelectItem key={loc._id} value={loc._id}>{loc.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <Select value={filterAllergies} onValueChange={setFilterAllergies}>
          <SelectTrigger className="w-44">
            <SelectValue placeholder="Allergies" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            {ALLERGY_FILTERS.map((s) => (
              <SelectItem key={s} value={s}>{ALLERGY_STATUS_LABELS[s]}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={filterDirective} onValueChange={setFilterDirective}>
          <SelectTrigger className="w-36">
            <SelectValue placeholder="Directive" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Directives</SelectItem>
            <SelectItem value="full_code">Full Code</SelectItem>
            <SelectItem value="dnr">DNR</SelectItem>
            <SelectItem value="dni">DNI</SelectItem>
            <SelectItem value="dnr_dni">DNR/DNI</SelectItem>
            <SelectItem value="comfort_care">Comfort Care</SelectItem>
            <SelectItem value="unknown">Unknown</SelectItem>
          </SelectContent>
        </Select>

        <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
          <SelectTrigger className="w-32">
            <SelectValue placeholder="Sort by" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="name">Sort: Name</SelectItem>
            <SelectItem value="unit">Sort: Unit</SelectItem>
            <SelectItem value="care_level">Sort: Care Level</SelectItem>
          </SelectContent>
        </Select>

        {/* View toggle */}
        <div className="flex border rounded-lg overflow-hidden">
          <button
            onClick={() => setView("list")}
            aria-label="List view"
            aria-pressed={view === "list"}
            className={cn(
              "flex min-h-11 min-w-11 md:min-h-9 md:min-w-9 cursor-pointer items-center justify-center transition-colors",
              view === "list" ? "bg-primary text-primary-foreground" : "hover:bg-muted"
            )}
          >
            <List className="w-4 h-4" />
          </button>
          <button
            onClick={() => setView("grid")}
            aria-label="Grid view"
            aria-pressed={view === "grid"}
            className={cn(
              "flex min-h-11 min-w-11 md:min-h-9 md:min-w-9 cursor-pointer items-center justify-center transition-colors",
              view === "grid" ? "bg-primary text-primary-foreground" : "hover:bg-muted"
            )}
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Active filter chips */}
      {activeFilters > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <Filter className="w-3 h-3" /> {plural(activeFilters, "filter")} active
          </span>
          {filterCareLevel !== "all" && (
            <button type="button" onClick={() => setFilterCareLevel("all")} className="inline-flex min-h-11 md:min-h-7 cursor-pointer items-center gap-1 rounded-full bg-secondary px-2.5 text-xs font-medium text-secondary-foreground">
              {filterCareLevel} <X className="w-3 h-3" />
            </button>
          )}
          {filterAllergies !== "all" && (
            <button type="button" onClick={() => setFilterAllergies("all")} className="inline-flex min-h-11 md:min-h-7 cursor-pointer items-center gap-1 rounded-full bg-secondary px-2.5 text-xs font-medium text-secondary-foreground">
              {ALLERGY_STATUS_LABELS[filterAllergies as AllergyStatus] ?? filterAllergies} <X className="w-3 h-3" />
            </button>
          )}
          {filterDirective !== "all" && (
            <button type="button" onClick={() => setFilterDirective("all")} className="inline-flex min-h-11 md:min-h-7 cursor-pointer items-center gap-1 rounded-full bg-secondary px-2.5 text-xs font-medium text-secondary-foreground">
              {filterDirective.toUpperCase()} <X className="w-3 h-3" />
            </button>
          )}
          <Button variant="ghost" size="sm" onClick={clearFilters} className="text-xs px-2">
            Clear all
          </Button>
        </div>
      )}

      {/* Empty states */}
      {leads.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><UserCheck /></EmptyMedia>
            <EmptyTitle>No residents yet</EmptyTitle>
            <EmptyDescription>
              Residents appear here once a lead is moved to "Moved In" status in the pipeline.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {leads.length > 0 && filtered.length === 0 && (
        <div className="text-center py-12">
          <ShieldAlert className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
          <p className="text-sm text-muted-foreground">No residents match your filters.</p>
          <Button variant="link" size="sm" onClick={clearFilters}>Clear filters</Button>
        </div>
      )}

      {/* Resident list/grid */}
      {filtered.length > 0 && (
        <div className={cn(
          "gap-3",
          view === "grid"
            ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
            : "flex flex-col"
        )}>
          {filtered.map((r) => (
            <ResidentCard key={r._id} resident={r} view={view} />
          ))}
        </div>
      )}

      {/* Legend */}
      {leads.length > 0 && (
        <div className="flex flex-wrap gap-4 pt-2 text-[11px] text-muted-foreground border-t">
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full ring-2 ring-red-600 inline-block" /> Red ring = recorded allergy
          </span>
          <span className="flex items-center gap-1.5">
            <CodeStatusBadge status="dnr" className="text-[10px]" />
            Code status
          </span>
          <span className="flex items-center gap-1.5">
            <Heart className="w-3 h-3" /> Click any card to open full profile
          </span>
        </div>
      )}
    </div>
  );
}
