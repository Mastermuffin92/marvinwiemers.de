// Einfache Begrenzung von Fehlversuchen (pro Server-Prozess, reicht für einen Server).
const buckets = new Map<string, { count: number; until: number }>();

export function isLimited(key: string, max = 5, windowMs = 15 * 60_000): boolean {
  const b = buckets.get(key);
  return !!b && b.until > Date.now() && b.count >= max;
}
export function recordFailure(key: string, windowMs = 15 * 60_000) {
  const b = buckets.get(key);
  const cur = b && b.until > Date.now() ? b : { count: 0, until: Date.now() + windowMs };
  cur.count++;
  buckets.set(key, cur);
}
export const clearFailures = (key: string) => buckets.delete(key);
