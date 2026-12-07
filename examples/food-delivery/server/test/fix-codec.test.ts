import { describe, expect, it } from 'vitest';
import type { LocationFix } from '../src/domain/entities';
import { decodeFixes, encodeFixes } from '../src/infrastructure/fix-codec';

describe('fix-codec', () => {
  const fix: LocationFix = {
    driverId: 'd1',
    orderId: 'o1',
    uuid: 'u1',
    coords: { latitude: 37.77, longitude: -122.41 },
    accuracy: 5,
    speed: 3.2,
    heading: 90,
    odometer: 1234,
    isMoving: true,
    activityType: 'in_vehicle',
    batteryLevel: 0.8,
    event: null,
    recordedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  it('round-trips a batch, preserving the Date type', () => {
    const [out] = decodeFixes(encodeFixes([fix]));
    expect(out).toEqual(fix);
    expect(out?.recordedAt).toBeInstanceOf(Date);
    expect(out?.recordedAt.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('handles an empty batch', () => {
    expect(decodeFixes(encodeFixes([]))).toEqual([]);
  });
});
