import type { LatLng } from '../../domain/coordinates';
import type { Driver } from '../../domain/entities';
import type { DriverRepository } from '../../domain/ports';

/**
 * Nearest available drivers to a point — the dispatch query. Backed by a PostGIS
 * KNN distance search (`<->` on a geography column), so it stays fast as the
 * fleet grows.
 */
export class FindNearbyDrivers {
  constructor(private readonly drivers: DriverRepository) {}

  execute(point: LatLng, radiusMetres: number, limit: number): Promise<Driver[]> {
    return this.drivers.nearestAvailable(point, radiusMetres, Math.min(limit, 50));
  }
}
