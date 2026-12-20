import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { FileText, GraduationCap } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "@/convex/_generated/api.js";
import { Button } from "@/components/ui/button.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import ManagerBoard from "./_components/manager-board.tsx";
import MyTraining from "./_components/my-training.tsx";

import { usePermissions } from "@/hooks/use-permissions.ts";

function TrainingInner() {
  const me = useQuery(api.users.getCurrentUser);
  const perms = usePermissions();
  if (me === undefined || !perms.loaded) return <Skeleton className="h-72 w-full" />;
  if (!me) return null;
  const isManager = perms.can("training", "manage");
  const isCorporate = me.role === "corporate";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><GraduationCap className="w-6 h-6 text-primary" />Staff Training</h1>
          <p className="text-sm text-muted-foreground">Orientation, one-on-one hours, core competencies and annual in-service under Utah R432-270-8.</p>
        </div>
        <Button asChild variant="ghost" size="sm" className="cursor-pointer">
          <Link to="/documents"><FileText className="w-4 h-4" />Blank state forms</Link>
        </Button>
      </div>
      {isManager ? (
        <Tabs defaultValue="team">
          <TabsList>
            <TabsTrigger value="team" className="cursor-pointer">Team</TabsTrigger>
            <TabsTrigger value="mine" className="cursor-pointer">My training</TabsTrigger>
          </TabsList>
          <TabsContent value="team" className="pt-3">
            <ManagerBoard selfName={me.name ?? "Manager"} isCorporate={isCorporate} defaultLocation={me.locationId} />
          </TabsContent>
          <TabsContent value="mine" className="pt-3"><MyTraining /></TabsContent>
        </Tabs>
      ) : <MyTraining />}
    </div>
  );
}

export default function TrainingPage() {
  return (
    <div className="max-w-5xl mx-auto px-4 py-6">
      <AuthLoading><Skeleton className="h-72 w-full" /></AuthLoading>
      <Unauthenticated>
        <div className="py-16 text-center space-y-3"><p className="text-muted-foreground">Sign in to view training records.</p><SignInButton /></div>
      </Unauthenticated>
      <Authenticated><TrainingInner /></Authenticated>
    </div>
  );
}
