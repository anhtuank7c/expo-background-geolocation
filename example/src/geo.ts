// Small geo helpers for the hiking tracker map + stats.

export type LatLng = { latitude: number; longitude: number };

/** MapLibre wants [lng, lat]; everything else here is {latitude, longitude}. */
export function lngLat(p: LatLng): [number, number] {
  return [p.longitude, p.latitude];
}

/**
 * Bounding box of a set of points as MapLibre's [west, south, east, north].
 * Returns null for fewer than one point. A single point gets a tiny pad so the
 * camera has a non-degenerate box to fit.
 */
export function boundsOf(points: LatLng[]): [number, number, number, number] | null {
  if (points.length === 0) return null;
  let west = points[0].longitude;
  let east = points[0].longitude;
  let south = points[0].latitude;
  let north = points[0].latitude;
  for (const p of points) {
    if (p.longitude < west) west = p.longitude;
    if (p.longitude > east) east = p.longitude;
    if (p.latitude < south) south = p.latitude;
    if (p.latitude > north) north = p.latitude;
  }
  if (west === east && south === north) {
    const pad = 0.0015;
    return [west - pad, south - pad, east + pad, north + pad];
  }
  return [west, south, east, north];
}

/** h:mm:ss for a duration in milliseconds. */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${h}:${pad(m)}:${pad(sec)}`;
}
