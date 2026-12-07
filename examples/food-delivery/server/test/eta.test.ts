import { describe, expect, it } from 'vitest';
import { EtaEstimator } from '../src/application/eta';

describe('EtaEstimator', () => {
  const eta = new EtaEstimator(10); // 10 m/s average fallback

  it('uses the configured average when the driver is stopped or speed is unknown', () => {
    expect(eta.estimateSeconds(1000, null)).toBe(100);
    expect(eta.estimateSeconds(1000, 0)).toBe(100);
  });

  it('prefers the live GPS speed when the driver is actually moving', () => {
    expect(eta.estimateSeconds(1000, 20)).toBe(50);
  });

  it('ignores negligible speed (noise while stationary)', () => {
    expect(eta.estimateSeconds(1000, 0.2)).toBe(100);
  });

  it('is zero on arrival', () => {
    expect(eta.estimateSeconds(0, 10)).toBe(0);
  });
});
