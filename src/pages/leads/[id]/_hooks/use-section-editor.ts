import { useState } from "react";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { useDirtyFlag } from "../_lib/unsaved-context.ts";

type Options<T> = {
  /** Unique per section on the page, used for the unsaved-changes warning */
  key: string;
  /** Current saved values, read when Edit is pressed */
  load: () => T;
  save: (form: T) => Promise<unknown>;
  successMessage: string;
};

const errorMessage = (e: unknown, fallback: string) =>
  e instanceof ConvexError && typeof e.data?.message === "string" ? e.data.message : fallback;

/**
 * Read-only until Edit is pressed. While editing it keeps a draft, reports unsaved changes so the
 * page can warn before leaving, and closes again on Save or Cancel.
 */
export function useSectionEditor<T extends Record<string, unknown>>({ key, load, save, successMessage }: Options<T>) {
  const [draft, setDraft] = useState<{ start: T; form: T } | null>(null);
  const [saving, setSaving] = useState(false);
  const editing = draft !== null;
  const dirty = !!draft && Object.keys(draft.form).some((k) => draft.form[k] !== draft.start[k]);
  useDirtyFlag(key, dirty);

  const start = () => {
    const values = load();
    setDraft({ start: values, form: values });
  };
  const cancel = () => setDraft(null);
  const set = <K extends keyof T>(field: K, value: T[K]) =>
    setDraft((d) => (d ? { ...d, form: { ...d.form, [field]: value } } : d));

  const submit = async () => {
    if (!draft) return;
    if (!dirty) {
      setDraft(null);
      return;
    }
    setSaving(true);
    try {
      await save(draft.form);
      toast.success(successMessage);
      setDraft(null);
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't save. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  return { editing, dirty, saving, form: draft?.form ?? null, start, cancel, set, submit };
}

export type SectionEditor<T extends Record<string, unknown>> = ReturnType<typeof useSectionEditor<T>>;
