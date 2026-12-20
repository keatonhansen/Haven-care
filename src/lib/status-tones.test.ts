import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { AA_NON_TEXT, AA_TEXT, contrastRatio, parseColor, type Rgb } from "./contrast.ts";
import { STATUS_TONES, STATUS_TONE_COLORS, STATUS_TONE_LIST } from "./status-tones.ts";
import { AVATAR_COLORS, avatarTone } from "./avatar-colors.ts";

// Real Tailwind palette values, read from the installed theme so the test can't drift from what ships
const themeCss = fs.readFileSync(path.resolve(__dirname, "../../node_modules/tailwindcss/theme.css"), "utf8");
function tw(key: string): Rgb {
  const m = new RegExp(`--color-${key}:\\s*([^;]+);`).exec(themeCss);
  const rgb = m && parseColor(m[1]);
  if (!rgb) throw new Error(`Unknown Tailwind colour ${key}`);
  return rgb;
}

// The app's own surfaces, read from index.css
const indexCss = fs.readFileSync(path.resolve(__dirname, "../index.css"), "utf8");
function themeVar(name: string): Rgb {
  const m = new RegExp(`--${name}:\\s*([^;]+);`).exec(indexCss);
  const rgb = m && parseColor(m[1]);
  if (!rgb) throw new Error(`Missing theme variable ${name}`);
  return rgb;
}
const WHITE: Rgb = [1, 1, 1];
const page = themeVar("background");
const card = themeVar("card");

describe("contrast math", () => {
  it("matches the WCAG reference values", () => {
    expect(contrastRatio([0, 0, 0], WHITE)).toBeCloseTo(21, 5);
    expect(contrastRatio(WHITE, WHITE)).toBeCloseTo(1, 5);
    // #767676 is the classic lightest grey that passes 4.5:1 on white
    expect(contrastRatio(parseColor("#767676")!, WHITE)).toBeGreaterThan(4.5);
    expect(contrastRatio(parseColor("#777777")!, WHITE)).toBeLessThan(4.5);
  });

  it("parses both OKLCH forms the app uses", () => {
    expect(parseColor("oklch(1 0 0)")).toEqual(parseColor("oklch(100% 0 0)"));
    expect(parseColor("not a colour")).toBeNull();
  });
});

describe("status tokens meet WCAG AA", () => {
  it("keeps the class strings and the tested palette keys in sync", () => {
    for (const tone of STATUS_TONE_LIST) {
      const c = STATUS_TONE_COLORS[tone];
      const t = STATUS_TONES[tone];
      expect(t.soft).toContain(`bg-${c.bg}`);
      expect(t.soft).toContain(`text-${c.text}`);
      expect(t.soft).toContain(`border-${c.border}`);
      expect(t.icon).toBe(`text-${c.icon}`);
      expect(t.text).toBe(`text-${c.onCard}`);
      expect(t.solid).toContain(`bg-${c.solid}`);
      expect(t.dot).toBe(`bg-${c.dot}`);
    }
  });

  it.each(STATUS_TONE_LIST)("%s: text passes 4.5:1 on its pale fill and white passes on the solid fill", (tone) => {
    const c = STATUS_TONE_COLORS[tone];
    expect(contrastRatio(tw(c.text), tw(c.bg))).toBeGreaterThanOrEqual(AA_TEXT);
    expect(contrastRatio(WHITE, tw(c.solid))).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each(STATUS_TONE_LIST)("%s: plain text passes 4.5:1 on cards and the page", (tone) => {
    const c = STATUS_TONE_COLORS[tone];
    expect(contrastRatio(tw(c.onCard), card)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(contrastRatio(tw(c.onCard), page)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each(STATUS_TONE_LIST)("%s: icon, border and dot pass 3:1", (tone) => {
    const c = STATUS_TONE_COLORS[tone];
    expect(contrastRatio(tw(c.icon), tw(c.bg))).toBeGreaterThanOrEqual(AA_NON_TEXT);
    expect(contrastRatio(tw(c.border), page)).toBeGreaterThanOrEqual(AA_NON_TEXT);
    expect(contrastRatio(tw(c.border), card)).toBeGreaterThanOrEqual(AA_NON_TEXT);
    expect(contrastRatio(tw(c.dot), card)).toBeGreaterThanOrEqual(AA_NON_TEXT);
  });
});

describe("core theme pairs meet WCAG AA", () => {
  const pairs: [string, string, number][] = [
    ["foreground", "background", AA_TEXT],
    ["card-foreground", "card", AA_TEXT],
    ["muted-foreground", "background", AA_TEXT],
    ["muted-foreground", "card", AA_TEXT],
    ["muted-foreground", "muted", AA_TEXT],
    ["primary", "background", AA_TEXT],
    ["primary", "card", AA_TEXT],
    ["primary", "muted", AA_TEXT],
    ["primary-foreground", "primary", AA_TEXT],
    ["secondary-foreground", "secondary", AA_TEXT],
    ["accent-foreground", "accent", AA_TEXT],
    ["destructive-foreground", "destructive", AA_TEXT],
    ["sidebar-foreground", "sidebar", AA_TEXT],
    ["sidebar-primary-foreground", "sidebar-primary", AA_TEXT],
    ["input", "background", AA_NON_TEXT],
    ["ring", "background", AA_NON_TEXT],
  ];
  it.each(pairs)("%s on %s", (fg, bg, min) => {
    expect(contrastRatio(themeVar(fg), themeVar(bg))).toBeGreaterThanOrEqual(min);
  });
});

describe("avatar colours", () => {
  it.each(AVATAR_COLORS.map((a) => [a.name, a] as const))("%s initials pass 4.5:1", (_, a) => {
    expect(contrastRatio(tw(a.fg), tw(a.bg))).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it("uses no red, rose, pink or orange, so avatars never look like alarms", () => {
    for (const a of AVATAR_COLORS) expect(`${a.bg} ${a.fg}`).not.toMatch(/red|rose|pink|orange/);
  });

  it("picks the same colour for the same name every time, ignoring case and spacing", () => {
    expect(avatarTone("Beverly Allred")).toBe(avatarTone("Beverly Allred"));
    expect(avatarTone("  beverly allred ")).toBe(avatarTone("Beverly Allred"));
  });

  it("spreads a list of names across several colours", () => {
    const names = ["Beverly Allred", "John Smith", "Mary Jones", "Ruth Baker", "Frank Ortiz", "Helen Park", "Carl Nguyen", "Dora West"];
    expect(new Set(names.map((n) => avatarTone(n).name)).size).toBeGreaterThanOrEqual(4);
  });

  it("falls back safely with no name", () => {
    expect(avatarTone(undefined)).toBe(AVATAR_COLORS[0]);
    expect(avatarTone("")).toBe(AVATAR_COLORS[0]);
  });
});
