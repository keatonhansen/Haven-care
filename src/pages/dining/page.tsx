import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { toast } from "sonner";
import { cn } from "@/lib/utils.ts";
import { plural } from "@/lib/plural.ts";
import {
  UtensilsCrossed, ChefHat, Calendar, DollarSign, Users,
  Clock, CheckCircle2, Truck, AlertTriangle, Plus, Trash2,
  Search, X, Check, Printer, FileText, Replace, Apple, ClipboardCheck,
} from "lucide-react";
import { format } from "date-fns";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty.tsx";
import { KitchenTicket, DietarySummaryPrint } from "./_components/dining-print.tsx";
import { parseGuestMeals } from "@/convex/chargeLogic.ts";
import CommunityPicker from "@/components/community-picker.tsx";
import { todayLocal } from "@/pages/time-clock/_lib/format.ts";
import CycleMenu from "./_components/cycle-menu.tsx";
import SubstitutionLog from "./_components/substitution-log.tsx";
import DietConsults from "./_components/diet-consults.tsx";
import KitchenInspections from "./_components/kitchen-inspections.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";

type DiningOrder = Doc<"dining_orders">;
type Meal = "Breakfast" | "Lunch" | "Dinner" | "Snack";
type OrderStatus = "pending" | "ready" | "delivered";
type MenuMeal = "Breakfast" | "Lunch" | "Dinner";
type MenuItem = { name: string; type: "entree" | "side" | "dessert" };
type AnytimeCategory = "breakfast" | "lunchEntrees" | "sides";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MEALS: Meal[] = ["Breakfast", "Lunch", "Dinner", "Snack"];
const BEVERAGES = [
  "Water", "Orange juice", "Cranberry juice", "Apple juice", "Lemonade",
  "Coffee", "Decaf coffee", "Green tea", "Black tea", "Milk", "Hot cocoa", "Coca-Cola",
];
const DESSERTS_ANYTIME = [
  "None", "Pudding", "Gelatin", "Ice cream", "Cookies", "Pie slice", "Yogurt", "Fresh fruit cup",
];
const TEXTURES = [
  "Regular/Easy to Chew", "Soft & Bite-Sized", "Mechanical Soft", "Minced", "Pureed",
];

function hasAllergy(a?: string) {
  if (!a) return false;
  const c = a.trim().toUpperCase();
  return c && !["N/A", "NKDA", "NKMA", "NKA", "NO ALLERGIES", "NONE", "NO FOOD ALLERGIES"].includes(c);
}

function billingMonthLabel(month: string) {
  const [y, m] = month.split("-");
  const d = new Date(Number(y), Number(m) - 1, 1);
  return format(d, "MMMM yyyy");
}

