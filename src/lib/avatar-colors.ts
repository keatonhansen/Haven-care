// Calm avatar colours: initials on a soft fill, picked from the name so a person keeps their colour.
// No reds, pinks or oranges here, because red is reserved for real alarms (allergy ring, overdue meds).

export type AvatarColor = { name: string; bg: string; fg: string; className: string };

// Literal class strings so Tailwind can see them; bg/fg are the palette keys the contrast tests check.
export const AVATAR_COLORS: AvatarColor[] = [
  { name: "teal", bg: "teal-100", fg: "teal-900", className: "bg-teal-100 text-teal-900" },
  { name: "slate", bg: "slate-200", fg: "slate-800", className: "bg-slate-200 text-slate-800" },
  { name: "sage", bg: "green-100", fg: "green-900", className: "bg-green-100 text-green-900" },
  { name: "sand", bg: "stone-200", fg: "stone-800", className: "bg-stone-200 text-stone-800" },
  { name: "lavender", bg: "violet-100", fg: "violet-900", className: "bg-violet-100 text-violet-900" },
  { name: "sky", bg: "sky-100", fg: "sky-900", className: "bg-sky-100 text-sky-900" },
];

/** Stable colour for a name: same person, same colour, on every page. */
export function avatarTone(name: string | null | undefined): AvatarColor {
  const key = (name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!key) return AVATAR_COLORS[0];
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

/** Up to two initials, e.g. "Beverly Allred" -> "BA". */
export function initialsOf(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0];
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (first + last).toUpperCase();
}
