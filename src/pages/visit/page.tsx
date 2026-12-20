import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "convex/react";
import { motion } from "motion/react";
import { api } from "@/convex/_generated/api.js";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, EmptyContent } from "@/components/ui/empty.tsx";
import { ArrowLeft, CheckCircle2, MapPin, Phone, Building2 } from "lucide-react";
import PublicShell from "@/components/public-shell.tsx";
import InquiryForm, { type Submitted } from "./_components/inquiry-form.tsx";

type Community = { slug: string; name: string; address: string | null; phone: string | null };

function Shell({ children }: { children: React.ReactNode }) {
  return <PublicShell title="Come see what home can feel like">{children}</PublicShell>;
}

function CommunityList({ list }: { list: Community[] }) {
  return (
    <Card>
      <CardContent className="space-y-4">
        <div>
          <h2 className="font-serif text-xl font-semibold">Which community would you like to visit?</h2>
          <p className="text-sm text-muted-foreground mt-1">Book a tour or ask us anything. We usually reply within one business day.</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {list.map((c) => (
            <Link
              key={c.slug}
              to={`/visit/${c.slug}`}
              className="group rounded-lg border bg-card p-4 transition-colors hover:border-primary/60 hover:bg-primary/5 cursor-pointer"
            >
              <p className="font-semibold group-hover:text-primary">{c.name}</p>
              {c.address && <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{c.address}</p>}
            </Link>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function Confirmation({ done, community, onAgain }: { done: Submitted; community: Community; onAgain: () => void }) {
  return (
    <Card>
      <CardContent className="space-y-4 text-center py-6">
        <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 18 }}>
          <CheckCircle2 className="mx-auto h-14 w-14 text-primary" />
        </motion.div>
        <h2 className="font-serif text-2xl font-semibold">{done.kind === "tour" ? "Your tour is booked" : "Thanks for reaching out"}</h2>
        {done.kind === "tour" && done.tourLabel && (
          <p className="text-lg font-medium">{done.tourLabel}</p>
        )}
        <p className="text-sm text-muted-foreground max-w-md mx-auto">
          {done.kind === "tour"
            ? `We've saved your spot at ${community.name} and sent a confirmation to ${done.email}.`
            : `Someone from ${community.name} will get back to you within one business day. We've sent a copy to ${done.email}.`}
        </p>
        {community.address && (
          <p className="flex items-center justify-center gap-1.5 text-sm"><MapPin className="h-4 w-4 text-muted-foreground" /> {community.address}</p>
        )}
        {community.phone && (
          <p className="flex items-center justify-center gap-1.5 text-sm"><Phone className="h-4 w-4 text-muted-foreground" /> {community.phone}</p>
        )}
        <Button variant="secondary" onClick={onAgain} className="cursor-pointer">Send another request</Button>
      </CardContent>
    </Card>
  );
}

export default function VisitPage() {
  const { slug } = useParams();
  const list = useQuery(api.webInquiry.communities, {});
  const [done, setDone] = useState<Submitted | null>(null);

  if (list === undefined) {
    return <Shell><Card><CardContent className="space-y-3"><Skeleton className="h-7 w-2/3" /><Skeleton className="h-4 w-full" />{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</CardContent></Card></Shell>;
  }

  // One community: skip the picker
  const community = list.find((c) => c.slug === slug) ?? (!slug && list.length === 1 ? list[0] : undefined);

  if (!community) {
    if (slug || list.length === 0) {
      return (
        <Shell>
          <Card><CardContent>
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><Building2 /></EmptyMedia>
                <EmptyTitle>Community not found</EmptyTitle>
                <EmptyDescription>This link may be out of date.</EmptyDescription>
              </EmptyHeader>
              {list.length > 0 && <EmptyContent><Button asChild size="sm"><Link to="/visit">See all communities</Link></Button></EmptyContent>}
            </Empty>
          </CardContent></Card>
        </Shell>
      );
    }
    return <Shell><CommunityList list={list} /></Shell>;
  }

  return (
    <Shell>
      {done ? (
        <Confirmation done={done} community={community} onAgain={() => setDone(null)} />
      ) : (
        <Card>
          <CardContent className="space-y-6 min-w-0">
            <div className="space-y-1">
              {list.length > 1 && (
                <Link to="/visit" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer">
                  <ArrowLeft className="h-3 w-3" /> All communities
                </Link>
              )}
              <h2 className="font-serif text-2xl font-semibold">The Abbington at {community.name}</h2>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                {community.address && <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" /> {community.address}</span>}
                {community.phone && <a href={`tel:${community.phone}`} className="flex items-center gap-1.5 hover:text-foreground"><Phone className="h-3.5 w-3.5" /> {community.phone}</a>}
              </div>
            </div>
            <InquiryForm key={community.slug} slug={community.slug} onDone={setDone} />
          </CardContent>
        </Card>
      )}
    </Shell>
  );
}
