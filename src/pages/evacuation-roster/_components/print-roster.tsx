import { format } from "date-fns";
import { ASSISTANCE_LABELS, NEED_LABELS, type Need } from "@/convex/evacuationLogic.ts";
import { CODE_STATUS_SHORT } from "@/convex/codeStatusLogic.ts";
import { LEAVE_LABELS, floorLabel, groupByFloor, type RosterRow } from "../_lib/roster.ts";

const needsText = (r: RosterRow) =>
  [...r.needs.map((n) => NEED_LABELS[n as Need] ?? n), r.notes].filter(Boolean).join(" · ");

/** Paper roster for the emergency binder: one table per floor, with a check box for roll call. */
export default function PrintRoster({ locationName, rows }: { locationName: string; rows: RosterRow[] }) {
  const inside = rows.filter((r) => !r.out);
  const out = rows.filter((r) => r.out);
  return (
    <div className="print-area hidden print:block bg-white text-black p-6 text-xs">
      <h1 className="text-xl font-bold">Emergency Evacuation Roster · {locationName}</h1>
      <p className="mb-3">
        Printed {format(new Date(), "MMM d, yyyy h:mm a")} · {inside.length} resident{inside.length === 1 ? "" : "s"} in the building
        {out.length > 0 && ` · ${out.length} out`}. Confirm code status against the signed form before acting.
      </p>
      {groupByFloor(inside).map((g) => (
        <section key={g.floor ?? "none"} className="mb-4 break-inside-avoid-page">
          <h2 className="text-sm font-bold border-b-2 border-black mb-1">{floorLabel(g.floor)} · {g.rows.length}</h2>
          <table className="w-full border-collapse">
            <thead>
              <tr className="text-left border-b border-black">
                <th className="py-1 pr-2 w-6">✓</th>
                <th className="py-1 pr-2 w-14">Unit</th>
                <th className="py-1 pr-2">Resident</th>
                <th className="py-1 pr-2">Help to evacuate</th>
                <th className="py-1 pr-2">Needs / notes</th>
                <th className="py-1 w-20">Code</th>
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r) => (
                <tr key={r.leadId} className="border-b border-gray-400 align-top">
                  <td className="py-1 pr-2"><span className="inline-block w-3.5 h-3.5 border border-black" /></td>
                  <td className="py-1 pr-2 font-semibold">{r.unit ?? ""}{r.wing ? ` (${r.wing})` : ""}</td>
                  <td className="py-1 pr-2 font-medium">{r.name}{r.preferredName ? ` "${r.preferredName}"` : ""}</td>
                  <td className="py-1 pr-2 font-semibold">{r.assistance ? ASSISTANCE_LABELS[r.assistance] : "NOT SET"}</td>
                  <td className="py-1 pr-2">{needsText(r) || r.mobilityAids || ""}</td>
                  <td className="py-1 font-bold">{CODE_STATUS_SHORT[r.codeStatus ?? "unknown"]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      {out.length > 0 && (
        <section className="break-inside-avoid-page">
          <h2 className="text-sm font-bold border-b-2 border-black mb-1">Out of the building</h2>
          <ul className="space-y-0.5">
            {out.map((r) => (
              <li key={r.leadId}>
                {r.unit ? `${r.unit} · ` : ""}{r.name} · {r.out ? LEAVE_LABELS[r.out.kind] : ""}{r.out?.destination ? ` (${r.out.destination})` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
