import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion } from "motion/react";
import { ArrowLeft, Building2, HeartHandshake } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { INTERESTS, INTEREST_LABELS } from "@/convex/volunteersLogic.ts";
import PublicShell from "@/components/public-shell.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

const HERO = "https://images.unsplash.com/photo-1762955911431-4c44c7c3f408?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1600";
const TITLE = "Share your time with our residents";

const schema = z.object({
  name: z.string().trim().min(1, "Please enter your name").max(100),
  email: z.string().trim().email("Please enter a valid email address").max(120),
  phone: z.string().trim().max(30).optional(),
  interests: z.array(z.string()),
  availability: z.string().max(500, "500 characters max").optional(),
  notes: z.string().max(500, "500 characters max").optional(),
  website: z.string().optional(),
});
type Values = z.infer<typeof schema>;

function SignupForm({ slug, onDone }: { slug: string; onDone: () => void }) {
  const signup = useMutation(api.volunteers.signup);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { name: "", email: "", phone: "", interests: [], availability: "", notes: "", website: "" } });

  const onSubmit = async (v: Values) => {
    setError(null);
    try {
      await signup({ slug, ...v });
      onDone();
    } catch (e) {
      setError(errorText(e, "Something went wrong. Please try again or give us a call."));
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField control={form.control} name="name" render={({ field }) => (
            <FormItem className="sm:col-span-2"><FormLabel>Your name</FormLabel><FormControl><Input placeholder="Jane Smith" autoComplete="name" {...field} /></FormControl><FormMessage /></FormItem>
          )} />
          <FormField control={form.control} name="email" render={({ field }) => (
            <FormItem><FormLabel>Email</FormLabel><FormControl><Input type="email" placeholder="jane@gmail.com" autoComplete="email" {...field} /></FormControl><FormMessage /></FormItem>
          )} />
          <FormField control={form.control} name="phone" render={({ field }) => (
            <FormItem><FormLabel>Phone (optional)</FormLabel><FormControl><Input type="tel" placeholder="(435) 555-0123" autoComplete="tel" {...field} /></FormControl><FormMessage /></FormItem>
          )} />
        </div>

        <FormField control={form.control} name="interests" render={({ field }) => (
          <FormItem>
            <FormLabel>What would you enjoy helping with?</FormLabel>
            <div className="flex flex-wrap gap-2">
              {INTERESTS.map((i) => {
                const on = field.value.includes(i);
                return (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={on}
                    onClick={() => field.onChange(on ? field.value.filter((x) => x !== i) : [...field.value, i])}
                    className={cn("rounded-full border px-3 py-1.5 text-sm transition-colors cursor-pointer",
                      on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/60")}
                  >
                    {INTEREST_LABELS[i]}
                  </button>
                );
              })}
            </div>
          </FormItem>
        )} />

        <FormField control={form.control} name="availability" render={({ field }) => (
          <FormItem><FormLabel>When are you usually free?</FormLabel><FormControl><Input placeholder="Tuesday and Thursday afternoons" {...field} /></FormControl><FormMessage /></FormItem>
        )} />
        <FormField control={form.control} name="notes" render={({ field }) => (
          <FormItem><FormLabel>Anything else we should know?</FormLabel><FormControl><Textarea rows={3} placeholder="I play piano and my dog is a certified therapy dog." {...field} /></FormControl><FormMessage /></FormItem>
        )} />
        {/* Hidden from people; bots fill it in */}
        <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" {...form.register("website")} />

        {error && <p className="text-sm text-destructive">{error}</p>}
        <p className="text-xs text-muted-foreground">Every volunteer completes a background check before working with residents. We'll explain the next steps when we get in touch.</p>
        <Button type="submit" size="lg" className="w-full cursor-pointer" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting && <Spinner />}Sign up to volunteer
        </Button>
      </form>
    </Form>
  );
}

export default function VolunteerSignupPage() {
  const { slug } = useParams();
  const list = useQuery(api.webInquiry.communities, {});
  const [done, setDone] = useState(false);

  if (list === undefined) {
    return <PublicShell title={TITLE} image={HERO}><Card><CardContent className="space-y-3"><Skeleton className="h-7 w-2/3" />{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</CardContent></Card></PublicShell>;
  }
  const community = list.find((c) => c.slug === slug) ?? (!slug && list.length === 1 ? list[0] : undefined);

  if (!community) {
    return (
      <PublicShell title={TITLE} image={HERO}>
        <Card><CardContent>
          {slug || list.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><Building2 /></EmptyMedia>
                <EmptyTitle>Community not found</EmptyTitle>
                <EmptyDescription>This link may be out of date.</EmptyDescription>
              </EmptyHeader>
              {list.length > 0 && <EmptyContent><Button asChild size="sm"><Link to="/volunteer">See all communities</Link></Button></EmptyContent>}
            </Empty>
          ) : (
            <div className="space-y-4">
              <h2 className="font-serif text-xl font-semibold">Where would you like to volunteer?</h2>
              <div className="grid gap-2 sm:grid-cols-2">
                {list.map((c) => (
                  <Link key={c.slug} to={`/volunteer/${c.slug}`} className="group rounded-lg border bg-card p-4 transition-colors hover:border-primary/60 hover:bg-primary/5 cursor-pointer">
                    <p className="font-semibold group-hover:text-primary">{c.name}</p>
                    {c.address && <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{c.address}</p>}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </CardContent></Card>
      </PublicShell>
    );
  }

  return (
    <PublicShell title={TITLE} image={HERO}>
      <Card>
        <CardContent className="space-y-6 min-w-0">
          {done ? (
            <div className="space-y-4 text-center py-6">
              <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 18 }}>
                <HeartHandshake className="mx-auto h-14 w-14 text-primary" />
              </motion.div>
              <h2 className="font-serif text-2xl font-semibold">Thank you for signing up</h2>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">Our activities team at {community.name} will reach out soon to talk about a good fit and the next steps.</p>
              <Button variant="secondary" onClick={() => setDone(false)} className="cursor-pointer">Sign up someone else</Button>
            </div>
          ) : (
            <>
              <div className="space-y-1">
                {list.length > 1 && (
                  <Link to="/volunteer" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"><ArrowLeft className="h-3 w-3" /> All communities</Link>
                )}
                <h2 className="font-serif text-2xl font-semibold">Volunteer at {community.name}</h2>
                <p className="text-sm text-muted-foreground">A friendly visit, a game of cards or a song can brighten a resident's whole week.</p>
              </div>
              <SignupForm key={community.slug} slug={community.slug} onDone={() => setDone(true)} />
            </>
          )}
        </CardContent>
      </Card>
    </PublicShell>
  );
}
