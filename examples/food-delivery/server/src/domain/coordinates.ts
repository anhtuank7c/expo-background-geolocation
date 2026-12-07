/**
 * A WGS84 geographic coordinate. Immutable value object: construct through
 * {@link latLng} so invariants are checked once, at the boundary.
 */
export interface LatLng {
  readonly latitude: number;
  readonly longitude: number;
}

export function latLng(latitude: number, longitude: number): LatLng {
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new RangeError(`latitude out of range: ${latitude}`);
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new RangeError(`longitude out of range: ${longitude}`);
  }
  return { latitude, longitude };
}

const EARTH_RADIUS_M = 6_371_000;

/**
 * Great-circle distance in metres (Haversine). Used only for the ETA fallback
 * and sanity checks; real routing distance comes from a routing engine in
 * production (see the ETA service note).
 */
export function haversineMetres(a: LatLng, b: LatLng): number {
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}
