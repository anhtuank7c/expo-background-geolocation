import { describe, expect, it } from 'vitest';
import type { PresenceUpdate } from '../src/domain/entities';
import { toPresenceWire } from '../src/infrastructure/realtime/serialize';

const base: PresenceUpdate = {
  userId: 'alice',
  name: 'Alice',
  color: '#f00',
  coords: { latitude: 37.7749, longitude: -122.4194 },
  battery: 0.8,
  isMoving: true,
  sharing: 'live',
  lastSeenAt: new Date('2026-01-01T00:00:00.000Z'),
};

describe('toPresenceWire', () => {
  it('passes coordinates through for a live user', () => {
    const wire = toPresenceWire(base);
    expect(wire.coords).toEqual({ latitude: 37.7749, longitude: -122.4194 });
    expect(wire.lastSeenAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('nulls coordinates for a ghost user even when a position is stored', () => {
    const wire = toPresenceWire({ ...base, sharing: 'ghost' });
    expect(wire.coords).toBeNull();
    expect(wire.sharing).toBe('ghost');
    expect(wire.lastSeenAt).toBe('2026-01-01T00:00:00.000Z'); // last-seen still shown
  });
});
