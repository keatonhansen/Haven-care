import { Link } from "react-router-dom";
import { Star } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card.tsx";
import type { NavItem } from "@/pages/_lib/nav-items.ts";

/** Quick links at the top of the dashboard: the person's starred pages, or their role's suggestions. */
export default function Shortcuts({ items, starred }: { items: NavItem[]; starred: boolean }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="shortcuts-title" className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="shortcuts-title" className="text-sm font-semibold tracking-tight">
          {starred ? "Your starred pages" : "Shortcuts for your role"}
        </h2>
        {!starred &&
          <p className="hidden sm:flex text-xs text-muted-foreground items-center gap-1">
            <Star className="w-3 h-3" /> Star pages in the menu to pin your own
          </p>}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
        {items.map((item) => (
          <Link key={item.to} to={item.to} className="group block cursor-pointer">
            <Card className="py-0 h-full transition-all hover:shadow-md hover:-translate-y-0.5 hover:border-primary/40">
              <CardContent className="p-3 flex flex-col items-start gap-2">
                <span className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                  <item.icon className="w-4 h-4" />
                </span>
                <span className="text-xs font-medium leading-snug line-clamp-2">{item.label}</span>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </section>
  );
}

