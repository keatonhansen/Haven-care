import { Link } from "react-router-dom";
import { PackageCheck, Thermometer, Trash2 } from "lucide-react";
import { usePermissions } from "@/hooks/use-permissions.ts";

const LINKS = [
  { to: "/med-safety?tab=fridge", label: "Fridge temps", icon: Thermometer },
  { to: "/med-safety?tab=waste", label: "Destruction log", icon: Trash2 },
  { to: "/move-out", label: "Discharge med returns", icon: PackageCheck },
] as const;

/** Med logs reachable from Med Pass: fridge temps (36–46 °F), two-witness destruction, discharge returns. */
export default function MedLogLinks() {
  const { can } = usePermissions();
  if (!can("med_oversight", "edit") && !can("med_safety", "edit")) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {LINKS.map(({ to, label, icon: Icon }) => (
        <Link key={to} to={to} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium hover:bg-accent cursor-pointer">
          <Icon className="size-3.5" />{label}
        </Link>
      ))}
    </div>
  );
}
