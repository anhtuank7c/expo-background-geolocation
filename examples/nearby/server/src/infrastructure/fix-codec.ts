import type { LocationFix } from '../domain/entities';

// JSON codec for location fixes crossing the Redis stream. `recordedAt` is
// mapped to/from an ISO string explicitly — a JSON.stringify replacer can't see
// the Date (Date.prototype.toJSON has already turned it into a string by then).

type WireFix = Omit<LocationFix, 'recordedAt'> & { recordedAt: string };

export function encodeFixes(fixes: readonly LocationFix[]): string {
  const wire: WireFix[] = fixes.map((fix) => ({
    ...fix,
    recordedAt: fix.recordedAt.toISOString(),
  }));
  return JSON.stringify(wire);
}

export function decodeFixes(raw: string): LocationFix[] {
  const wire = JSON.parse(raw) as WireFix[];
  return wire.map((fix) => ({ ...fix, recordedAt: new Date(fix.recordedAt) }));
}
