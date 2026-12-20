import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";

type Props = { to: string; icon: LucideIcon; title: string; description: string };

/** A Settings card that opens a full settings page. */
export default function SettingsLinkCard({ to, icon: Icon, title, description }: Props) {
  return (
    <Link to={to} className="block cursor-pointer group">
      <Card className="transition-colors group-hover:border-primary/50">
        <CardHeader className="flex flex-row items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4 text-primary" />
          </div>
          <div className="flex-1">
            <CardTitle className="text-base">{title}</CardTitle>
            <CardDescription className="text-xs mt-0.5">{description}</CardDescription>
          </div>
          <ChevronRight className="size-4 text-muted-foreground" />
        </CardHeader>
      </Card>
    </Link>
  );
}
