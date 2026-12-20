import { useCallback, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { PlannerData } from "@/convex/housekeepingSections.ts";
import { useDebouncedCallback } from "@/hooks/use-debounce.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { draftFromPlan, suggestedDraft, toPlanArgs, type Draft } from "../_lib/sections.ts";

const DEFAULT_SECTIONS = 3;
const UNDO_LIMIT = 30;

/**
 * Local copy of the section plan. Every change shows instantly and is saved shortly after,
 * so dragging many apartments doesn't send a save per click.
 */
export function useSectionDraft(data: PlannerData) {
  const savePlan = useMutation(api.housekeepingSections.savePlan);
  const [draft, setDraft] = useState<Draft>(() =>
    data.plan ? draftFromPlan(data.plan) : suggestedDraft(data.apartments, DEFAULT_SECTIONS),
  );
  const [history, setHistory] = useState<Draft[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(!!data.plan);

  const persist = useDebouncedCallback(async (next: Draft) => {
    setSaving(true);
    try {
      await savePlan({ locationId: data.locationId, ...toPlanArgs(next, data.apartments) });
      setSaved(true);
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the sections"));
    } finally {
      setSaving(false);
    }
  }, 700);

  const update = useCallback(
    (fn: (d: Draft) => Draft) => {
      if (!data.canEdit) return;
      const next = fn(draft);
      setHistory((h) => [...h.slice(-(UNDO_LIMIT - 1)), draft]);
      setDraft(next);
      void persist(next);
    },
    [data.canEdit, draft, persist],
  );

  const undo = () => {
    const prev = history.at(-1);
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setDraft(prev);
    void persist(prev);
  };

  return {
    draft,
    update,
    undo,
    canUndo: history.length > 0,
    saving: saving || persist.isPending(),
    saved,
    /** Save the current (suggested) split as-is */
    saveNow: () => update((d) => d),
  };
}
