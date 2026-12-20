import { format } from "date-fns";
import { plural } from "@/lib/plural.ts";
import { ACK_LABELS, CATEGORY_LABELS, STATUS_LABELS } from "@/convex/belongingsLogic.ts";
import { money } from "@/convex/trustLogic.ts";
import type { BelongingsView } from "./belongings-lib.ts";

const dayOf = (d: string) => format(new Date(`${d}T12:00:00`), "MMM d, yyyy");

/** Print-only inventory sheet with signature lines and the latest sign-off. */
export default function BelongingsPrint({ view }: { view: BelongingsView }) {
  const { resident, items, summary, acks } = view;
  const latest = acks[0];
  return (
    <div className="print-area hidden print:block bg-white text-black p-8 text-sm">
      <div className="flex items-start justify-between border-b-2 border-black pb-2 mb-4">
        <div>
          <h1 className="text-xl font-bold">Personal Belongings Inventory</h1>
          <p>{resident.locationName}</p>
        </div>
        <div className="text-right">
          <p className="font-semibold">{resident.name}</p>
          <p>{resident.unitNumber ? `Apt ${resident.unitNumber}` : ""}{resident.moveInDate ? ` · Moved in ${dayOf(resident.moveInDate)}` : ""}</p>
          <p>Printed {format(new Date(), "MMM d, yyyy h:mm a")}</p>
        </div>
      </div>
      <table className="w-full border-collapse">
        <thead>
          <tr className="text-left border-b border-black">
            <th className="py-1 pr-2 w-10">Qty</th>
            <th className="py-1 pr-2">Item</th>
            <th className="py-1 pr-2">Category</th>
            <th className="py-1 pr-2">Added</th>
            <th className="py-1 pr-2 text-right">Value</th>
            <th className="py-1">Status</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i._id} className="border-b border-gray-400 align-top">
              <td className="py-1.5 pr-2">{i.quantity}</td>
              <td className="py-1.5 pr-2">
                <span className="font-medium">{i.item}</span>
                {i.description && <span className="block text-xs">{i.description}</span>}
              </td>
              <td className="py-1.5 pr-2">{CATEGORY_LABELS[i.category]}</td>
              <td className="py-1.5 pr-2 whitespace-nowrap">{dayOf(i.addedOn)}</td>
              <td className="py-1.5 pr-2 text-right">{i.valueCents !== undefined ? money(i.valueCents) : ""}</td>
              <td className="py-1.5">
                {STATUS_LABELS[i.status]}
                {i.statusNote && <span className="block text-xs">{i.statusNote}</span>}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td className="py-2 pr-2">{summary.pieces}</td>
            <td className="py-2 pr-2" colSpan={3}>{plural(summary.entries, "entry", "entries")}</td>
            <td className="py-2 pr-2 text-right">{money(summary.valueCents)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
      <p className="mt-4 text-xs">
        Values are estimates provided at intake. The community is not responsible for items not listed on this inventory.
      </p>
      {latest && !view.changedSinceAck ? (
        <div className="mt-6 flex items-end gap-6">
          {latest.signatureUrl && <img src={latest.signatureUrl} alt="Signature" className="h-16 border-b border-black" />}
          <p>
            {ACK_LABELS[latest.kind]} signed by <strong>{latest.signerName}</strong> ({latest.relationship}) on{" "}
            {format(new Date(latest.signedAt), "MMM d, yyyy h:mm a")}. Witnessed by {latest.witnessedByName}.
          </p>
        </div>
      ) : (
        <div className="mt-10 grid grid-cols-2 gap-10">
          {["Resident / responsible party", "Staff witness"].map((label) => (
            <div key={label}>
              <div className="border-b border-black h-10" />
              <p className="text-xs pt-1">{label} · Date</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
