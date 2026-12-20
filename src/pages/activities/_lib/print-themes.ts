import { Flower2, Heart, Leaf, Snowflake, Sparkles, Star, Sun } from "lucide-react";
import type { LucideIcon } from "lucide-react";

// Printed pieces use fixed hex colours (paper is always white), not app theme variables.
export type PrintTheme = {
  id: string;
  name: string;
  paper: string;
  band: string;
  bandText: string;
  accent: string;
  cell: string;
  weekday: string;
  border: string;
  text: string;
  muted: string;
  headingFont: string;
  ornament: LucideIcon;
};

export const PRINT_THEMES: PrintTheme[] = [
  { id: "classic", name: "Abbington Classic", paper: "#fbf8f1", band: "#1f3a5f", bandText: "#fbf8f1", accent: "#b8893b", cell: "#ffffff", weekday: "#e9e1cf", border: "#d9cfb8", text: "#1f2937", muted: "#5b6270", headingFont: "Playfair Display", ornament: Star },
  { id: "garden", name: "Spring Garden", paper: "#f4f9f1", band: "#3f7d4e", bandText: "#ffffff", accent: "#c2577a", cell: "#ffffff", weekday: "#dcefd8", border: "#c7e0c2", text: "#1f2f22", muted: "#53635a", headingFont: "Fraunces", ornament: Flower2 },
  { id: "summer", name: "Summer Sunshine", paper: "#fffaf0", band: "#c8611c", bandText: "#ffffff", accent: "#1f7f74", cell: "#ffffff", weekday: "#fde7c8", border: "#f2cf9c", text: "#3a2614", muted: "#6e5843", headingFont: "Fraunces", ornament: Sun },
  { id: "autumn", name: "Autumn Harvest", paper: "#fbf5ee", band: "#8a3b1f", bandText: "#fff7ee", accent: "#a8661a", cell: "#ffffff", weekday: "#f1dcc6", border: "#e3c4a2", text: "#3b2218", muted: "#6c5245", headingFont: "Playfair Display", ornament: Leaf },
  { id: "winter", name: "Winter Frost", paper: "#f3f7fb", band: "#2c4a6e", bandText: "#ffffff", accent: "#3f7fae", cell: "#ffffff", weekday: "#dbe7f3", border: "#c3d6e8", text: "#1c2a3a", muted: "#506275", headingFont: "Playfair Display", ornament: Snowflake },
  { id: "sweetheart", name: "Sweetheart", paper: "#fdf5f7", band: "#a3324f", bandText: "#ffffff", accent: "#c2577a", cell: "#ffffff", weekday: "#f6dbe3", border: "#ecc4d0", text: "#3a1d26", muted: "#6c4f58", headingFont: "Fraunces", ornament: Heart },
  { id: "holiday", name: "Holiday Cheer", paper: "#fdf7f2", band: "#8f1c2a", bandText: "#fff7ee", accent: "#2f6b3a", cell: "#ffffff", weekday: "#f3dcd4", border: "#e6c3b8", text: "#2f1a17", muted: "#64504b", headingFont: "Playfair Display", ornament: Sparkles },
];

// Seasonal default for each month (index 0 = January).
const MONTH_THEME = ["winter", "sweetheart", "garden", "garden", "garden", "summer", "summer", "summer", "autumn", "autumn", "autumn", "holiday"];

export function themeById(id: string): PrintTheme {
  return PRINT_THEMES.find((t) => t.id === id) ?? PRINT_THEMES[0];
}

export function defaultThemeId(month: Date): string {
  return MONTH_THEME[month.getMonth()];
}

// Letter paper at 96 px per inch.
export const POSTER_SIZE = { width: 1056, height: 816 } as const;
export const FLYER_SIZE = { width: 816, height: 1056 } as const;

export function fontStack(name: string) {
  return `"${name}", Georgia, serif`;
}
