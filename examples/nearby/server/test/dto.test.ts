import { describe, expect, it } from 'vitest';
import { toLocationFix, trackingBatchSchema } from '../src/interfaces/http/dto';

describe('trackingBatchSchema', () => {
  const sample = {
    uuid: 'a1',
    timestamp: '2026-01-01T00:00:00.000Z',
    coords: { latitude: 37.7749, longitude: -122.4194, accuracy: 5, speed: -1, heading: -1 },
    battery: { level: 0.5 },
    isMoving: true,
  };

  it('accepts the library envelope { location: [...] }', () => {
    const parsed = trackingBatchSchema.parse({ location: [sample] });
    expect(parsed).toHaveLength(1);
  });

  it('accepts a bare array and a single object', () => {
    expect(trackingBatchSchema.parse([sample])).toHaveLength(1);
    expect(trackingBatchSchema.parse({ location: sample })).toHaveLength(1);
  });

  it('rejects an empty batch', () => {
    expect(() => trackingBatchSchema.parse({ location: [] })).toThrow();
  });
});

describe('toLocationFix', () => {
  it('maps -1 sentinels to null and reads battery level', () => {
    const fix = toLocationFix('u1', {
      uuid: 'a1',
      timestamp: '2026-01-01T00:00:00.000Z',
      coords: { latitude: 1, longitude: 2, accuracy: 5, speed: -1, heading: -1 },
      battery: { level: 0.5 },
      isMoving: true,
    });
    expect(fix.speed).toBeNull();
    expect(fix.heading).toBeNull();
    expect(fix.battery).toBe(0.5);
    expect(fix.userId).toBe('u1');
    expect(fix.recordedAt.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('extracts a geofence crossing', () => {
    const fix = toLocationFix('u1', {
      uuid: 'g1',
      timestamp: '2026-01-01T00:00:00.000Z',
      coords: { latitude: 1, longitude: 2 },
      event: 'geofence',
      geofence: { identifier: 'place-123', action: 'EXIT' },
    });
    expect(fix.event).toBe('geofence');
    expect(fix.geofenceId).toBe('place-123');
    expect(fix.geofenceAction).toBe('EXIT');
  });
});