// ─── Status badge ─────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: OrderStatus }) {
  const cfg = {
    pending: { label: "Pending", className: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400" },
    ready: { label: "Ready", className: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400" },
    delivered: { label: "Delivered", className: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400" },
  }[status];
  return <span className={cn("text-xs font-semibold px-2 py-0.5 rounded-full", cfg.className)}>{cfg.label}</span>;
}

// ─── Tab bar ──────────────────────────────────────────────────────────────────

const TABS = [
  { id: "order", label: "Take Order", icon: UtensilsCrossed },
  { id: "kitchen", label: "Kitchen Queue", icon: ChefHat },
  { id: "menus", label: "Cycle Menu", icon: Calendar },
  { id: "subs", label: "Substitutions", icon: Replace },
  { id: "dietary", label: "Diets", icon: FileText },
  { id: "consults", label: "Consults", icon: Apple },
  { id: "inspections", label: "Inspections", icon: ClipboardCheck },
  { id: "billing", label: "Billing", icon: DollarSign },
] as const;
type Tab = typeof TABS[number]["id"];

// ─── Order Form ───────────────────────────────────────────────────────────────

function OrderForm({
  residents,
  todayMenu,
  anytime,
  onSubmit,
}: {
  residents: Doc<"leads">[];
  todayMenu: Record<MenuMeal, MenuItem[]>;
  anytime: Record<AnytimeCategory, string[]>;
  onSubmit: () => void;
}) {
  const createOrder = useMutation(api.dining.createOrder);
  const [selectedResident, setSelectedResident] = useState<Doc<"leads"> | null>(null);
  const [form, setForm] = useState({
    meal: "Dinner" as Meal,
    allergies: "",
    dietPrefs: "",
    texture: "Regular/Easy to Chew",
    fluid: "Thin",
    beverage: "Water",
    soup: "",
    dessert: "None",
    notes: "",
    cnaName: "",
    price: "12.00",
    guests: "",
    customEntree: "",
    customSides: "",
  });
  const [selectedEntree, setSelectedEntree] = useState("");
  const [selectedSides, setSelectedSides] = useState<string[]>([]);
  const [selectedSpecialDessert, setSelectedSpecialDessert] = useState("");
  const [saving, setSaving] = useState(false);
  const [resSearch, setResSearch] = useState("");

  const sf = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const mealItems = form.meal === "Snack" ? todayMenu["Dinner"] : (todayMenu[form.meal as MenuMeal] ?? []);
  const specialEntrees = mealItems.filter((i) => i.type === "entree");
  const specialSides = mealItems.filter((i) => i.type === "side");
  const specialDesserts = mealItems.filter((i) => i.type === "dessert");
  const bfastItems = (form.meal === "Breakfast" || form.meal === "Snack")
    ? [...(todayMenu["Breakfast"] ?? []).filter((i) => i.type === "entree"), ...anytime.breakfast.map((n) => ({ name: n, type: "entree" as const }))]
    : [];

  const entreePool = form.meal === "Breakfast" ? bfastItems
    : [...specialEntrees, ...anytime.lunchEntrees.map((n) => ({ name: n, type: "entree" as const }))];

  const sidePool = [...specialSides, ...anytime.sides.map((n) => ({ name: n, type: "side" as const }))];

  const filteredResidents = residents.filter((r) => {
    const q = resSearch.toLowerCase();
    if (!q) return r.stage === "moved_in";
    return r.stage === "moved_in" && (
      `${r.firstName} ${r.lastName}`.toLowerCase().includes(q) ||
      r.unitNumber?.toLowerCase().includes(q)
    );
  });

  const selectResident = (r: Doc<"leads">) => {
    setSelectedResident(r);
    setResSearch("");
    sf("allergies", r.allergies ?? "");
    sf("dietPrefs", [r.dietaryRestrictions, r.preferredName ? "" : ""].filter(Boolean).join(" | ") || "");
    sf("texture", r.mobilityAids?.includes("texture") ? "" : "Regular/Easy to Chew");
  };

  const toggleSide = (name: string) => {
    setSelectedSides((prev) =>
      prev.includes(name) ? prev.filter((s) => s !== name) : [...prev, name]
    );
  };

  const handleSubmit = async () => {
    if (!selectedResident) { toast.error("Please select a resident"); return; }
    const entree = form.customEntree.trim() || selectedEntree;
    if (!entree) { toast.error("Please select or enter an entree"); return; }
    if (!form.cnaName.trim()) { toast.error("Please enter your name"); return; }
    const sides = [...selectedSides];
    if (form.customSides.trim()) sides.push(form.customSides.trim());
    const dessert = selectedSpecialDessert || (form.dessert !== "None" ? form.dessert : undefined);
    const guestMeals = parseGuestMeals(form.guests);
    if (guestMeals === undefined) { toast.error("Guests must be a whole number from 0 to 20"); return; }
    setSaving(true);
    try {
      await createOrder({
        leadId: selectedResident._id,
        residentName: `${selectedResident.firstName} ${selectedResident.lastName}`,
        room: selectedResident.unitNumber ?? undefined,
        meal: form.meal,
        allergies: form.allergies || undefined,
        dietPrefs: form.dietPrefs || undefined,
        texture: form.texture || undefined,
        fluidConsistency: form.fluid || undefined,
        entree,
        sides,
        beverage: form.beverage || undefined,
        soup: form.soup || undefined,
        dessert,
        notes: form.notes || undefined,
        cnaName: form.cnaName.trim(),
        price: parseFloat(form.price) || 12,
        guestMeals: guestMeals > 0 ? guestMeals : undefined,
      });
      toast.success("Order sent to kitchen!");
      // Reset
      setSelectedResident(null);
      setSelectedEntree("");
      setSelectedSides([]);
      setSelectedSpecialDessert("");
      setForm({ meal: "Dinner", allergies: "", dietPrefs: "", texture: "Regular/Easy to Chew", fluid: "Thin", beverage: "Water", soup: "", dessert: "None", notes: "", cnaName: form.cnaName, price: "12.00", guests: "", customEntree: "", customSides: "" });
      onSubmit();
    } catch {
      toast.error("Failed to submit order");
    } finally {
      setSaving(false);
    }
  };

  const todayDow = new Date().getDay();

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <UtensilsCrossed className="w-4 h-4" /> New Tray Order
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Resident select */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Resident *</Label>
              {selectedResident ? (
                <div className="flex items-center gap-2 border rounded-lg px-3 py-2 bg-muted/30">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{selectedResident.firstName} {selectedResident.lastName}</p>
                    {selectedResident.unitNumber && <p className="text-xs text-muted-foreground">Room {selectedResident.unitNumber}</p>}
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setSelectedResident(null)}><X className="w-3.5 h-3.5" /></Button>
                </div>
              ) : (
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-muted-foreground" />
                  <Input
                    className="pl-8 text-sm"
                    placeholder="Search resident name or room..."
                    value={resSearch}
                    onChange={(e) => setResSearch(e.target.value)}
                  />
                  {resSearch && (
                    <div className="absolute top-full left-0 right-0 z-50 bg-card border rounded-lg shadow-lg mt-1 max-h-48 overflow-y-auto">
                      {filteredResidents.length === 0 ? (
                        <p className="px-3 py-2 text-xs text-muted-foreground">No residents found</p>
                      ) : filteredResidents.slice(0, 10).map((r) => (
                        <button
                          key={r._id}
                          onClick={() => selectResident(r)}
                          className="w-full text-left px-3 py-2 text-sm hover:bg-muted/50 transition-colors flex items-center justify-between cursor-pointer"
                        >
                          <span>{r.firstName} {r.lastName}{r.preferredName ? ` (${r.preferredName})` : ""}</span>
                          {r.unitNumber && <span className="text-xs text-muted-foreground">Rm {r.unitNumber}</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Meal</Label>
              <Select value={form.meal} onValueChange={(v) => { sf("meal", v); setSelectedEntree(""); setSelectedSides([]); setSelectedSpecialDessert(""); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MEALS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Allergy/diet banner */}
          {selectedResident && hasAllergy(form.allergies) && (
            <div className="flex items-center gap-2 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2">
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
              <p className="text-sm font-semibold text-red-700 dark:text-red-400">ALLERGY ALERT: {form.allergies}</p>
            </div>
          )}

          {/* Dietary info */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Allergies <span className="text-muted-foreground">(auto-filled)</span></Label>
              <Input value={form.allergies} onChange={(e) => sf("allergies", e.target.value)} placeholder="None known" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Diet / Special Orders <span className="text-muted-foreground">(auto-filled)</span></Label>
              <Input value={form.dietPrefs} onChange={(e) => sf("dietPrefs", e.target.value)} placeholder="Diet notes" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Texture <span className="text-muted-foreground">(auto-filled)</span></Label>
              <Select value={form.texture} onValueChange={(v) => sf("texture", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{TEXTURES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Beverage</Label>
              <Select value={form.beverage} onValueChange={(v) => sf("beverage", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{BEVERAGES.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>

          {/* Entrees */}
          <div className="space-y-2 border-t pt-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
              <span>Entrees — {DAYS[todayDow]}'s {form.meal}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {entreePool.map((item) => {
                const isSpecial = specialEntrees.some((s) => s.name === item.name);
                const selected = selectedEntree === item.name;
                return (
                  <button
                    key={item.name}
                    onClick={() => { setSelectedEntree(item.name); sf("customEntree", ""); }}
                    className={cn(
                      "px-3 py-1.5 rounded-lg border text-sm transition-colors cursor-pointer text-left",
                      selected
                        ? "bg-primary text-primary-foreground border-primary"
                        : isSpecial
                          ? "border-green-400 bg-green-50 dark:bg-green-950/30 text-green-800 dark:text-green-300 hover:border-green-500"
                          : "border-border bg-background hover:border-primary/50 hover:bg-muted/50"
                    )}
                  >
                    {item.name}
                    {isSpecial && !selected && <span className="ml-1.5 text-[10px] font-bold text-green-700 dark:text-green-400">SPECIAL</span>}
                  </button>
                );
              })}
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Custom / other entree</Label>
              <Input
                value={form.customEntree}
                onChange={(e) => { sf("customEntree", e.target.value); if (e.target.value) setSelectedEntree(""); }}
                placeholder="Type here if not listed above"
              />
            </div>
          </div>

          {/* Sides */}
          <div className="space-y-2 border-t pt-4">
            <p className="text-sm font-semibold text-muted-foreground">Sides</p>
            <div className="flex flex-wrap gap-2">
              {sidePool.map((item) => {
                const isSpecial = specialSides.some((s) => s.name === item.name);
                const selected = selectedSides.includes(item.name);
                return (
                  <button
                    key={item.name}
                    onClick={() => toggleSide(item.name)}
                    className={cn(
                      "px-3 py-1.5 rounded-lg border text-sm transition-colors cursor-pointer",
                      selected
                        ? "bg-primary text-primary-foreground border-primary"
                        : isSpecial
                          ? "border-green-400 bg-green-50 dark:bg-green-950/30 text-green-800 dark:text-green-300 hover:border-green-500"
                          : "border-border bg-background hover:border-primary/50 hover:bg-muted/50"
                    )}
                  >
                    {item.name}
                    {isSpecial && !selected && <span className="ml-1.5 text-[10px] font-bold text-green-700 dark:text-green-400">SPECIAL</span>}
                  </button>
                );
              })}
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Additional sides</Label>
              <Input value={form.customSides} onChange={(e) => sf("customSides", e.target.value)} placeholder="Any extras..." />
            </div>
          </div>

          {/* Dessert + soup */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t pt-4">
            <div className="space-y-2">
              <p className="text-sm font-semibold text-muted-foreground">Dessert</p>
              {specialDesserts.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {specialDesserts.map((d) => (
                    <button
                      key={d.name}
                      onClick={() => setSelectedSpecialDessert(d.name === selectedSpecialDessert ? "" : d.name)}
                      className={cn(
                        "px-3 py-1.5 rounded-lg border text-sm transition-colors cursor-pointer",
                        selectedSpecialDessert === d.name
                          ? "bg-primary text-primary-foreground border-primary"
                          : "border-green-400 bg-green-50 dark:bg-green-950/30 text-green-800 dark:text-green-300"
                      )}
                    >
                      {d.name} <span className="text-[10px] font-bold">SPECIAL</span>
                    </button>
                  ))}
                </div>
              )}
              {!selectedSpecialDessert && (
                <Select value={form.dessert} onValueChange={(v) => sf("dessert", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{DESSERTS_ANYTIME.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                </Select>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Soup of the day</Label>
              <Input value={form.soup} onChange={(e) => sf("soup", e.target.value)} placeholder="Ask kitchen" />
              <Label className="text-xs mt-2">Fluid consistency</Label>
              <Input value={form.fluid} onChange={(e) => sf("fluid", e.target.value)} placeholder="Thin" />
            </div>
          </div>

          {/* Notes + CNA */}
          <div className="space-y-1.5 border-t pt-4">
            <Label className="text-xs">Special instructions / prep notes</Label>
            <Textarea value={form.notes} onChange={(e) => sf("notes", e.target.value)} placeholder="Additional notes for the kitchen..." rows={2} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5 col-span-2 sm:col-span-1">
              <Label className="text-xs">CNA Name *</Label>
              <Input value={form.cnaName} onChange={(e) => sf("cnaName", e.target.value)} placeholder="Your name" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Tray Charge ($)</Label>
              <Input type="number" value={form.price} onChange={(e) => sf("price", e.target.value)} step="0.50" min="0" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Guests eating</Label>
              <Input type="number" value={form.guests} onChange={(e) => sf("guests", e.target.value)} step="1" min="0" max="20" placeholder="0" />
            </div>
          </div>

          <Button className="w-full" onClick={handleSubmit} disabled={saving}>
            {saving ? "Submitting..." : "Submit to Kitchen"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

// ─── Kitchen Queue ────────────────────────────────────────────────────────────

function KitchenQueue() {
  const [filter, setFilter] = useState<"all" | OrderStatus>("all");
  const orders = useQuery(api.dining.listOrders, { status: filter }) ?? [];
  const updateStatus = useMutation(api.dining.updateOrderStatus);
  const deleteOrder = useMutation(api.dining.deleteOrder);

  const handleStatus = async (id: Id<"dining_orders">, status: OrderStatus) => {
    try { await updateStatus({ id, status }); toast.success("Status updated"); }
    catch { toast.error("Failed to update status"); }
  };
  const handleDelete = async (id: Id<"dining_orders">) => {
    try { await deleteOrder({ id }); toast.success("Order removed"); }
    catch { toast.error("Failed to remove order"); }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h2 className="text-base font-semibold flex items-center gap-2"><ChefHat className="w-4 h-4" /> Kitchen Queue</h2>
        <div className="flex gap-1 border rounded-lg overflow-hidden">
          {(["all", "pending", "ready", "delivered"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={cn(
                "px-3 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer",
                filter === f ? "bg-primary text-primary-foreground" : "hover:bg-muted"
              )}
            >
              {f === "all" ? "All" : f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {orders.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ChefHat /></EmptyMedia>
            <EmptyTitle>No tickets</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-3">
          {orders.map((o) => (
            <Card key={o._id} className="overflow-hidden">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-sm">{o.residentName}</p>
                      {o.room && <span className="text-xs text-muted-foreground">Rm {o.room}</span>}
                      <span className="text-xs text-muted-foreground">· {o.meal}</span>
                      {o.cnaName && <span className="text-xs text-muted-foreground">· CNA: {o.cnaName}</span>}
                    </div>
                    <p className="text-xs text-muted-foreground">{format(new Date(o._creationTime), "MMM d, h:mm a")}</p>
                    {o.allergies && hasAllergy(o.allergies) && (
                      <div className="flex items-center gap-1.5 mt-1 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded px-2 py-1">
                        <AlertTriangle className="w-3 h-3 text-red-700 shrink-0" />
                        <p className="text-xs font-bold text-red-700 dark:text-red-400">ALLERGY: {o.allergies}</p>
                      </div>
                    )}
                    {o.texture && o.texture !== "Regular/Easy to Chew" && (
                      <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 mt-0.5">⚠ Texture: {o.texture}</p>
                    )}
                    {o.fluidConsistency && o.fluidConsistency !== "Thin" && (
                      <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 mt-0.5">⚠ Fluid: {o.fluidConsistency}</p>
                    )}
                  </div>
                  <StatusBadge status={o.status} />
                </div>

                <div className="bg-muted/30 rounded-lg px-3 py-2 space-y-1 text-sm">
                  <div><span className="text-xs font-bold text-muted-foreground uppercase tracking-wide">Entree </span>{o.entree}</div>
                  {o.sides.length > 0 && <div><span className="text-xs font-bold text-muted-foreground uppercase tracking-wide">Sides </span>{o.sides.join(", ")}</div>}
                  {o.soup && <div><span className="text-xs font-bold text-muted-foreground uppercase tracking-wide">Soup </span>{o.soup}</div>}
                  {o.beverage && <div><span className="text-xs font-bold text-muted-foreground uppercase tracking-wide">Beverage </span>{o.beverage}</div>}
                  {o.dessert && <div><span className="text-xs font-bold text-muted-foreground uppercase tracking-wide">Dessert </span>{o.dessert}</div>}
                  {o.notes && <div><span className="text-xs font-bold text-muted-foreground uppercase tracking-wide">Notes </span>{o.notes}</div>}
                </div>

                <div className="flex gap-2 flex-wrap items-center">
                  <KitchenTicket order={o} />
                  {o.status === "pending" && (
                    <Button size="sm" variant="ghost" className="text-green-700 bg-green-50 dark:bg-green-950/30 hover:bg-green-100 dark:hover:bg-green-950/50 border border-green-200 dark:border-green-800" onClick={() => handleStatus(o._id, "ready")}>
                      <Check className="w-3.5 h-3.5 mr-1" /> Mark Ready
                    </Button>
                  )}
                  {o.status === "ready" && (
                    <Button size="sm" variant="ghost" className="text-blue-700 bg-blue-50 dark:bg-blue-950/30 hover:bg-blue-100 dark:hover:bg-blue-950/50 border border-blue-200 dark:border-blue-800" onClick={() => handleStatus(o._id, "delivered")}>
                      <Truck className="w-3.5 h-3.5 mr-1" /> Mark Delivered
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10" onClick={() => handleDelete(o._id)}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Always-available menu ────────────────────────────────────────────────────

function AnytimeMenus() {
  const anytime = useQuery(api.dining.getAnytimeMenus);
  const updateAnytime = useMutation(api.dining.updateAnytimeCategory);
  const [saving, setSaving] = useState(false);
  const [atEditing, setAtEditing] = useState<AnytimeCategory | null>(null);
  const [atItems, setAtItems] = useState<string[]>([]);
  const [atNew, setAtNew] = useState("");

  const openAtEditor = (cat: AnytimeCategory) => {
    setAtEditing(cat);
    setAtItems([...(anytime?.[cat] ?? [])]);
    setAtNew("");
  };
  const saveAnytime = async () => {
    if (!atEditing) return;
    setSaving(true);
    try {
      await updateAnytime({ category: atEditing, items: atItems });
      toast.success("Saved");
      setAtEditing(null);
    } catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  };

  return (
    <div className="space-y-6">
      {/* Always available */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Always Available — 7:30am–6:00pm daily</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {([
              { key: "breakfast" as const, label: "Breakfast" },
              { key: "lunchEntrees" as const, label: "Lunch/Dinner Entrees" },
              { key: "sides" as const, label: "Sides" },
            ]).map(({ key, label }) => (
              <div key={key} className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold">{label}</p>
                  <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => openAtEditor(key)}>Edit</Button>
                </div>
                <div className="space-y-1">
                  {(anytime?.[key] ?? []).map((item) => (
                    <div key={item} className="text-xs text-muted-foreground px-2 py-1 bg-muted/30 rounded">{item}</div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Beverages note */}
          <div className="mt-4 pt-4 border-t">
            <p className="text-xs font-semibold text-muted-foreground mb-2">Beverages (always offered)</p>
            <div className="flex flex-wrap gap-1.5">
              {BEVERAGES.map((b) => <span key={b} className="text-xs bg-muted px-2 py-0.5 rounded-full text-muted-foreground">{b}</span>)}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Always-available edit dialog */}
      {atEditing && (
        <Dialog open onOpenChange={() => setAtEditing(null)}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Edit {atEditing === "breakfast" ? "Breakfast" : atEditing === "lunchEntrees" ? "Lunch/Dinner Entrees" : "Sides"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-2 max-h-64 overflow-y-auto py-1">
              {atItems.map((item, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input className="flex-1 text-sm h-8" value={item} onChange={(e) => setAtItems((prev) => prev.map((x, j) => j === i ? e.target.value : x))} />
                  <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => setAtItems((prev) => prev.filter((_, j) => j !== i))}>
                    <X className="w-3.5 h-3.5 text-muted-foreground" />
                  </Button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                className="flex-1 text-sm h-8"
                placeholder="Add item..."
                value={atNew}
                onChange={(e) => setAtNew(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && atNew.trim()) { setAtItems((p) => [...p, atNew.trim()]); setAtNew(""); } }}
              />
              <Button size="sm" variant="ghost" className="h-8" onClick={() => { if (atNew.trim()) { setAtItems((p) => [...p, atNew.trim()]); setAtNew(""); } }}>
                <Plus className="w-3.5 h-3.5" />
              </Button>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setAtEditing(null)}>Cancel</Button>
              <Button onClick={saveAnytime} disabled={saving}>{saving ? "Saving..." : "Save"}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

// ─── Billing ──────────────────────────────────────────────────────────────────

function BillingView() {
  const now = new Date();
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  const billing = useQuery(api.dining.getBillingForMonth, { billingMonth: month });

  // Last 6 months options
  const monthOptions: string[] = [];
  for (let i = 0; i < 6; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    monthOptions.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }

  if (!billing) return <Skeleton className="h-64 w-full" />;

  // Group by resident
  const byResident: Record<string, { name: string; room?: string; orders: DiningOrder[] }> = {};
  for (const o of billing.orders) {
    if (!byResident[o.leadId]) byResident[o.leadId] = { name: o.residentName, room: o.room, orders: [] };
    byResident[o.leadId].orders.push(o);
  }
  const residentRows = Object.values(byResident).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 flex-wrap">
        <h2 className="text-base font-semibold flex items-center gap-2"><DollarSign className="w-4 h-4" /> Monthly Billing</h2>
        <Select value={month} onValueChange={setMonth}>
          <SelectTrigger className="w-40 h-8 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            {monthOptions.map((m) => <SelectItem key={m} value={m}>{billingMonthLabel(m)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        {[
          { label: "Total Trays", value: billing.totals.trays, icon: UtensilsCrossed },
          { label: "Total Revenue", value: `$${billing.totals.revenue.toFixed(2)}`, icon: DollarSign },
          { label: "Unique Residents", value: residentRows.length, icon: Users },
        ].map(({ label, value, icon: Icon }) => (
          <div key={label} className="bg-muted/50 rounded-xl p-4 flex items-center gap-3">
            <Icon className="w-5 h-5 text-muted-foreground shrink-0" />
            <div>
              <p className="text-xl font-bold leading-none">{value}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* By resident summary */}
      {residentRows.length > 0 && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-sm">By Resident</CardTitle></CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left px-4 py-2 text-xs font-semibold text-muted-foreground uppercase">Resident</th>
                    <th className="text-left px-4 py-2 text-xs font-semibold text-muted-foreground uppercase">Room</th>
                    <th className="text-right px-4 py-2 text-xs font-semibold text-muted-foreground uppercase">Trays</th>
                    <th className="text-right px-4 py-2 text-xs font-semibold text-muted-foreground uppercase">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {residentRows.map((r) => (
                    <tr key={r.name} className="border-b last:border-0 hover:bg-muted/20">
                      <td className="px-4 py-2 font-medium">{r.name}</td>
                      <td className="px-4 py-2 text-muted-foreground">{r.room ?? "—"}</td>
                      <td className="px-4 py-2 text-right">{r.orders.length}</td>
                      <td className="px-4 py-2 text-right font-semibold">${r.orders.reduce((s, o) => s + o.price, 0).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* All charges */}
      {billing.orders.length > 0 && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-sm">All Charges</CardTitle></CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left px-4 py-2 text-xs font-semibold text-muted-foreground uppercase">Date/Time</th>
                    <th className="text-left px-4 py-2 text-xs font-semibold text-muted-foreground uppercase">Resident</th>
                    <th className="text-left px-4 py-2 text-xs font-semibold text-muted-foreground uppercase">Meal</th>
                    <th className="text-left px-4 py-2 text-xs font-semibold text-muted-foreground uppercase">Entree</th>
                    <th className="text-left px-4 py-2 text-xs font-semibold text-muted-foreground uppercase">CNA</th>
                    <th className="text-right px-4 py-2 text-xs font-semibold text-muted-foreground uppercase">Amt</th>
                  </tr>
                </thead>
                <tbody>
                  {billing.orders.map((o) => (
                    <tr key={o._id} className="border-b last:border-0 hover:bg-muted/20">
                      <td className="px-4 py-2 text-muted-foreground whitespace-nowrap">{format(new Date(o._creationTime), "MMM d, h:mm a")}</td>
                      <td className="px-4 py-2">{o.residentName}</td>
                      <td className="px-4 py-2 text-muted-foreground">{o.meal}</td>
                      <td className="px-4 py-2 text-muted-foreground max-w-[180px] truncate">{o.entree}</td>
                      <td className="px-4 py-2 text-muted-foreground">{o.cnaName ?? "—"}</td>
                      <td className="px-4 py-2 text-right font-medium">${o.price.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {billing.orders.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><DollarSign /></EmptyMedia>
            <EmptyTitle>No charges for {billingMonthLabel(month)}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  );
}

// ─── Dietary Summary Tab ──────────────────────────────────────────────────────

function DietaryTab({ residents }: { residents: Doc<"leads">[] }) {
  const [search, setSearch] = useState("");
  const movedIn = residents.filter((r) => r.stage === "moved_in");

  const filtered = movedIn.filter((r) => {
    const q = search.toLowerCase();
    if (!q) return true;
    return `${r.firstName} ${r.lastName}`.toLowerCase().includes(q) ||
      (r.unitNumber ?? "").toLowerCase().includes(q) ||
      (r.allergies ?? "").toLowerCase().includes(q);
  });

  const summaryRows = movedIn.map((r) => ({
    name: `${r.firstName} ${r.lastName}`,
    room: r.unitNumber,
    allergies: r.allergies,
    dietaryRestrictions: r.dietaryRestrictions,
    mobilityAids: r.mobilityAids,
  }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <FileText className="w-4 h-4" /> Dietary Summary
          </h2>
          <p className="text-xs text-muted-foreground">{plural(movedIn.length, "current resident")}</p>
        </div>
        <DietarySummaryPrint residents={summaryRows} />
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
        <Input
          className="pl-9"
          placeholder="Search by name, room, or allergy..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-8">No residents found.</p>
      ) : (
        <div className="rounded-xl border overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/40 border-b">
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Room</th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Resident</th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Allergies</th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide hidden sm:table-cell">Diet Restrictions</th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide hidden md:table-cell">Texture / Notes</th>
              </tr>
            </thead>
            <tbody>
              {filtered
                .sort((a, b) => (a.unitNumber ?? "").localeCompare(b.unitNumber ?? "") || `${a.lastName}${a.firstName}`.localeCompare(`${b.lastName}${b.firstName}`))
                .map((r) => {
                  const alert = hasAllergy(r.allergies);
                  return (
                    <tr key={r._id} className={cn("border-b last:border-0", alert ? "bg-red-50/60 dark:bg-red-950/20" : "hover:bg-muted/20")}>
                      <td className="px-4 py-2.5 font-semibold">{r.unitNumber ?? "—"}</td>
                      <td className="px-4 py-2.5">
                        <span className={alert ? "font-semibold" : ""}>{r.firstName} {r.lastName}</span>
                      </td>
                      <td className="px-4 py-2.5">
                        {alert ? (
                          <span className="flex items-center gap-1 text-red-700 dark:text-red-400 font-semibold text-xs">
                            <AlertTriangle className="w-3 h-3 shrink-0" /> {r.allergies}
                          </span>
                        ) : (
                          <span className="text-muted-foreground text-xs">{r.allergies || "None known"}</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground hidden sm:table-cell">{r.dietaryRestrictions ?? "—"}</td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground hidden md:table-cell">{r.mobilityAids ?? "—"}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function DiningPage() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => TABS.find((t) => t.id === params.get("tab"))?.id ?? "order");
  const pendingCount = useQuery(api.dining.getPendingCount) ?? 0;

  const residents = useQuery(api.leads.list, {}) ?? [];
  const [today] = useState(todayLocal);
  const cycleToday = useQuery(api.menuCycle.today, { today });
  const anytime = useQuery(api.dining.getAnytimeMenus);
  const me = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list, {});
  const { homeId: picked, choose: setPicked } = useHomeCommunity();
  // Corporate has no community of their own, so logs default to the first one
  const locationId = picked ?? me?.locationId ?? (me?.role === "corporate" ? locations?.[0]?._id : undefined);
  const locationName = locations?.find((l) => l._id === locationId)?.name ?? "";

  const isLoading = !cycleToday || !anytime;
  const todayMenu: Record<MenuMeal, MenuItem[]> = cycleToday ?? { Breakfast: [], Lunch: [], Dinner: [] };

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-5xl mx-auto p-4 md:p-6 space-y-5">
        {/* Header */}
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><UtensilsCrossed className="w-5 h-5" /> Dining Services</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Tray orders, kitchen queue, menus & billing — The Abbington</p>
        </div>
        {(tab === "subs" || tab === "consults" || tab === "inspections") && <CommunityPicker value={locationId ?? null} onChange={setPicked} />}

        {/* Tabs */}
        <div className="flex gap-1 border-b overflow-x-auto">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={cn(
                "flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer -mb-px relative",
                tab === id
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
              )}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              {label}
              {id === "kitchen" && pendingCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {pendingCount > 99 ? "99+" : pendingCount}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Tab content */}
        {tab === "order" && (
          isLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-8 w-64" />
              <Skeleton className="h-64 w-full" />
            </div>
          ) : (
            <OrderForm
              residents={residents}
              todayMenu={todayMenu}
              anytime={anytime}
              onSubmit={() => setTab("kitchen")}
            />
          )
        )}
        {tab === "kitchen" && <KitchenQueue />}
        {tab === "menus" && <div className="space-y-6"><CycleMenu /><AnytimeMenus /></div>}
        {tab === "subs" && <SubstitutionLog locationId={locationId} locationName={locationName} />}
        {tab === "dietary" && <DietaryTab residents={residents} />}
        {tab === "consults" && <DietConsults locationId={locationId} />}
        {tab === "inspections" && <KitchenInspections locationId={locationId} />}
        {tab === "billing" && <BillingView />}
      </div>
    </div>
  );
}
