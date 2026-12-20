import { useState, useEffect } from "react";
import NameAvatar from "@/components/name-avatar.tsx";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Button } from "@/components/ui/button.tsx";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Mail, DollarSign, Save, MapPin, Plus, Building2, KeyRound, Cable } from "lucide-react";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { usePermissions } from "@/hooks/use-permissions.ts";
import FeatureSwitches from "./_components/feature-switches.tsx";
import AutoLockCard from "./_components/auto-lock-card.tsx";
import SettingsLinkCard from "./_components/settings-link-card.tsx";

const ROLE_OPTIONS: { value: NonNullable<Doc<"users">["role"]>; label: string }[] = [
  { value: "corporate", label: "Corporate (all locations)" },
  { value: "admin", label: "Admin" },
  { value: "sales", label: "Sales / Marketing" },
  { value: "nursing", label: "Nursing" },
  { value: "billing", label: "Billing / Business Office" },
  { value: "maintenance", label: "Maintenance" },
  { value: "front_desk", label: "Front Desk / Receptionist" },
  { value: "cna", label: "CNA" },
  { value: "med_tech", label: "Med Tech" },
  { value: "dining", label: "Dining (Server / Cook / Dishwasher)" },
  { value: "housekeeper", label: "Housekeeper" },
  { value: "driver", label: "Driver" },
  { value: "activities", label: "Activities" },
  { value: "clinical", label: "Clinical" },
  { value: "marketing", label: "Marketing" },
  { value: "scheduling", label: "Scheduling" },
];

