/**
 * ETA estimation. Deliberately simple and pure: remaining straight-line distance
 * divided by an effective speed. The effective speed prefers the driver's
 * current GPS speed when they are actually moving, falling back to a configured
 * average when they are stopped or the fix has no speed.
 *
 * Production note: replace with a routing engine (OSRM, Valhalla, Mapbox
 * Directions) for road-distance + traffic ETAs. The port shape stays the same —
 * `(remainingMetres, currentSpeedMps) => seconds` — so swapping it is local.
 */
export class EtaEstimator {
  constructor(private readonly averageSpeedMps: number) {}

  estimateSeconds(remainingMetres: number, currentSpeedMps: number | null): number {
    const speed =
      currentSpeedMps !== null && currentSpeedMps > 0.5 ? currentSpeedMps : this.averageSpeedMps;
    if (speed <= 0) return 0;
    return Math.round(remainingMetres / speed);
  }
}
