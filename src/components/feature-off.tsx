import { Link } from "react-router-dom";
import { PowerOff } from "lucide-react";
import { featureLabel, type FeatureKey } from "@/convex/featuresLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";

/** Shown in place of a page whose section an administrator has turned off. */
export default function FeatureOff({ feature }: { feature: FeatureKey }) {
  return (
    <div className="p-6 max-w-xl mx-auto pt-20">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><PowerOff /></EmptyMedia>
          <EmptyTitle>{featureLabel(feature)} is turned off</EmptyTitle>
          <EmptyDescription>An administrator has turned this section off for your community. Ask them if you need it back on.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild size="sm" className="cursor-pointer"><Link to="/">Go to dashboard</Link></Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}
