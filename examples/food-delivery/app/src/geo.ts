import type { LatLng } from './types';

/** Metres between two coordinates (Haversine). */
export function haversineMetres(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const toRad = (d: number): number => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Place a plausible "restaurant" a short distance from the customer's real
 * location, so a freshly placed order has a believable pickup→dropoff pair
 * without a real restaurant database. ~`metres` to the north-east.
 */
export function offsetPoint(from: LatLng, metres: number): LatLng {
  const dLat = metres / 111_320;
  const dLng = metres / (111_320 * Math.cos((from.latitude * Math.PI) / 180));
  return { latitude: from.latitude + dLat, longitude: from.longitude + dLng };
}

/** MapLibre wants [lng, lat]. */
export function lngLat(c: LatLng): [number, number] {
  return [c.longitude, c.latitude];
}
