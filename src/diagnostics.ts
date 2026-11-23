// Aggregate diagnostic counters shared by the decoders.

/** Budget for one `vendor.tch.<bucket>: key=n` coverage line. */
export const MAX_COUNT_LENGTH = 400;

export function bump(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

export function add(counts: Map<string, number>, key: string, value: number): void {
  counts.set(key, (counts.get(key) ?? 0) + value);
}

/** Deterministic `key=count,key=count` text, truncated inside the budget. */
export function formatCounts(counts: Map<string, number>): string {
  const keys = [...counts.keys()].sort();
  let text = '';
  for (const key of keys) {
    const piece = `${text.length > 0 ? ',' : ''}${key}=${counts.get(key) ?? 0}`;
    if (text.length + piece.length > MAX_COUNT_LENGTH) {
      return `${text},...`;
    }
    text += piece;
  }
  return text;
}
