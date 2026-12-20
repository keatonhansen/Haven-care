// Pure rules for the infection control log, shared by the backend and the UI.

export const INFECTION_TYPES = [
  "uti", "respiratory", "covid", "influenza", "gi", "skin", "eye", "other",
] as const;
export type InfectionType = (typeof INFECTION_TYPES)[number];

export const INFECTION_LABELS: Record<InfectionType, string> = {
  uti: "Urinary tract (UTI)",
  respiratory: "Respiratory / pneumonia",
  covid: "COVID-19",
  influenza: "Influenza",
  gi: "GI / norovirus",
  skin: "Skin / wound",
  eye: "Eye (conjunctivitis)",
  other: "Other",
};

export const ISOLATION_TYPES = ["standard", "contact", "droplet", "airborne"] as const;
export type IsolationType = (typeof ISOLATION_TYPES)[number];

export const ISOLATION_LABELS: Record<IsolationType, string> = {
  standard: "Standard precautions",
  contact: "Contact",
  droplet: "Droplet",
  airborne: "Airborne",
};

/** Days of onset (counting today) that are looked at for clusters. */
export const OUTBREAK_WINDOW_DAYS = 7;

/**
 * Cases of one type within the window that trigger a warning. Easily spread illnesses
 * warn at 2 cases, everything else at 3.
 */
export const OUTBREAK_THRESHOLD: Record<InfectionType, number> = {
  uti: 3, respiratory: 3, covid: 2, influenza: 2, gi: 2, skin: 3, eye: 3, other: 3,
};

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isDay(value: string): boolean {
  return DAY_RE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export function isMonth(value: string): boolean {
  return MONTH_RE.test(value);
}

/** Calendar-day arithmetic on YYYY-MM-DD strings. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** First day of the month and first day of the following month. */
export function monthRange(month: string): { start: string; endExclusive: string } {
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { start: `${month}-01`, endExclusive: `${next}-01` };
}

type CaseLike = { infectionType: InfectionType; onsetDate: string; personType: "resident" | "staff" };

export type OutbreakWarning = {
  infectionType: InfectionType;
  count: number;
  threshold: number;
  firstOnset: string;
  lastOnset: string;
};

/** Infection types with enough recent cases to suggest an outbreak, worst first. */
export function detectOutbreaks(cases: CaseLike[], today: string): OutbreakWarning[] {
  const from = addDays(today, -(OUTBREAK_WINDOW_DAYS - 1));
  const byType = new Map<InfectionType, string[]>();
  for (const c of cases) {
    if (c.onsetDate < from || c.onsetDate > today) continue;
    byType.set(c.infectionType, [...(byType.get(c.infectionType) ?? []), c.onsetDate]);
  }
  const warnings: OutbreakWarning[] = [];
  for (const [infectionType, onsets] of byType) {
    const threshold = OUTBREAK_THRESHOLD[infectionType];
    if (onsets.length < threshold) continue;
    const sorted = [...onsets].sort();
    warnings.push({ infectionType, count: sorted.length, threshold, firstOnset: sorted[0], lastOnset: sorted[sorted.length - 1] });
  }
  return warnings.sort((a, b) => b.count - a.count);
}

type SummaryCase = CaseLike & {
  antibiotic?: string;
  isolation: boolean;
  status: "active" | "resolved";
  hospitalized?: boolean;
};

export type MonthlySummary = {
  total: number;
  residents: number;
  staff: number;
  onAntibiotics: number;
  isolated: number;
  hospitalized: number;
  stillActive: number;
  /** Resident infections per 100 residents, or null with no census */
  ratePer100: number | null;
  byType: { infectionType: InfectionType; residents: number; staff: number }[];
};

export function monthlySummary(cases: SummaryCase[], census: number): MonthlySummary {
  const byType = new Map<InfectionType, { residents: number; staff: number }>();
  let residents = 0;
  for (const c of cases) {
    const row = byType.get(c.infectionType) ?? { residents: 0, staff: 0 };
    if (c.personType === "resident") { row.residents++; residents++; } else row.staff++;
    byType.set(c.infectionType, row);
  }
  return {
    total: cases.length,
    residents,
    staff: cases.length - residents,
    onAntibiotics: cases.filter((c) => !!c.antibiotic?.trim()).length,
    isolated: cases.filter((c) => c.isolation).length,
    hospitalized: cases.filter((c) => c.hospitalized).length,
    stillActive: cases.filter((c) => c.status === "active").length,
    ratePer100: census > 0 ? Math.round((residents / census) * 1000) / 10 : null,
    byType: INFECTION_TYPES.filter((t) => byType.has(t)).map((t) => ({ infectionType: t, ...byType.get(t)! })),
  };
}

export type CaseInput = {
  personName: string;
  onsetDate: string;
  symptoms: string;
  isolation: boolean;
  isolationType?: IsolationType;
  antibiotic?: string;
  antibioticStart?: string;
  antibioticEnd?: string;
};

/** First problem with a case entry, or null when it is valid. */
export function validateCase(input: CaseInput, today: string): string | null {
  if (!input.personName.trim()) return "Choose who is sick";
  if (!isDay(input.onsetDate)) return "Enter the date symptoms started";
  if (input.onsetDate > today) return "Onset date can't be in the future";
  if (!input.symptoms.trim()) return "Describe the symptoms";
  if (input.isolation && !input.isolationType) return "Choose the type of isolation";
  for (const d of [input.antibioticStart, input.antibioticEnd]) {
    if (d && !isDay(d)) return "Enter valid antibiotic dates";
  }
  if ((input.antibioticStart || input.antibioticEnd) && !input.antibiotic?.trim()) return "Name the antibiotic";
  if (input.antibioticStart && input.antibioticEnd && input.antibioticEnd < input.antibioticStart) {
    return "Antibiotic end date is before the start date";
  }
  return null;
}

export function validateResolve(onsetDate: string, resolvedDate: string, today: string): string | null {
  if (!isDay(resolvedDate)) return "Enter the date it resolved";
  if (resolvedDate < onsetDate) return "Resolved date is before the onset date";
  if (resolvedDate > today) return "Resolved date can't be in the future";
  return null;
}
