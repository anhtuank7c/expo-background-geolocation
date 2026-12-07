import type { LatLng } from '../../domain/coordinates';
import type { Driver } from '../../domain/entities';
import type { CurrentLocationStore, DriverRepository } from '../../domain/ports';

/**
 * Nearest available drivers to a point — the dispatch query. Positions come from
 * the {@link CurrentLocationStore} (PostGIS KNN or Redis GEO); availability is
 * the source-of-truth status in the driver repository. We over-fetch candidates
 * by distance, then keep the available ones in order.
 */
export class FindNearbyDrivers {
  constructor(
    private readonly locations: CurrentLocationStore,
    private readonly drivers: DriverRepository,
  ) {}

  async execute(point: LatLng, radiusMetres: number, limit: number): Promise<Driver[]> {
    const capped = Math.min(limit, 50);
    const nearby = await this.locations.nearest(point, radiusMetres, capped * 2);
    if (nearby.length === 0) return [];

    const byId = new Map(
      (await this.drivers.findManyByIds(nearby.map((n) => n.driverId))).map((d) => [d.id, d]),
    );

    const available: Driver[] = [];
    for (const n of nearby) {
      const driver = byId.get(n.driverId);
      if (driver?.status === 'available') available.push(driver);
      if (available.length >= capped) break;
    }
    return available;
  }
}