function EmailSettingsCard() {
  const emailSettings = useQuery(api.settings.getMultiple, {
    keys: ["accountant_email", "sender_email", "maintenance_email"],
  });
  const setSetting = useMutation(api.settings.set);

  const [accountantEmail, setAccountantEmail] = useState("");
  const [senderEmail, setSenderEmail] = useState("");
  const [maintenanceEmail, setMaintenanceEmail] = useState("");
  const [saving, setSaving] = useState(false);

  // Populate from DB once loaded
  useEffect(() => {
    if (emailSettings) {
      if (emailSettings["accountant_email"]) setAccountantEmail(emailSettings["accountant_email"]);
      if (emailSettings["sender_email"]) setSenderEmail(emailSettings["sender_email"]);
      if (emailSettings["maintenance_email"]) setMaintenanceEmail(emailSettings["maintenance_email"]);
    }
  }, [emailSettings]);

  const handleSave = async () => {
    if (!senderEmail.trim()) {
      toast.error("Sender email is required");
      return;
    }
    setSaving(true);
    try {
      const saves = [setSetting({ key: "sender_email", value: senderEmail.trim() })];
      if (accountantEmail.trim()) saves.push(setSetting({ key: "accountant_email", value: accountantEmail.trim() }));
      if (maintenanceEmail.trim()) saves.push(setSetting({ key: "maintenance_email", value: maintenanceEmail.trim() }));
      await Promise.all(saves);
      toast.success("Email settings saved");
    } catch {
      toast.error("Failed to save settings. Only admins can change settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-green-100 dark:bg-green-950/30 flex items-center justify-center">
            <DollarSign className="w-4 h-4 text-green-700 dark:text-green-400" />
          </div>
          <div>
            <CardTitle className="text-base">Email Notification Settings</CardTitle>
            <CardDescription className="text-xs mt-0.5">
              Configure who receives automated email alerts for work orders and payment documents.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {emailSettings === undefined ? (
          <div className="space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label>Sender Email (From Address) <span className="text-destructive">*</span></Label>
              <Input
                type="email"
                placeholder="admissions@abbington.com"
                value={senderEmail}
                onChange={(e) => setSenderEmail(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Must be a verified sender in the <strong>Emails tab</strong> of the App Builder. Used for all outgoing emails.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label>Maintenance Director Email</Label>
              <Input
                type="email"
                placeholder="maintenance@abbington.com"
                value={maintenanceEmail}
                onChange={(e) => setMaintenanceEmail(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">Work order email alerts will be sent to this address.</p>
            </div>

            <div className="space-y-1.5">
              <Label>Corporate Accountant Email</Label>
              <Input
                type="email"
                placeholder="accountant@abbington.com"
                value={accountantEmail}
                onChange={(e) => setAccountantEmail(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">Payment document notifications will be sent to this address.</p>
            </div>

            <div className="bg-muted/50 rounded-lg p-3 text-xs text-muted-foreground space-y-1">
              <p className="font-medium text-foreground">Automatic email triggers:</p>
              <ul className="list-disc list-inside space-y-0.5 ml-1">
                <li>Work orders → Maintenance Director</li>
                <li>Initial / One Time / Recurring Payment docs signed → Accountant</li>
              </ul>
              <p className="mt-1 text-muted-foreground">Only admins can update these settings.</p>
            </div>

            <Button onClick={handleSave} disabled={saving} size="sm">
              <Save className="w-3.5 h-3.5 mr-1.5" />
              {saving ? "Saving..." : "Save Email Settings"}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function LocationsCard({ canManage }: { canManage: boolean }) {
  const locations = useQuery(api.locations.list);
  const seedAndBackfill = useMutation(api.locations.seedAndBackfill);
  const createLocation = useMutation(api.locations.create);
  const [seeding, setSeeding] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [adding, setAdding] = useState(false);

  const handleSeed = async () => {
    setSeeding(true);
    try {
      const result = await seedAndBackfill({});
      toast.success(
        `${result.created} location(s) created. ${result.backfilledUsers} staff and ${result.backfilledLeads} residents assigned to St. George.`,
      );
    } catch {
      toast.error("Failed to set up locations. Only corporate/admin can do this.");
    } finally {
      setSeeding(false);
    }
  };

  const handleAdd = async () => {
    if (!newName.trim() || !newSlug.trim()) {
      toast.error("Name and slug are required");
      return;
    }
    setAdding(true);
    try {
      await createLocation({ name: newName.trim(), slug: newSlug.trim().toLowerCase().replace(/\s+/g, "_") });
      toast.success("Location added");
      setNewName("");
      setNewSlug("");
      setShowAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add location");
    } finally {
      setAdding(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-950/30 flex items-center justify-center">
            <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <div>
            <CardTitle className="text-base">Locations</CardTitle>
            <CardDescription className="text-xs mt-0.5">
              Manage facility locations. Corporate staff see all locations; other staff are scoped to one.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {locations === undefined ? (
          <Skeleton className="h-24 w-full" />
        ) : locations.length === 0 ? (
          <div className="text-center py-6 space-y-3">
            <p className="text-sm text-muted-foreground">No locations set up yet.</p>
            {canManage && (
              <Button size="sm" onClick={handleSeed} disabled={seeding}>
                {seeding ? "Setting up..." : "Set Up 6 Default Locations"}
              </Button>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {locations.map((loc) => (
                <div key={loc._id} className="flex items-center gap-2 border rounded-lg px-3 py-2">
                  <Building2 className="w-4 h-4 text-muted-foreground shrink-0" />
                  <span className="text-sm font-medium truncate">{loc.name}</span>
                  {loc.isActive === false && <span className="text-xs text-muted-foreground ml-auto">Archived</span>}
                </div>
              ))}
            </div>
            {canManage && (
              <div className="pt-1">
                {showAdd ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs">Name</Label>
                      <Input className="h-8 w-40" placeholder="New Location" value={newName} onChange={(e) => setNewName(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Slug</Label>
                      <Input className="h-8 w-32" placeholder="new_location" value={newSlug} onChange={(e) => setNewSlug(e.target.value)} />
                    </div>
                    <Button size="sm" onClick={handleAdd} disabled={adding}>{adding ? "Adding..." : "Add"}</Button>
                    <Button size="sm" variant="ghost" onClick={() => setShowAdd(false)}>Cancel</Button>
                  </div>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => setShowAdd(true)}>
                    <Plus className="w-3.5 h-3.5 mr-1.5" /> Add Location
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export default function Settings() {
  const users = useQuery(api.users.list);
  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list);
  const updateRole = useMutation(api.users.updateRole);
  const assignUserLocation = useMutation(api.locations.assignUserLocation);
  const { can } = usePermissions();

  const canManage = currentUser?.role === "admin" || currentUser?.role === "corporate";

  const handleRoleChange = async (userId: Doc<"users">["_id"], role: NonNullable<Doc<"users">["role"]>) => {
    if (!role) return;
    try {
      await updateRole({ userId, role });
      toast.success("Role updated");
    } catch {
      toast.error("Failed to update role. Only admins/corporate can change roles.");
    }
  };

  const handleLocationChange = async (userId: Id<"users">, locationId: string) => {
    try {
      await assignUserLocation({ userId, locationId: locationId as Id<"locations"> });
      toast.success("Location updated");
    } catch {
      toast.error("Failed to update location. Only admins/corporate can do this.");
    }
  };

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl font-bold">Settings</h1>
        <p className="text-sm text-muted-foreground">Manage your team, roles, locations, and notifications</p>
      </div>

      {/* Locations */}
      <LocationsCard canManage={canManage} />

      {/* Optional sections */}
      {canManage && <FeatureSwitches isCorporate={currentUser?.role === "corporate"} />}

      {canManage && <AutoLockCard isCorporate={currentUser?.role === "corporate"} />}

      {canManage && (
        <SettingsLinkCard
          to="/settings/permissions"
          icon={KeyRound}
          title="Role Permissions"
          description="Choose what each role can view, edit or manage in every area"
        />
      )}

      {can("integrations", "view") && (
        <SettingsLinkCard
          to="/settings/integrations"
          icon={Cable}
          title="Software Connections"
          description="Billing, pharmacy, provider and vendor software for each community"
        />
      )}

      {/* Payment notification settings */}
      <EmailSettingsCard />

      {/* Team members */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Team Members</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {users === undefined && (
            Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)
          )}
          {users?.map((user) => (
            <div key={user._id} className="flex items-center justify-between gap-3 py-2 border-b last:border-0 flex-wrap">
              <div className="flex items-center gap-3 min-w-0">
                <NameAvatar name={user.name} className="size-8 text-xs" />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{user.name ?? "Unknown"}</p>
                  <p className="text-xs text-muted-foreground truncate">{user.email ?? "No email"}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="w-44">
                  {canManage ? (
                    <Select
                      value={user.role ?? "sales"}
                      onValueChange={(v) => handleRoleChange(user._id, v as NonNullable<Doc<"users">["role"]>)}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ROLE_OPTIONS.map((o) => (
                          <SelectItem key={o.value} value={o.value ?? "sales"}>{o.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <span className="text-xs text-muted-foreground capitalize">{user.role ?? "staff"}</span>
                  )}
                </div>
                {user.role !== "corporate" && (
                  <div className="w-36">
                    {canManage ? (
                      <Select
                        value={user.locationId ?? "none"}
                        onValueChange={(v) => handleLocationChange(user._id, v)}
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue placeholder="Location" />
                        </SelectTrigger>
                        <SelectContent>
                          {locations?.map((loc) => (
                            <SelectItem key={loc._id} value={loc._id}>{loc.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="text-xs text-muted-foreground truncate">
                        {locations?.find((l) => l._id === user.locationId)?.name ?? "No location"}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
          {users?.length === 0 && <p className="text-sm text-muted-foreground">No team members yet.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">About Roles</CardTitle>
        </CardHeader>
        <CardContent className="text-sm space-y-1.5 text-muted-foreground">
          <p><strong className="text-foreground">Corporate</strong> — Full access across all locations, manages locations and roles</p>
          <p><strong className="text-foreground">Admin</strong> — Full access within their assigned location, manages roles and all data there</p>
          <p><strong className="text-foreground">Sales</strong> — Leads, pipeline, prospects</p>
          <p><strong className="text-foreground">Front Desk / Receptionist</strong> — Move-in prep board, welcome basket, chalk sign</p>
          <p><strong className="text-foreground">CNA</strong> — Care needs, mobility, dietary info</p>
          <p><strong className="text-foreground">Med Tech</strong> — Medications, physician, allergies</p>
          <p><strong className="text-foreground">Nursing / Clinical</strong> — Full clinical intake view</p>
          <p><strong className="text-foreground">Dining</strong> — Dietary restrictions and allergies</p>
          <p><strong className="text-foreground">Housekeeper</strong> — Room prep reminders</p>
          <p><strong className="text-foreground">Driver</strong> — Transport needs and mobility</p>
          <p><strong className="text-foreground">Activities</strong> — Hobbies and interests</p>
          <p><strong className="text-foreground">Maintenance</strong> — Work orders and room checks</p>
          <p><strong className="text-foreground">Billing</strong> — Insurance and financial documents</p>
          <p><strong className="text-foreground">Marketing</strong> — Occupancy move-in confirmations</p>
          <p><strong className="text-foreground">Scheduling</strong> — Schedule updates for new residents</p>
        </CardContent>
      </Card>
    </div>
  );
}
