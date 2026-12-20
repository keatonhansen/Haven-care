import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { AUDIT_CSV_COLUMNS, MAX_EXPORT_ROWS } from "@/convex/securityLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import SearchableCombobox from "@/components/searchable-combobox.tsx";
import { downloadCsv } from "@/lib/download-csv.ts";
import { localDay } from "@/lib/med-safety.ts";
import { ACTION_OPTIONS, EMPTY_FILTERS, RESOURCE_TYPE_OPTIONS, hasFilters, type AuditFilterState } from "../_lib/filters.ts";

type Props = {
  value: AuditFilterState;
  onChange: (next: AuditFilterState) => void;
  /** The same filters, in the form the server expects */
  serverArgs: {
    resourceType?: string; action?: string; userId?: Id<"users">; leadId?: Id<"leads">; fromMs?: number; toMs?: number;
  };
};

/** User, resident, action, record type and date filters, plus the admin CSV export. */
export default function AuditFilters({ value, onChange, serverArgs }: Props) {
  const options = useQuery(api.auditLog.filterOptions, {});
  const exportRows = useMutation(api.auditLog.exportRows);
  const [exporting, setExporting] = useState(false);
  const set = <K extends keyof AuditFilterState>(k: K, v: AuditFilterState[K]) => onChange({ ...value, [k]: v });

  const runExport = async () => {
    setExporting(true);
    try {
      const res = await exportRows(serverArgs);
      if (res.rows.length === 0) return void toast.info("Nothing to export for these filters");
      downloadCsv(`audit-log-${localDay(new Date())}.csv`, res.rows, AUDIT_CSV_COLUMNS);
      toast.success(res.truncated
        ? `Exported the newest ${MAX_EXPORT_ROWS.toLocaleString()} entries. Narrow the dates for the rest.`
        : `Exported ${res.rows.length.toLocaleString()} entries`);
    } catch (e) {
      toast.error(e instanceof ConvexError && typeof (e.data as { message?: unknown })?.message === "string" ? (e.data as { message: string }).message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="af-user" className="text-xs text-muted-foreground">User</Label>
          <SearchableCombobox id="af-user" options={options?.users.map((u) => ({ id: u.id, label: u.name }))}
            value={value.userId} onChange={(id) => set("userId", id)} placeholder="Anyone" searchPlaceholder="Search staff"
            recentKey="audit-user" allowClear clearLabel="Anyone" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="af-resident" className="text-xs text-muted-foreground">Resident</Label>
          <SearchableCombobox id="af-resident" options={options?.residents.map((r) => ({ id: r.id, label: r.name, hint: r.unit ? `Unit ${r.unit}` : undefined }))}
            value={value.leadId} onChange={(id) => set("leadId", id)} placeholder="Any resident" searchPlaceholder="Search name or unit"
            recentKey="resident" allowClear clearLabel="Any resident" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Action</Label>
          <Select value={value.action} onValueChange={(v) => set("action", v)}>
            <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
            <SelectContent>
              {ACTION_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Record type</Label>
          <Select value={value.resourceType} onValueChange={(v) => set("resourceType", v)}>
            <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
            <SelectContent>
              {RESOURCE_TYPE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:col-span-2 lg:col-span-2">
          <div className="space-y-1">
            <Label htmlFor="af-from" className="text-xs text-muted-foreground">From</Label>
            <Input id="af-from" type="date" value={value.from} max={value.to || undefined} onChange={(e) => set("from", e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="af-to" className="text-xs text-muted-foreground">To</Label>
            <Input id="af-to" type="date" value={value.to} min={value.from || undefined} onChange={(e) => set("to", e.target.value)} />
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {hasFilters(value) && (
          <Button variant="ghost" size="sm" onClick={() => onChange(EMPTY_FILTERS)} className="cursor-pointer">Clear filters</Button>
        )}
        {options?.canExport && (
          <Button size="sm" variant="secondary" onClick={runExport} disabled={exporting} className="cursor-pointer">
            {exporting ? <Spinner /> : <Download className="size-4" />}Export CSV
          </Button>
        )}
      </div>
    </div>
  );
}
