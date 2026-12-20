// WCAG 2.x contrast math for the colour formats this app uses (OKLCH theme values and hex).

export type Rgb = [number, number, number];

/** WCAG AA minimums: body text, and non-text UI like icons and borders. */
export const AA_TEXT = 4.5;
export const AA_NON_TEXT = 3;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const encodeSrgb = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const decodeSrgb = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** OKLCH (L 0-1, C, H degrees) to gamma-encoded sRGB 0-1. */
export function oklchToRgb(l: number, c: number, h: number): Rgb {
  const rad = (h * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const b = c * Math.sin(rad);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ].map((v) => encodeSrgb(clamp(v))) as Rgb;
}

/** Parses "oklch(0.52 0.15 49)", "oklch(52% 0.15 49)", "#3b5135" or "#fff". Returns null if unknown. */
export function parseColor(value: string): Rgb | null {
  const v = value.trim();
  const ok = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(v);
  if (ok) {
    const l = Number(ok[1]) / (ok[2] ? 100 : 1);
    return oklchToRgb(l, Number(ok[3]), Number(ok[4]));
  }
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((ch) => ch + ch).join("") : hex[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
  }
  return null;
}

export function relativeLuminance([r, g, b]: Rgb): number {
  return 0.2126 * decodeSrgb(r) + 0.7152 * decodeSrgb(g) + 0.0722 * decodeSrgb(b);
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const x = relativeLuminance(a);
  const y = relativeLuminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** A colour drawn at `alpha` opacity over `under`, e.g. Tailwind's bg-red-500/15. */
export function blend(over: Rgb, under: Rgb, alpha: number): Rgb {
  return over.map((v, i) => v * alpha + under[i] * (1 - alpha)) as Rgb;
}
