/**
 * Per-session hike history for the example app (debug aid).
 *
 * The app resets the odometer and clears the SQLite queue on every Start so
 * each hike is a clean dataset, which means the library's own persistence only
 * ever holds the *current* session. To keep a browsable history (and rich data
 * to pull off-device later), we snapshot the finished session at Stop: the full
 * point list plus a computed summary, written to the app's document directory.
 *
 * Storage layout (all under `${documentDirectory}bg-sessions/`):
 *   index.json          an array of SessionSummary, newest first (for the UI)
 *   <startedAt>.json    { summary, points: Location[] } for one session
 *
 * Pull it off an iOS device with, e.g.:
 *   xcrun devicectl device copy from --device <UDID> --domain-type appDataContainer \
 *     --domain-identifier vn.meohamhoc.bglocation \
 *     --source "Documents/bg-sessions/index.json" --destination ./index.json
 * (then pull the per-session files the index names).
 *
 * This is example-only. The library core is untouched; a "session"/"trip" is
 * not a library concept.
 */
import * as FileSystem from 'expo-file-system/legacy';
import type { Location } from 'expo-background-geolocation';

const DIR = `${FileSystem.documentDirectory}bg-sessions/`;
const INDEX = `${DIR}index.json`;

export interface SessionSummary {
  id: string;
  label: string;
  /** epoch ms */
  startedAt: number;
  /** epoch ms */
  stoppedAt: number;
  durationMs: number;
  /** total persisted rows (fixes + event rows) */
  rowCount: number;
  /** plain tracked fixes only (no event tag, not a getCurrentPosition sample) */
  fixCount: number;
  distanceKm: number;
  avgAccuracyM: number | null;
  /** activitychange rows grouped by activity type */
  activity: Record<string, number>;
  /** rows grouped by their `event` tag (location = untagged plain fix) */
  events: Record<string, number>;
}

async function ensureDir(): Promise<void> {
  const info = await FileSystem.getInfoAsync(DIR);
  if (!info.exists) await FileSystem.makeDirectoryAsync(DIR, { intermediates: true });
}

export interface SessionDetail {
  summary: SessionSummary;
  points: Location[];
}

/** Load one archived session (summary + full point list) by its id. */
export async function loadSession(id: string): Promise<SessionDetail | null> {
  try {
    const file = `${DIR}${id}.json`;
    const info = await FileSystem.getInfoAsync(file);
    if (!info.exists) return null;
    return JSON.parse(await FileSystem.readAsStringAsync(file)) as SessionDetail;
  } catch {
    return null;
  }
}

export async function listSessions(): Promise<SessionSummary[]> {
  try {
    const info = await FileSystem.getInfoAsync(INDEX);
    if (!info.exists) return [];
    return JSON.parse(await FileSystem.readAsStringAsync(INDEX)) as SessionSummary[];
  } catch {
    return [];
  }
}

function summarize(
  meta: { id: string; label: string; startedAt: number; stoppedAt: number },
  points: Location[],
): SessionSummary {
  const events: Record<string, number> = {};
  const activity: Record<string, number> = {};
  let accSum = 0;
  let accN = 0;
  let maxOdometer = 0;
  let fixCount = 0;

  for (const p of points) {
    const tag = p.event ?? 'location';
    events[tag] = (events[tag] ?? 0) + 1;
    if (p.event === 'activitychange') {
      const a = p.activity?.type ?? 'unknown';
      activity[a] = (activity[a] ?? 0) + 1;
    }
    if (!p.event && !p.sample) {
      fixCount += 1;
      if (typeof p.coords?.accuracy === 'number' && p.coords.accuracy >= 0) {
        accSum += p.coords.accuracy;
        accN += 1;
      }
    }
    if (typeof p.odometer === 'number' && p.odometer > maxOdometer) maxOdometer = p.odometer;
  }

  return {
    ...meta,
    durationMs: Math.max(0, meta.stoppedAt - meta.startedAt),
    rowCount: points.length,
    fixCount,
    distanceKm: Math.round((maxOdometer / 1000) * 100) / 100,
    avgAccuracyM: accN > 0 ? Math.round((accSum / accN) * 10) / 10 : null,
    activity,
    events,
  };
}

/**
 * Snapshot a finished session. Call at Stop, before the next Start wipes the
 * queue. Returns the computed summary (also appended to the index).
 */
export async function recordSession(
  meta: { id: string; label: string; startedAt: number; stoppedAt: number },
  points: Location[],
): Promise<SessionSummary> {
  await ensureDir();
  const summary = summarize(meta, points);
  await FileSystem.writeAsStringAsync(`${DIR}${meta.startedAt}.json`, JSON.stringify({ summary, points }));
  const index = [summary, ...(await listSessions())];
  await FileSystem.writeAsStringAsync(INDEX, JSON.stringify(index));
  return summary;
}
