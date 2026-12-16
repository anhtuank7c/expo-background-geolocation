import type { SimulationPoint } from './types';

/**
 * Parse a GPX document into an ordered list of points for
 * {@link BackgroundGeolocation.startSimulation}.
 *
 * Dependency-free on purpose: the library ships no XML parser and bundles no
 * route data. The caller brings its own `.gpx` (a recorded track from Strava,
 * Garmin, a GPS logger, etc.), reads it to a string however it likes (a file
 * picker, a bundled asset, a network fetch), and passes the text here.
 *
 * Preference order, so a recorded ride/run drives the simulation rather than a
 * sparse plan: track points (`<trkpt>`) first, then route points (`<rtept>`),
 * then waypoints (`<wpt>`). All matching points are returned in document order,
 * flattening multiple tracks/segments. Elevation is ignored. A point's `<time>`
 * child, when present, is parsed into `timestamp` (epoch ms) so the caller can
 * opt into replaying the recorded speed profile; otherwise only latitude and
 * longitude matter and the pace comes from the options.
 *
 * Namespaced tags (e.g. `<gpx:trkpt>`) are not matched; standard GPX uses
 * unprefixed element names.
 */
export function parseGpx(gpx: string): SimulationPoint[] {
  const collect = (tag: string): SimulationPoint[] => {
    const points: SimulationPoint[] = [];
    // Match the opening tag's attributes, plus the body of a non-self-closing
    // element so a nested <time> can be read.
    const tagRe = new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'gi');
    let match: RegExpExecArray | null;
    while ((match = tagRe.exec(gpx)) !== null) {
      const latitude = attr(match[1], 'lat');
      const longitude = attr(match[1], 'lon');
      if (latitude === null || longitude === null) continue;
      const point: SimulationPoint = { latitude, longitude };
      const body = match[2];
      if (body !== undefined) {
        const time = /<time>\s*([^<]+?)\s*<\/time>/i.exec(body);
        if (time !== null) {
          const ms = Date.parse(time[1]);
          if (Number.isFinite(ms)) point.timestamp = ms;
        }
      }
      points.push(point);
    }
    return points;
  };

  const track = collect('trkpt');
  if (track.length > 0) return track;
  const route = collect('rtept');
  if (route.length > 0) return route;
  return collect('wpt');
}

/** Read a numeric XML attribute (either quote style, any order), or null. */
function attr(attrs: string, name: string): number | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i').exec(attrs);
  if (match === null) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}
