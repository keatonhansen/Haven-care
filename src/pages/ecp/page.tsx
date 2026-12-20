import { useRecordAccessLog } from "@/hooks/use-record-access-log.ts";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { toast } from "sonner";
import { ArrowLeft, Download, FileJson, FileText, Database } from "lucide-react";
import { Authenticated, Unauthenticated } from "convex/react";
import { SignInButton } from "@/components/ui/signin.tsx";
import type { Id } from "@/convex/_generated/dataModel.d.ts";

// ECP CSV headers
const CSV_HEADERS = [
  "First Name", "Last Name", "Preferred Name", "Date of Birth", "Phone", "Email", "Address",
  "Unit Number", "Care Level", "Move-In Date",
  "POA Name", "POA Phone", "POA Email", "POA Relationship",
  "Primary Physician", "Insurance Info", "Mobility Aids", "Allergies", "Dietary Restrictions",
  "Laundry Service", "Notes",
];

const CSV_KEYS = [
  "firstName", "lastName", "preferredName", "dateOfBirth", "phone", "email", "address",
  "unitNumber", "careLevel", "moveInDate",
  "poaName", "poaPhone", "poaEmail", "poaRelationship",
  "primaryPhysician", "insuranceInfo", "mobilityAids", "allergies", "dietaryRestrictions",
  "laundryService", "notes",
] as const;

type EcpRow = Record<string, string | boolean | null> & { _id: string };

function escapeCsv(val: string | boolean | null | undefined): string {
  if (val === null || val === undefined) return "";
  const str = typeof val === "boolean" ? (val ? "Yes" : "No") : String(val);
  return str.includes(",") || str.includes('"') || str.includes("\n")
    ? `"${str.replace(/"/g, '""')}"`
    : str;
}

function BulkEcpInner() {
  const navigate = useNavigate();
  const allData = useQuery(api.ecp.getAllEcpData, {});
  const logExport = useMutation(api.ecp.logExport);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const logAccess = useRecordAccessLog();

  if (allData === undefined) {
    return (
      <div className="p-6 space-y-4">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
      </div>
    );
  }

  const rows = allData as EcpRow[];

  const toggleAll = () => {
    if (selected.size === rows.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(rows.map((r) => r._id)));
    }
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedRows = rows.filter((r) => selected.has(r._id));

  const handleJsonExport = async () => {
    if (selectedRows.length === 0) { toast.error("Select at least one resident"); return; }
    try {
      const out = selectedRows.map(({ _id: _omit, ...rest }) => rest);
      const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ECP_bulk_export_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      await Promise.all(selectedRows.map((r) => logExport({ leadId: r._id as Id<"leads">, format: "json", notes: "Bulk export" })));
      logAccess({ kind: "export", what: "ECP bulk (JSON)", residentCount: selectedRows.length });
      toast.success(`Exported ${selectedRows.length} resident(s) as JSON`);
    } catch {
      toast.error("Export failed");
    }
  };

  const handleCsvExport = async () => {
    if (selectedRows.length === 0) { toast.error("Select at least one resident"); return; }
    try {
      const headerRow = CSV_HEADERS.join(",");
      const dataRows = selectedRows.map((r) =>
        CSV_KEYS.map((k) => escapeCsv(r[k] as string | boolean | null)).join(","),
      );
      const csv = [headerRow, ...dataRows].join("\n");
      const blob = new Blob([csv], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ECP_bulk_export_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      await Promise.all(selectedRows.map((r) => logExport({ leadId: r._id as Id<"leads">, format: "csv", notes: "Bulk export" })));
      logAccess({ kind: "export", what: "ECP bulk (CSV)", residentCount: selectedRows.length });
      toast.success(`Exported ${selectedRows.length} resident(s) as CSV`);
    } catch {
      toast.error("Export failed");
    }
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)} className="shrink-0">
          <ArrowLeft className="w-4 h-4 mr-1" /> Back
        </Button>
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Database className="w-5 h-5 text-primary" /> ECP Move-In Export
          </h1>
          <p className="text-sm text-muted-foreground">
            Select residents to export their data for import into ECP.
          </p>
        </div>
      </div>

      {/* Toolbar */}
      <Card>
        <CardContent className="pt-4 pb-4 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <Checkbox
              checked={selected.size === rows.length && rows.length > 0}
              onCheckedChange={toggleAll}
              id="select-all"
            />
            <label htmlFor="select-all" className="text-sm cursor-pointer">
              {selected.size === rows.length && rows.length > 0 ? "Deselect all" : "Select all"}
            </label>
            <Badge variant="secondary">{selected.size} selected</Badge>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={handleJsonExport} disabled={selected.size === 0} className="gap-1.5">
              <FileJson className="w-4 h-4" /> Export JSON
            </Button>
            <Button size="sm" variant="secondary" onClick={handleCsvExport} disabled={selected.size === 0} className="gap-1.5">
              <FileText className="w-4 h-4" /> Export CSV
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Resident list */}
      {rows.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground text-sm">
            No current residents found. Residents appear here after they are moved in.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {rows.map((r) => {
            const filled = CSV_KEYS.filter((k) => r[k] !== null && r[k] !== undefined && r[k] !== "").length;
            const pct = Math.round((filled / CSV_KEYS.length) * 100);
            return (
              <Card key={r._id} className={`cursor-pointer transition-colors ${selected.has(r._id) ? "ring-2 ring-primary" : ""}`}
                onClick={() => toggle(r._id)}>
                <CardContent className="pt-0 pb-0">
                  <div className="flex items-center gap-4 py-3">
                    <Checkbox checked={selected.has(r._id)} onCheckedChange={() => toggle(r._id)}
                      onClick={(e) => e.stopPropagation()} />
                    <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                      <span className="text-xs font-semibold text-primary">
                        {String(r.firstName)[0]}{String(r.lastName)[0]}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm">{String(r.firstName)} {String(r.lastName)}</p>
                      <p className="text-xs text-muted-foreground">
                        {r.unitNumber ? `Unit ${String(r.unitNumber)}` : "No unit"}{r.careLevel ? ` · ${String(r.careLevel)}` : ""}
                        {r.moveInDate ? ` · Moved in ${String(r.moveInDate)}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="w-24 bg-muted rounded-full h-1.5 overflow-hidden">
                        <div className="bg-primary h-1.5 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-xs text-muted-foreground w-10 text-right">{pct}%</span>
                    </div>
                    <Button size="sm" variant="ghost" className="gap-1.5 shrink-0 text-xs"
                      onClick={(e) => { e.stopPropagation(); navigate(`/leads/${r._id}`); }}>
                      <Download className="w-3 h-3" /> View
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function EcpExportPage() {
  return (
    <>
      <Authenticated>
        <BulkEcpInner />
      </Authenticated>
      <Unauthenticated>
        <div className="p-12 text-center">
          <SignInButton />
        </div>
      </Unauthenticated>
    </>
  );
}
