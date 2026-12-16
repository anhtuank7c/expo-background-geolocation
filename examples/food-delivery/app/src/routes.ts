import type { LatLng } from './types';

/**
 * Demo routes for the GPS simulator (see DriverScreen's "Simulate" control and
 * BackgroundGeolocation.startSimulation). They let the driver flow be tested
 * without walking outside: pick one and the library replays it as synthetic
 * fixes through the real pipeline, so the uploads, the customer map and the ETA
 * all behave as they would for real movement.
 *
 * The loops are generated geometrically around a city centre (an honest "~1 km
 * loop around downtown X", not hand-faked street geometry); the library
 * interpolates along the segments, so a handful of corner points is enough.
 */
export interface DemoRoute {
  id: string;
  name: string;
  points: LatLng[];
  /** Replay endlessly (closed loops) vs stop at the last point (A-to-B tracks). */
  loop?: boolean;
}

/** A closed ring of `count` points on a circle of `radiusM` metres around `center`. */
function loop(center: LatLng, radiusM: number, count = 8): LatLng[] {
  const metresPerDegLat = 111_320;
  const metresPerDegLng = 111_320 * Math.cos((center.latitude * Math.PI) / 180);
  const points: LatLng[] = [];
  for (let i = 0; i <= count; i++) {
    const angle = (i / count) * 2 * Math.PI;
    points.push({
      latitude: center.latitude + (radiusM * Math.sin(angle)) / metresPerDegLat,
      longitude: center.longitude + (radiusM * Math.cos(angle)) / metresPerDegLng,
    });
  }
  return points;
}

export const DEMO_ROUTES: DemoRoute[] = [
  { id: 'danang', name: 'Da Nang riverside loop', points: loop({ latitude: 16.0544, longitude: 108.2022 }, 500), loop: true },
  { id: 'hcmc', name: 'HCMC District 1 loop', points: loop({ latitude: 10.7769, longitude: 106.7009 }, 600), loop: true },
  { id: 'hanoi', name: 'Hanoi Hoan Kiem loop', points: loop({ latitude: 21.0285, longitude: 105.8542 }, 450), loop: true },
];

/** The current order's leg, restaurant -> dropoff, as a 2-point route. */
export function deliveryLegRoute(restaurant: LatLng, dropoff: LatLng): DemoRoute {
  return { id: 'delivery-leg', name: 'This delivery (pickup to dropoff)', points: [restaurant, dropoff] };
}
