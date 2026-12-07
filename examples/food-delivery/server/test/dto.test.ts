import { describe, expect, it } from 'vitest';
import { toLocationFix, trackingBatchSchema } from '../src/interfaces/http/dto';

describe('trackingBatchSchema', () => {
  const fix = { coords: { latitude: 1, longitude: 2 } };

  it('accepts the batchSync shape ({ location: [...] })', () => {
    expect(trackingBatchSchema.parse({ location: [fix, fix] })).toHaveLength(2);
  });

  it('accepts a single location under the root property', () => {
    expect(trackingBatchSchema.parse({ location: fix })).toHaveLength(1);
  });

  it('accepts a bare array', () => {
    expect(trackingBatchSchema.parse([fix])).toHaveLength(1);
  });

  it('rejects a location missing coordinates', () => {
    expect(() => trackingBatchSchema.parse({ location: [{ coords: { latitude: 1 } }] })).toThrow();
  });
});

describe('toLocationFix', () => {
  it('maps the library payload and normalises -1 sentinels to null', () => {
    const fix = toLocationFix('driver-1', {
      timestamp: '2026-01-01T00:00:00.000Z',
      isMoving: true,
      odometer: 1234,
      coords: { latitude: 37.77, longitude: -122.41, accuracy: 5, speed: -1, heading: -1 },
      activity: { type: 'in_vehicle' },
      battery: { level: 0.8 },
    });

    expect(fix.driverId).toBe('driver-1');
    expect(fix.orderId).toBeNull();
    expect(fix.coords).toEqual({ latitude: 37.77, longitude: -122.41 });
    expect(fix.speed).toBeNull();
    expect(fix.heading).toBeNull();
    expect(fix.accuracy).toBe(5);
    expect(fix.activityType).toBe('in_vehicle');
    expect(fix.batteryLevel).toBe(0.8);
    expect(fix.recordedAt.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('defaults a missing timestamp to now and isMoving to true', () => {
    const before = Date.now();
    const fix = toLocationFix('d', { coords: { latitude: 0, longitude: 0 } });
    expect(fix.isMoving).toBe(true);
    expect(fix.recordedAt.getTime()).toBeGreaterThanOrEqual(before);
  });
});
