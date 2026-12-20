import type { api } from "@/convex/_generated/api.js";
import type { FunctionReturnType } from "convex/server";
import { LEVEL_LABELS, type RoleKey } from "@/convex/permissionsLogic.ts";
import { cn } from "@/lib/utils.ts";
import { LEVEL_SHORT, LEVEL_TONE } from "@/lib/permission-levels.ts";

type Overview = NonNullable<FunctionReturnType<typeof api.permissions.overview>>;

/** Read-at-a-glance grid of every area by every role. Clicking a role opens it for editing. */
export default function PermissionGrid({ data, onPick }: { data: Overview; onPick: (role: RoleKey) => void }) {
  return (
    <div className="overflow-auto border rounded-lg max-h-[70vh]">
      <table className="text-xs border-collapse">
        <thead className="sticky top-0 z-10 bg-background">
          <tr>
            <th className="sticky left-0 z-20 bg-background text-left font-medium px-3 py-2 border-b min-w-48">Area</th>
            {data.roles.map((r) => (
              <th key={r.role} className="border-b px-1 py-2 font-medium align-bottom">
                <button
                  type="button"
                  onClick={() => onPick(r.role)}
                  className="cursor-pointer [writing-mode:vertical-rl] rotate-180 whitespace-nowrap hover:text-primary"
                >
                  {r.label}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.areas.map((a) => (
            <tr key={a.key} className="hover:bg-muted/40">
              <td className="sticky left-0 bg-background px-3 py-1.5 border-b">
                <span className="font-medium">{a.label}</span>
                <span className="text-muted-foreground"> · {a.group}</span>
              </td>
              {data.roles.map((r) => {
                const cell = r.levels.find((l) => l.area === a.key);
                if (!cell) return <td key={r.role} className="border-b" />;
                return (
                  <td key={r.role} className="border-b p-0.5 text-center">
                    <button
                      type="button"
                      onClick={() => onPick(r.role)}
                      title={`${r.label}: ${LEVEL_LABELS[cell.level]}${cell.setHere ? " (changed)" : ""}`}
                      className={cn(
                        "cursor-pointer w-7 h-6 rounded font-semibold",
                        LEVEL_TONE[cell.level],
                        cell.setHere && "ring-2 ring-amber-500",
                      )}
                    >
                      {LEVEL_SHORT[cell.level]}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
