export const MAX_FAVORITES = 12;
const PATH_MAX = 80;

/** A menu path like "/care-charting": starts with a slash, no query string or outside links. */
export const isValidPath = (path: string) =>
  path.length <= PATH_MAX && /^\/[a-z0-9\-/]*$/.test(path) && !path.includes("//");

/** Adds the path at the end, or removes it if it is already starred. */
export function toggled(paths: readonly string[], path: string): string[] {
  return paths.includes(path) ? paths.filter((p) => p !== path) : [...paths, path];
}

/** Moves a starred path one place up (-1) or down (1); unchanged at the ends. */
export function moved(paths: readonly string[], path: string, direction: -1 | 1): string[] {
  const i = paths.indexOf(path);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= paths.length) return [...paths];
  const next = [...paths];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
