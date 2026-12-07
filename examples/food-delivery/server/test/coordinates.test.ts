import { describe, expect, it } from 'vitest';
import { haversineMetres, latLng } from '../src/domain/coordinates';

describe('latLng', () => {
  it('rejects out-of-range values', () => {
    expect(() => latLng(91, 0)).toThrow(RangeError);
    expect(() => latLng(0, 181)).toThrow(RangeError);
  });

  it('accepts valid coordinates', () => {
    expect(latLng(37.77, -122.41)).toEqual({ latitude: 37.77, longitude: -122.41 });
  });
});

describe('haversineMetres', () => {
  it('is zero for identical points', () => {
    expect(haversineMetres(latLng(1, 1), latLng(1, 1))).toBe(0);
  });

  it('matches a known distance (~111 km per degree of latitude)', () => {
    const d = haversineMetres(latLng(0, 0), latLng(1, 0));
    expect(d).toBeGreaterThan(110_000);
    expect(d).toBeLessThan(112_000);
  });
});
