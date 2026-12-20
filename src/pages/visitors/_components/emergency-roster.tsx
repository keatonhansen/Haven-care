import { format } from "date-fns";
import { dateTimeOf, reasonLabel, type Visit } from "../_lib/format.ts";

/** Print-only roll call of everyone in the building, for drills and emergencies. */
export default function EmergencyRoster({ locationName, visitors }: { locationName: string; visitors: Visit[] }) {
  return (
    <div className="print-area hidden print:block bg-white text-black p-8 text-sm">
      <h1 className="text-xl font-bold">Visitors in the building · {locationName}</h1>
      <p className="mb-4">Printed {format(new Date(), "MMM d, yyyy h:mm a")} · {visitors.length} visitor{visitors.length === 1 ? "" : "s"}</p>
      <table className="w-full border-collapse">
        <thead>
          <tr className="text-left border-b-2 border-black">
            <th className="py-1 pr-2 w-8">✓</th>
            <th className="py-1 pr-2">Visitor</th>
            <th className="py-1 pr-2">Visiting</th>
            <th className="py-1 pr-2">Reason</th>
            <th className="py-1 pr-2">Signed in</th>
            <th className="py-1">Phone</th>
          </tr>
        </thead>
        <tbody>
          {visitors.map((v) => (
            <tr key={v._id} className="border-b border-gray-400">
              <td className="py-1.5 pr-2"><span className="inline-block w-4 h-4 border border-black" /></td>
              <td className="py-1.5 pr-2 font-medium">{v.visitorName}</td>
              <td className="py-1.5 pr-2">{v.visitingName}</td>
              <td className="py-1.5 pr-2">{reasonLabel(v)}</td>
              <td className="py-1.5 pr-2">{dateTimeOf(v.signedInAt)}</td>
              <td className="py-1.5">{v.phone ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
