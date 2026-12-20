import { useMemo, useState } from "react";
import { Download, ExternalLink, FileSpreadsheet, FileText, FileType2, Printer, Search } from "lucide-react";
import { Input } from "@/components/ui/input.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { FORM_LIBRARY, type LibraryForm } from "@/lib/forms-library.ts";

function printForm(url: string) {
  // Browsers print PDFs from their own viewer, so open it in a new tab for printing
  window.open(url, "_blank", "noopener,noreferrer");
}

function FormRow({ form }: { form: LibraryForm }) {
  // Word and Excel files can't be previewed in the browser, so they download instead
  const isWord = form.format !== "pdf";
  const Icon = form.format === "excel" ? FileSpreadsheet : isWord ? FileType2 : FileText;
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card p-3 sm:p-4">
      <div className="rounded-lg bg-primary/10 p-2 shrink-0">
        <Icon className="w-5 h-5 text-primary" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="font-medium text-sm break-words">{form.title}</p>
          {form.state && <Badge className="bg-primary/10 text-primary text-[10px]">Utah DHHS</Badge>}
          {isWord && <Badge className="bg-secondary text-secondary-foreground text-[10px]">{form.format === "excel" ? "Excel" : "Word"}</Badge>}
        </div>
        <p className="text-xs text-muted-foreground break-words">{form.description}</p>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {isWord ? (
          <Button asChild variant="secondary" size="sm" className="h-10 cursor-pointer">
            <a href={form.url} target="_blank" rel="noopener noreferrer">
              <Download className="w-4 h-4 sm:mr-1.5" />
              <span className="hidden sm:inline">Download</span>
            </a>
          </Button>
        ) : (
          <>
            <Button variant="ghost" size="icon" className="h-10 w-10 cursor-pointer" onClick={() => printForm(form.url)} aria-label={`Print ${form.title}`}>
              <Printer className="w-4 h-4" />
            </Button>
            <Button asChild variant="secondary" size="sm" className="h-10 cursor-pointer">
              <a href={form.url} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="w-4 h-4 sm:mr-1.5" />
                <span className="hidden sm:inline">Open</span>
              </a>
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

export default function FormsLibrary() {
  const [search, setSearch] = useState("");

  const categories = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return FORM_LIBRARY;
    return FORM_LIBRARY.map((c) => ({
      ...c,
      forms: c.forms.filter((f) => `${f.title} ${f.description} ${c.name}`.toLowerCase().includes(q)),
    })).filter((c) => c.forms.length > 0);
  }, [search]);

  return (
    <div className="space-y-5">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input placeholder="Search forms..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 h-11" />
      </div>

      {categories.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><FileText /></EmptyMedia>
            <EmptyTitle>No forms found</EmptyTitle>
            <EmptyDescription>Try a different word, like "incident" or "training".</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        categories.map((c) => (
          <section key={c.name} className="space-y-2">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
              {c.name} <span className="font-normal">({c.forms.length})</span>
            </h2>
            <div className="grid gap-2 md:grid-cols-2">
              {c.forms.map((f) => <FormRow key={f.url} form={f} />)}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
