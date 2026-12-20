import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, CheckCircle2, LogIn, LogOut, X } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { LIMITS, REASON_LABELS, VISIT_REASONS, validateSignIn, type VisitReason } from "@/convex/visitorLogLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { useFeatures } from "@/hooks/use-features.ts";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

type Screen = "home" | "in" | "out" | { done: string };
const BLANK = { visitorName: "", phone: "", visitingName: "", reason: "family" as VisitReason };
/** The thank-you screen returns to the start on its own, ready for the next visitor. */
const DONE_MS = 4000;

const fade = { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -12 }, transition: { duration: 0.25, ease: "easeOut" as const } };

function SignInForm({ locationId, onDone, onBack }: { locationId: Id<"locations">; onDone: (msg: string) => void; onBack: () => void }) {
  const signIn = useMutation(api.visitorLog.signIn);
  const [form, setForm] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof BLANK>(k: K, v: (typeof BLANK)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validateSignIn(form);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      await signIn({ locationId, selfService: true, visitorName: form.visitorName, phone: form.phone || undefined, reason: form.reason, visitingName: form.visitingName });
      onDone(`Welcome, ${form.visitorName.trim().split(/\s+/)[0]}!`);
    } catch (err) {
      setError(errorText(err, "Something went wrong. Please ask the front desk."));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="k-name" className="text-base">Your full name</Label>
        <Input id="k-name" autoFocus autoComplete="off" maxLength={LIMITS.name} value={form.visitorName} onChange={(e) => set("visitorName", e.target.value)} placeholder="Susan Miller" className="h-14 text-lg" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="k-visit" className="text-base">Who are you visiting?</Label>
        <Input id="k-visit" autoComplete="off" maxLength={LIMITS.visiting} value={form.visitingName} onChange={(e) => set("visitingName", e.target.value)} placeholder="Resident's name, or a staff member" className="h-14 text-lg" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="k-phone" className="text-base">Phone <span className="text-muted-foreground font-normal">(optional)</span></Label>
        <Input id="k-phone" type="tel" autoComplete="off" maxLength={LIMITS.phone} value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="(801) 555-0142" className="h-14 text-lg" />
      </div>
      <div className="space-y-2">
        <p className="text-base font-medium">Reason for your visit</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {VISIT_REASONS.map((r) => (
            <button
              key={r} type="button" onClick={() => set("reason", r)}
              className={cn("rounded-xl border-2 px-3 py-3 text-base cursor-pointer transition-colors", form.reason === r ? "border-primary bg-primary/10 text-primary font-semibold" : "hover:bg-accent/50")}
            >
              {REASON_LABELS[r]}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="text-base text-destructive">{error}</p>}
      <div className="flex gap-3 pt-2">
        <Button type="button" variant="ghost" size="lg" onClick={onBack} className="h-14 cursor-pointer"><ArrowLeft className="w-5 h-5" />Back</Button>
        <Button type="submit" size="lg" disabled={busy} className="h-14 flex-1 text-lg cursor-pointer">{busy && <Spinner />}Sign in</Button>
      </div>
    </form>
  );
}

function SignOutList({ locationId, onDone, onBack }: { locationId: Id<"locations">; onDone: (msg: string) => void; onBack: () => void }) {
  const board = useQuery(api.visitorLog.kioskBoard, { locationId });
  const signOut = useMutation(api.visitorLog.signOut);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = async (id: Id<"visitor_logs">, name: string) => {
    setBusyId(id);
    try {
      await signOut({ id, selfService: true });
      onDone(`Thanks for visiting, ${name.split(" ")[0]}!`);
    } catch (err) {
      setError(errorText(err, "Something went wrong. Please ask the front desk."));
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-lg">Tap your name to sign out.</p>
      {board === undefined ? (
        <div className="grid gap-2 sm:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
      ) : !board || board.visitors.length === 0 ? (
        <p className="text-base text-muted-foreground">Nobody is signed in right now.</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 max-h-[50vh] overflow-y-auto">
          {board.visitors.map((v) => (
            <button
              key={v._id} type="button" disabled={!!busyId} onClick={() => pick(v._id, v.name)}
              className="flex items-center justify-between rounded-xl border-2 px-4 py-4 text-lg font-medium cursor-pointer hover:bg-accent/50 disabled:opacity-60"
            >
              {v.name}
              {busyId === v._id ? <Spinner /> : <LogOut className="w-5 h-5 text-muted-foreground" />}
            </button>
          ))}
        </div>
      )}
      {error && <p className="text-base text-destructive">{error}</p>}
      <Button variant="ghost" size="lg" onClick={onBack} className="h-14 cursor-pointer"><ArrowLeft className="w-5 h-5" />Back</Button>
    </div>
  );
}

function Kiosk() {
  const { homeId } = useHomeCommunity();
  const visitorsOn = useFeatures().isOn("visitors");
  const board = useQuery(api.visitorLog.kioskBoard, { locationId: homeId });
  const [screen, setScreen] = useState<Screen>("home");

  const done = (msg: string) => {
    setScreen({ done: msg });
    window.setTimeout(() => setScreen("home"), DONE_MS);
  };

  if (!visitorsOn) return <p className="text-center text-muted-foreground">The visitor log is turned off for this community.</p>;
  if (board === undefined) return <Skeleton className="h-96 w-full max-w-2xl mx-auto" />;
  if (!board) return <p className="text-center text-muted-foreground">Pick a community on the Visitor Log page first.</p>;

  return (
    <div className="w-full max-w-2xl mx-auto">
      <AnimatePresence mode="wait">
        {screen === "home" && (
          <motion.div key="home" {...fade} className="text-center space-y-10">
            <div className="space-y-3">
              <p className="text-sm uppercase tracking-[0.25em] text-muted-foreground">{board.locationName}</p>
              <h1 className="text-4xl sm:text-5xl font-bold text-balance">Welcome! Please sign in.</h1>
              <p className="text-lg text-muted-foreground text-balance">It helps us keep everyone safe and know who's in the building.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <button type="button" onClick={() => setScreen("in")} className="rounded-2xl bg-primary text-primary-foreground p-8 space-y-3 cursor-pointer shadow-sm hover:opacity-95 transition-opacity">
                <LogIn className="w-10 h-10 mx-auto" />
                <p className="text-2xl font-semibold">I'm arriving</p>
              </button>
              <button type="button" onClick={() => setScreen("out")} className="rounded-2xl border-2 bg-card p-8 space-y-3 cursor-pointer hover:bg-accent/50 transition-colors">
                <LogOut className="w-10 h-10 mx-auto text-primary" />
                <p className="text-2xl font-semibold">I'm leaving</p>
              </button>
            </div>
          </motion.div>
        )}
        {screen === "in" && (
          <motion.div key="in" {...fade} className="space-y-6">
            <h1 className="text-3xl font-bold">Sign in</h1>
            <SignInForm locationId={board.locationId} onDone={done} onBack={() => setScreen("home")} />
          </motion.div>
        )}
        {screen === "out" && (
          <motion.div key="out" {...fade} className="space-y-6">
            <h1 className="text-3xl font-bold">Sign out</h1>
            <SignOutList locationId={board.locationId} onDone={done} onBack={() => setScreen("home")} />
          </motion.div>
        )}
        {typeof screen === "object" && (
          <motion.div key="done" {...fade} className="text-center space-y-4 py-10">
            <CheckCircle2 className="w-20 h-20 mx-auto text-primary" />
            <h1 className="text-4xl font-bold">{screen.done}</h1>
            <p className="text-lg text-muted-foreground">You're all set.</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Full-screen self sign-in for a lobby tablet, opened by staff from the Visitor Log page. */
export default function VisitorKioskPage() {
  return (
    <div className="min-h-dvh bg-gradient-to-b from-primary/10 via-background to-background flex flex-col">
      <div className="flex justify-end p-3">
        <Button asChild size="sm" variant="ghost" className="text-muted-foreground cursor-pointer">
          <Link to="/visitors"><X className="w-4 h-4" />Exit tablet mode</Link>
        </Button>
      </div>
      <div className="flex-1 flex items-center px-4 pb-12">
        <AuthLoading><Skeleton className="h-96 w-full max-w-2xl mx-auto" /></AuthLoading>
        <Unauthenticated>
          <div className="mx-auto text-center space-y-4">
            <p className="text-muted-foreground">A staff member needs to sign in on this tablet first.</p>
            <SignInButton />
          </div>
        </Unauthenticated>
        <Authenticated><Kiosk /></Authenticated>
      </div>
    </div>
  );
}
