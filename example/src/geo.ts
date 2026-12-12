// Small geo helpers for the hiking tracker map + stats.

export type LatLng = { latitude: number; longitude: number };

/** MapLibre wants [lng, lat]; everything else here is {latitude, longitude}. */
export function lngLat(p: LatLng): [number, number] {
  return [p.longitude, p.latitude];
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
