import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api.js";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";
import { CalendarCheck, MessageCircleQuestion } from "lucide-react";
import TourPicker from "./tour-picker.tsx";

const CARE_LEVELS = ["Assisted Living", "Memory Care", "Not sure yet"] as const;

const schema = z.object({
  kind: z.enum(["tour", "question"]),
  relationship: z.enum(["self", "family"]),
  name: z.string().trim().min(1, "Please enter your name").max(100),
  email: z.string().trim().email("Please enter a valid email address"),
  phone: z.string().trim().max(30).optional(),
  residentName: z.string().trim().max(100).optional(),
  careLevel: z.string().optional(),
  message: z.string().max(2000, "2,000 characters max").optional(),
  tourStart: z.string().optional(),
  website: z.string().optional(),
}).superRefine((v, ctx) => {
  if (v.relationship === "family" && !v.residentName?.trim()) ctx.addIssue({ code: "custom", path: ["residentName"], message: "Who would be moving in?" });
  if (v.kind === "question" && !v.message?.trim()) ctx.addIssue({ code: "custom", path: ["message"], message: "Please type your question" });
  if (v.kind === "tour" && !v.tourStart) ctx.addIssue({ code: "custom", path: ["tourStart"], message: "Please pick a tour time" });
});

type Values = z.infer<typeof schema>;
export type Submitted = { kind: "tour" | "question"; tourLabel: string | null; email: string };

function Choice({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex-1 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer flex items-center justify-center gap-2",
        active ? "border-primary bg-primary/10 text-primary ring-1 ring-primary" : "bg-card hover:border-primary/50",
      )}
    >
      {children}
    </button>
  );
}

export default function InquiryForm({ slug, onDone }: { slug: string; onDone: (s: Submitted) => void }) {
  const submit = useMutation(api.webInquiry.submit);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { kind: "tour", relationship: "family", name: "", email: "", phone: "", residentName: "", careLevel: "", message: "", website: "" },
  });
  const kind = form.watch("kind");
  const relationship = form.watch("relationship");
  const careLevel = form.watch("careLevel");

  const onSubmit = async (v: Values) => {
    setError(null);
    try {
      const res = await submit({
        slug, kind: v.kind, relationship: v.relationship, name: v.name, email: v.email,
        phone: v.phone || undefined, residentName: v.relationship === "family" ? v.residentName : undefined,
        careLevel: v.careLevel || undefined, message: v.message || undefined,
        tourStart: v.kind === "tour" ? v.tourStart : undefined, website: v.website || undefined,
      });
      onDone({ ...res, email: v.email.trim() });
    } catch (e) {
      setError(e instanceof ConvexError && typeof e.data?.message === "string" ? e.data.message : "Something went wrong. Please try again or give us a call.");
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 min-w-0">
        <div className="flex gap-2">
          <Choice active={kind === "tour"} onClick={() => form.setValue("kind", "tour")}>
            <CalendarCheck className="h-4 w-4" /> Book a tour
          </Choice>
          <Choice active={kind === "question"} onClick={() => form.setValue("kind", "question")}>
            <MessageCircleQuestion className="h-4 w-4" /> Ask a question
          </Choice>
        </div>

        {kind === "tour" && (
          <FormField control={form.control} name="tourStart" render={({ field }) => (
            <FormItem className="min-w-0">
              <FormLabel>Pick a time</FormLabel>
              <TourPicker slug={slug} value={field.value} onChange={(s) => form.setValue("tourStart", s, { shouldValidate: true })} />
              <FormMessage />
            </FormItem>
          )} />
        )}

        <div className="space-y-2">
          <p className="text-sm font-medium">Who are you looking for?</p>
          <div className="flex gap-2">
            <Choice active={relationship === "family"} onClick={() => form.setValue("relationship", "family")}>A loved one</Choice>
            <Choice active={relationship === "self"} onClick={() => form.setValue("relationship", "self")}>Myself</Choice>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField control={form.control} name="name" render={({ field }) => (
            <FormItem className="sm:col-span-2">
              <FormLabel>Your name</FormLabel>
              <FormControl><Input placeholder="Jane Smith" autoComplete="name" {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="email" render={({ field }) => (
            <FormItem>
              <FormLabel>Email</FormLabel>
              <FormControl><Input type="email" placeholder="jane@example.com" autoComplete="email" {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="phone" render={({ field }) => (
            <FormItem>
              <FormLabel>Phone <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
              <FormControl><Input type="tel" placeholder="(435) 555-0123" autoComplete="tel" {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          {relationship === "family" && (
            <FormField control={form.control} name="residentName" render={({ field }) => (
              <FormItem className="sm:col-span-2">
                <FormLabel>Their name</FormLabel>
                <FormControl><Input placeholder="Robert Smith" {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
          )}
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">Type of care <span className="text-muted-foreground font-normal">(optional)</span></p>
          <div className="flex flex-wrap gap-2">
            {CARE_LEVELS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => form.setValue("careLevel", careLevel === c ? "" : c)}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-sm transition-colors cursor-pointer",
                  careLevel === c ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/50",
                )}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <FormField control={form.control} name="message" render={({ field }) => (
          <FormItem>
            <FormLabel>{kind === "question" ? "Your question" : <>Anything we should know? <span className="text-muted-foreground font-normal">(optional)</span></>}</FormLabel>
            <FormControl>
              <Textarea rows={4} placeholder={kind === "question" ? "What does a typical day look like for residents?" : "Mom uses a walker, so a ground floor apartment would help."} {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )} />

        {/* Hidden from people; bots that fill it in are quietly ignored */}
        <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" {...form.register("website")} />

        {error && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

        <Button type="submit" size="lg" className="w-full cursor-pointer" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting && <Spinner />}
          {kind === "tour" ? "Book my tour" : "Send my question"}
        </Button>
        <p className="text-center text-xs text-muted-foreground">We'll only use your details to reply to you about your visit.</p>
      </form>
    </Form>
  );
}
