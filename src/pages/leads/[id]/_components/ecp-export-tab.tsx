import { useRecordAccessLog } from "@/hooks/use-record-access-log.ts";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { toast } from "sonner";
import { plural } from "@/lib/plural.ts";
import { Download, FileJson, FileText, ClipboardCheck, Clock } from "lucide-react";
import { format } from "date-fns";

// ECP field display config — label + key
const ECP_FIELDS: Array<{ section: string; fields: Array<{ label: string; key: string }> }> = [
  {
    section: "Demographics",
    fields: [
      { label: "First Name", key: "firstName" },
      { label: "Last Name", key: "lastName" },
      { label: "Preferred Name", key: "preferredName" },
      { label: "Date of Birth", key: "dateOfBirth" },
      { label: "Phone", key: "phone" },
      { label: "Email", key: "email" },
      { label: "Address", key: "address" },
    ],
  },
  {
    section: "Admission",
    fields: [
      { label: "Unit Number", key: "unitNumber" },
      { label: "Care Level", key: "careLevel" },
      { label: "Move-In Date", key: "moveInDate" },
    ],
  },
  {
    section: "POA / Emergency Contact",
    fields: [
      { label: "POA Name", key: "poaName" },
      { label: "POA Phone", key: "poaPhone" },
      { label: "POA Email", key: "poaEmail" },
      { label: "POA Relationship", key: "poaRelationship" },
    ],
  },
  {
    section: "Clinical / Care",
    fields: [
      { label: "Primary Physician", key: "primaryPhysician" },
      { label: "Insurance Info", key: "insuranceInfo" },
      { label: "Mobility Aids", key: "mobilityAids" },
      { label: "Allergies", key: "allergies" },
      { label: "Dietary Restrictions", key: "dietaryRestrictions" },
    ],
  },
  {
    section: "Services",
    fields: [{ label: "Laundry Service", key: "laundryService" }],
  },
  {
    section: "Notes",
    fields: [{ label: "Notes", key: "notes" }],
  },
];

type Props = { leadId: Id<"leads"> };

export default function EcpExportTab({ leadId }: Props) {
  const ecpData = useQuery(api.ecp.getEcpData, { leadId });
  const history = useQuery(api.ecp.getExportHistory, { leadId });
  const logExport = useMutation(api.ecp.logExport);
  const logAccess = useRecordAccessLog();

  if (ecpData === undefined || history === undefined) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (ecpData === null) {
    return (
      <Card>
        <CardContent className="pt-6 text-center text-muted-foreground text-sm py-12">
          ECP export is only available for residents who have moved in.
        </CardContent>
      </Card>
    );
  }

  type EcpRecord = Record<string, string | boolean | null>;
  const data = ecpData as unknown as EcpRecord;

  const countFilled = ECP_FIELDS.flatMap((s) => s.fields).filter(
    ({ key }) => data[key] !== null && data[key] !== undefined && data[key] !== "",
  ).length;
  const totalFields = ECP_FIELDS.flatMap((s) => s.fields).length;

  const handleJsonExport = async () => {
    try {
      const json = JSON.stringify(ecpData, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${ecpData.firstName}_${ecpData.lastName}_ECP.json`;
      a.click();
      URL.revokeObjectURL(url);
      await logExport({ leadId, format: "json" });
      logAccess({ kind: "export", leadId, what: "ECP (JSON)" });
      toast.success("JSON exported and logged");
    } catch {
      toast.error("Export failed");
    }
  };

  const handleCsvExport = async () => {
    try {
      const allFields = ECP_FIELDS.flatMap((s) => s.fields);
      const headers = allFields.map((f) => f.label).join(",");
      const values = allFields
        .map(({ key }) => {
          const val = data[key];
          if (val === null || val === undefined) return "";
          const str = String(val);
          return str.includes(",") || str.includes('"') || str.includes("\n")
            ? `"${str.replace(/"/g, '""')}"`
            : str;
        })
        .join(",");
      const csv = `${headers}\n${values}`;
      const blob = new Blob([csv], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${ecpData.firstName}_${ecpData.lastName}_ECP.csv`;
      a.click();
      URL.revokeObjectURL(url);
      await logExport({ leadId, format: "csv" });
      logAccess({ kind: "export", leadId, what: "ECP (CSV)" });
      toast.success("CSV exported and logged");
    } catch {
      toast.error("Export failed");
    }
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(ecpData, null, 2));
      await logExport({ leadId, format: "json", notes: "Copied to clipboard" });
      logAccess({ kind: "export", leadId, what: "ECP (copied to clipboard)" });
      toast.success("Copied to clipboard");
    } catch {
      toast.error("Copy failed");
    }
  };

  return (
    <div className="space-y-4">
      {/* Readiness summary */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-primary" />
              ECP Readiness
            </CardTitle>
            <Badge variant={countFilled === totalFields ? "default" : "secondary"}>
              {countFilled} / {totalFields} fields complete
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="pb-4">
          <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
            <div
              className="bg-primary h-2 rounded-full transition-all"
              style={{ width: `${(countFilled / totalFields) * 100}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground mt-2">
            {countFilled === totalFields
              ? "All fields are filled — ready to export to ECP."
              : `${plural(totalFields - countFilled, "field")} missing. Complete the resident profile before exporting.`}
          </p>
        </CardContent>
      </Card>

      {/* Export actions */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Export to ECP</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3 pb-4">
          <Button size="sm" onClick={handleJsonExport} className="gap-1.5">
            <FileJson className="w-4 h-4" /> Download JSON
          </Button>
          <Button size="sm" variant="secondary" onClick={handleCsvExport} className="gap-1.5">
            <FileText className="w-4 h-4" /> Download CSV
          </Button>
          <Button size="sm" variant="ghost" onClick={handleCopyJson} className="gap-1.5">
            <Download className="w-4 h-4" /> Copy JSON
          </Button>
        </CardContent>
      </Card>

      {/* Field preview */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Field Preview</CardTitle>
        </CardHeader>
        <CardContent className="pb-4 space-y-5">
          {ECP_FIELDS.map((section) => (
            <div key={section.section}>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                {section.section}
              </p>
              <div className="grid grid-cols-2 gap-x-6 gap-y-2">
                {section.fields.map(({ label, key }) => {
                  const val = data[key];
                  const empty = val === null || val === undefined || val === "";
                  return (
                    <div key={key} className="flex items-baseline gap-2">
                      <span className="text-xs text-muted-foreground shrink-0">{label}:</span>
                      <span className={`text-xs font-medium truncate ${empty ? "text-muted-foreground italic" : ""}`}>
                        {empty
                          ? "—"
                          : typeof val === "boolean"
                          ? val ? "Yes" : "No"
                          : String(val)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Export history */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Clock className="w-4 h-4" /> Export History
          </CardTitle>
        </CardHeader>
        <CardContent className="pb-4">
          {history.length === 0 ? (
            <p className="text-xs text-muted-foreground">No exports yet.</p>
          ) : (
            <div className="space-y-2">
              {history.map((e) => (
                <div key={e._id} className="flex items-center justify-between text-xs border rounded-lg px-3 py-2">
                  <div>
                    <span className="font-medium">{e.exporterName}</span>
                    {e.notes ? <span className="text-muted-foreground ml-1">— {e.notes}</span> : null}
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Badge variant="outline" className="text-xs py-0">{e.format.toUpperCase()}</Badge>
                    <span>{format(new Date(e.exportedAt), "MMM d, h:mm a")}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
