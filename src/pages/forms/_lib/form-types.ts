// Shared FormField type used across the Custom Forms feature

export type FieldType = "text" | "textarea" | "number" | "select" | "multiselect" | "checkbox" | "date";

export type FormField = {
  id: string;
  type: FieldType;
  label: string;
  required: boolean;
  placeholder?: string;
  options?: string[]; // for select / multiselect
};

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Short Text",
  textarea: "Long Text",
  number: "Number",
  select: "Dropdown",
  multiselect: "Multi-Select",
  checkbox: "Checkbox",
  date: "Date",
};

export const CATEGORY_LABELS: Record<string, string> = {
  intake: "Intake",
  assessment: "Assessment",
  satisfaction: "Satisfaction Survey",
  incident: "Incident",
  other: "Other",
};

export const CATEGORY_COLORS: Record<string, string> = {
  intake: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  assessment: "bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300",
  satisfaction: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300",
  incident: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",
  other: "bg-gray-100 text-gray-700 dark:bg-gray-900/40 dark:text-gray-300",
};

export function parseFields(raw: string): FormField[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FormField[]) : [];
  } catch {
    return [];
  }
}

export function parseAnswers(raw: string): Record<string, string | string[] | boolean> {
  try {
    return JSON.parse(raw) as Record<string, string | string[] | boolean>;
  } catch {
    return {};
  }
}

export function generateFieldId(): string {
  return Math.random().toString(36).slice(2, 10);
}
