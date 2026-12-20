import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { AlertTriangle, Printer } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { format } from "date-fns";

type DiningOrder = Doc<"dining_orders">;

function hasAllergy(a?: string) {
  if (!a) return false;
  const c = a.trim().toUpperCase();
  return c && !["N/A", "NKDA", "NKMA", "NKA", "NO ALLERGIES", "NONE", "NO FOOD ALLERGIES"].includes(c);
}

// ─── Printable Kitchen Ticket ─────────────────────────────────────────────────

export function KitchenTicket({ order }: { order: DiningOrder }) {
  const handlePrint = () => window.print();
  const allergyAlert = hasAllergy(order.allergies);

  return (
    <>
      {/* Print trigger button (hidden when printing) */}
      <Button
        size="sm"
        variant="ghost"
        className="no-print h-7 gap-1 text-xs text-muted-foreground hover:text-foreground"
        onClick={handlePrint}
      >
        <Printer className="w-3.5 h-3.5" /> Print
      </Button>

      {/* Print-only ticket */}
      <div className="print-area hidden print:block" style={{ fontFamily: "Arial, sans-serif", padding: "20px", maxWidth: "400px" }}>
        {/* Header */}
        <div style={{ textAlign: "center", borderBottom: "3px solid #000", paddingBottom: "8px", marginBottom: "12px" }}>
          <div style={{ fontSize: "11px", color: "#555", letterSpacing: "0.05em" }}>THE ABBINGTON</div>
          <div style={{ fontSize: "20px", fontWeight: "900", letterSpacing: "0.1em" }}>TRAY TICKET</div>
        </div>

        {/* Allergy alert — massive when present */}
        {allergyAlert && (
          <div style={{ border: "3px solid #dc2626", borderRadius: "8px", padding: "10px 14px", marginBottom: "14px", backgroundColor: "#fef2f2" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span style={{ fontSize: "20px" }}>⚠</span>
              <div>
                <div style={{ fontSize: "13px", fontWeight: "900", color: "#b91c1c", letterSpacing: "0.1em" }}>ALLERGY ALERT</div>
                <div style={{ fontSize: "16px", fontWeight: "bold", color: "#991b1b" }}>{order.allergies}</div>
              </div>
            </div>
          </div>
        )}

        {/* Resident info */}
        <table style={{ width: "100%", marginBottom: "12px", borderCollapse: "collapse" }}>
          <tbody>
            <tr>
              <td style={{ fontSize: "11px", color: "#666", paddingBottom: "4px", width: "80px" }}>RESIDENT</td>
              <td style={{ fontSize: "16px", fontWeight: "700", paddingBottom: "4px" }}>{order.residentName}</td>
            </tr>
            {order.room && (
              <tr>
                <td style={{ fontSize: "11px", color: "#666", paddingBottom: "4px" }}>ROOM</td>
                <td style={{ fontSize: "14px", fontWeight: "600", paddingBottom: "4px" }}>{order.room}</td>
              </tr>
            )}
            <tr>
              <td style={{ fontSize: "11px", color: "#666", paddingBottom: "4px" }}>MEAL</td>
              <td style={{ fontSize: "13px", fontWeight: "600", paddingBottom: "4px" }}>{order.meal}</td>
            </tr>
            <tr>
              <td style={{ fontSize: "11px", color: "#666", paddingBottom: "4px" }}>TIME</td>
              <td style={{ fontSize: "12px", color: "#555", paddingBottom: "4px" }}>{format(new Date(order._creationTime), "MMM d, h:mm a")}</td>
            </tr>
            {order.cnaName && (
              <tr>
                <td style={{ fontSize: "11px", color: "#666" }}>CNA</td>
                <td style={{ fontSize: "12px", color: "#555" }}>{order.cnaName}</td>
              </tr>
            )}
          </tbody>
        </table>

        {/* Diet flags */}
        {(order.texture && order.texture !== "Regular/Easy to Chew") || (order.fluidConsistency && order.fluidConsistency !== "Thin") ? (
          <div style={{ border: "2px solid #d97706", borderRadius: "6px", padding: "6px 10px", marginBottom: "12px", backgroundColor: "#fffbeb" }}>
            {order.texture && order.texture !== "Regular/Easy to Chew" && (
              <div style={{ fontSize: "12px", fontWeight: "700", color: "#92400e" }}>⚠ TEXTURE: {order.texture}</div>
            )}
            {order.fluidConsistency && order.fluidConsistency !== "Thin" && (
              <div style={{ fontSize: "12px", fontWeight: "700", color: "#92400e" }}>⚠ FLUID: {order.fluidConsistency}</div>
            )}
          </div>
        ) : null}

        {/* Selections */}
        <div style={{ border: "1px solid #ccc", borderRadius: "6px", padding: "10px 12px" }}>
          <Row label="ENTREE" value={order.entree} bold />
          {order.sides.length > 0 && <Row label="SIDES" value={order.sides.join(", ")} />}
          {order.soup && <Row label="SOUP" value={order.soup} />}
          {order.beverage && <Row label="BEVERAGE" value={order.beverage} />}
          {order.dessert && <Row label="DESSERT" value={order.dessert} />}
          {order.dietPrefs && <Row label="DIET NOTES" value={order.dietPrefs} />}
          {order.notes && <Row label="NOTES" value={order.notes} />}
        </div>

        {/* Signature line */}
        <div style={{ marginTop: "18px", borderTop: "1px solid #ccc", paddingTop: "10px", display: "flex", justifyContent: "space-between" }}>
          <div style={{ fontSize: "10px", color: "#888" }}>Delivered by: _______________</div>
          <div style={{ fontSize: "10px", color: "#888" }}>Time: ___________</div>
        </div>
      </div>
    </>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div style={{ display: "flex", gap: "8px", marginBottom: "4px" }}>
      <span style={{ fontSize: "10px", color: "#666", minWidth: "70px", paddingTop: "2px", letterSpacing: "0.05em" }}>{label}</span>
      <span style={{ fontSize: bold ? "14px" : "12px", fontWeight: bold ? "700" : "400" }}>{value}</span>
    </div>
  );
}

// ─── Dietary Summary (printable) ─────────────────────────────────────────────

type ResidentSummaryRow = {
  name: string;
  room?: string;
  allergies?: string;
  dietaryRestrictions?: string;
  mobilityAids?: string;
};

export function DietarySummaryPrint({ residents }: { residents: ResidentSummaryRow[] }) {
  const handlePrint = () => window.print();
  const now = new Date();

  return (
    <>
      <Button size="sm" className="no-print gap-1.5" onClick={handlePrint}>
        <Printer className="w-4 h-4" /> Print Dietary Summary
      </Button>

      <div
        className="print-area hidden print:block"
        style={{ fontFamily: "Arial, sans-serif", padding: "20px", fontSize: "12px" }}
      >
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", borderBottom: "3px solid #000", paddingBottom: "8px", marginBottom: "14px" }}>
          <div>
            <div style={{ fontSize: "10px", color: "#555", letterSpacing: "0.05em" }}>THE ABBINGTON</div>
            <div style={{ fontSize: "18px", fontWeight: "900", letterSpacing: "0.05em" }}>DIETARY SUMMARY</div>
            <div style={{ fontSize: "10px", color: "#666" }}>{format(now, "MMMM d, yyyy — h:mm a")}</div>
          </div>
          <div style={{ textAlign: "right", fontSize: "10px", color: "#666" }}>
            <div>{residents.length} resident{residents.length !== 1 ? "s" : ""}</div>
            <div>{residents.filter((r) => hasAllergy(r.allergies)).length} with allergy flags</div>
          </div>
        </div>

        {/* Legend */}
        <div style={{ marginBottom: "10px", fontSize: "10px", color: "#666", display: "flex", gap: "16px" }}>
          <span>⚠ = Allergy alert</span>
          <span>Column order: Room · Resident · Allergy · Diet Type · Texture/Fluid · Notes</span>
        </div>

        {/* Table */}
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr style={{ backgroundColor: "#f3f4f6" }}>
              {["Room", "Resident", "Allergies / Flags", "Diet Restrictions", "Texture / Mobility"].map((h) => (
                <th key={h} style={{ padding: "5px 8px", textAlign: "left", fontSize: "10px", fontWeight: "700", letterSpacing: "0.05em", color: "#374151", borderBottom: "2px solid #000" }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {residents
              .sort((a, b) => (a.room ?? "").localeCompare(b.room ?? "") || a.name.localeCompare(b.name))
              .map((r, i) => {
                const alert = hasAllergy(r.allergies);
                return (
                  <tr key={i} style={{ backgroundColor: alert ? "#fef2f2" : i % 2 === 0 ? "#fff" : "#f9fafb", borderBottom: "1px solid #e5e7eb" }}>
                    <td style={{ padding: "5px 8px", fontWeight: "600", fontSize: "12px" }}>{r.room ?? "—"}</td>
                    <td style={{ padding: "5px 8px", fontWeight: alert ? "700" : "400" }}>
                      {alert && <span style={{ color: "#dc2626", marginRight: "4px" }}>⚠</span>}
                      {r.name}
                    </td>
                    <td style={{ padding: "5px 8px", color: alert ? "#b91c1c" : "#555", fontWeight: alert ? "700" : "400" }}>{r.allergies ?? "None known"}</td>
                    <td style={{ padding: "5px 8px", color: "#374151" }}>{r.dietaryRestrictions ?? "—"}</td>
                    <td style={{ padding: "5px 8px", color: "#374151" }}>{r.mobilityAids ?? "—"}</td>
                  </tr>
                );
              })}
          </tbody>
        </table>

        <div style={{ marginTop: "16px", fontSize: "9px", color: "#9ca3af", borderTop: "1px solid #e5e7eb", paddingTop: "6px" }}>
          Printed from The Abbington CRM · {format(now, "MMMM d, yyyy h:mm a")} · For kitchen use only
        </div>
      </div>
    </>
  );
}

// ─── Resident Dining Profile (for lead detail tab) ────────────────────────────

export function ResidentDiningTab({
  lead,
  orders,
}: {
  lead: Doc<"leads">;
  orders: DiningOrder[];
}) {
  const hasOrders = orders.length > 0;
  const allergyAlert = hasAllergy(lead.allergies);

  return (
    <div className="space-y-5 py-2">
      {/* Dietary profile card */}
      <div className="rounded-xl border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b bg-muted/30">
          <p className="text-sm font-semibold">Dietary Profile</p>
          <p className="text-xs text-muted-foreground">Auto-filled when taking orders</p>
        </div>
        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {allergyAlert && (
            <div className="sm:col-span-2 flex items-center gap-2 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2">
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
              <p className="text-sm font-bold text-red-700 dark:text-red-400">ALLERGY ALERT: {lead.allergies}</p>
            </div>
          )}

          <ProfileField label="Allergies" value={lead.allergies} alert={allergyAlert || undefined} />
          <ProfileField label="Dietary Restrictions" value={lead.dietaryRestrictions} />
          <ProfileField label="Texture / Mobility" value={lead.mobilityAids} />
          <ProfileField label="Care Level" value={lead.careLevel} />
        </div>
      </div>

      {/* Recent order history */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <p className="text-sm font-semibold">Recent Tray Orders</p>
          <span className="text-xs text-muted-foreground">{orders.length} total on record</span>
        </div>

        {!hasOrders ? (
          <div className="rounded-xl border bg-muted/20 p-6 text-center">
            <p className="text-sm text-muted-foreground">No tray orders on record for this resident.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {orders.map((o) => (
              <div key={o._id} className="rounded-lg border bg-card p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium">{o.meal}</span>
                      <span className="text-xs text-muted-foreground">
                        {format(new Date(o._creationTime), "MMM d, yyyy 'at' h:mm a")}
                      </span>
                      {o.cnaName && <span className="text-xs text-muted-foreground">· CNA: {o.cnaName}</span>}
                    </div>
                    {o.allergies && hasAllergy(o.allergies) && (
                      <div className="flex items-center gap-1 mt-0.5">
                        <AlertTriangle className="w-3 h-3 text-red-700" />
                        <span className="text-xs font-semibold text-red-700 dark:text-red-400">{o.allergies}</span>
                      </div>
                    )}
                  </div>
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                    o.status === "pending" ? "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400"
                    : o.status === "ready" ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400"
                    : "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400"
                  }`}>
                    {o.status}
                  </span>
                </div>

                <div className="bg-muted/30 rounded px-3 py-2 space-y-0.5 text-xs">
                  <div><span className="font-bold text-muted-foreground uppercase tracking-wide text-[10px] mr-1.5">Entree</span>{o.entree}</div>
                  {o.sides.length > 0 && <div><span className="font-bold text-muted-foreground uppercase tracking-wide text-[10px] mr-1.5">Sides</span>{o.sides.join(", ")}</div>}
                  {o.beverage && <div><span className="font-bold text-muted-foreground uppercase tracking-wide text-[10px] mr-1.5">Beverage</span>{o.beverage}</div>}
                  {o.dessert && <div><span className="font-bold text-muted-foreground uppercase tracking-wide text-[10px] mr-1.5">Dessert</span>{o.dessert}</div>}
                  {o.notes && <div><span className="font-bold text-muted-foreground uppercase tracking-wide text-[10px] mr-1.5">Notes</span>{o.notes}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ProfileField({ label, value, alert }: { label: string; value?: string; alert?: boolean }) {
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-0.5">{label}</p>
      <p className={`text-sm ${alert ? "font-bold text-red-700 dark:text-red-400" : value ? "" : "text-muted-foreground italic"}`}>
        {value ?? "Not set"}
      </p>
    </div>
  );
}
