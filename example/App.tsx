import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Camera, GeoJSONSource, Layer, Map as MapLibreMap, Marker } from '@maplibre/maplibre-react-native';
import BackgroundGeolocation, { type Location, type MotionState } from 'expo-background-geolocation';
import { formatDuration, lngLat, type LatLng } from './src/geo';
import {
  listSessions,
  loadSession,
  recordSession,
  type SessionDetail,
  type SessionSummary,
} from './src/sessionHistory';
import { HistoryScreen } from './src/HistoryScreen';
import { SessionDetailScreen } from './src/SessionDetailScreen';

// Free, no-API-key basemap built from OpenStreetMap (same choice as the other
// examples). Self-host the style for production or heavy traffic.
const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

// A small geofence near the device's first fix is added at runtime.
const SAMPLE_GEOFENCE_RADIUS = 200;

// The displayed route is decimated to this many points so a multi-hour hike
// (tens of thousands of fixes) still renders smoothly. The SQLite queue keeps
// every fix regardless — this only thins what the polyline draws.
const MAX_TRAIL_POINTS = 1500;

// Ignore altitude deltas below this (GPS vertical noise) when summing elevation gain.
const ELEV_NOISE_M = 1.5;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function App() {
  const [enabled, setEnabled] = useState(false);
  const [motionState, setMotionState] = useState<MotionState>('stopped');
  const [odometer, setOdometer] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [geofenceCount, setGeofenceCount] = useState(0);
  const [lastFix, setLastFix] = useState<Location | null>(null);
  const [log, setLog] = useState<string[]>([]);

  // Hike state.
  const [trail, setTrail] = useState<LatLng[]>([]);
  const [fixCount, setFixCount] = useState(0);
  const [elevGain, setElevGain] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [follow, setFollow] = useState(true);
  const lastAltitude = useRef<number | null>(null);

  // Per-hike history (debug aid). Each Start..Stop is archived at Stop with its
  // full point list; see src/sessionHistory.ts.
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [detail, setDetail] = useState<SessionDetail | null>(null);

  const openSession = useCallback(async (id: string) => {
    const loaded = await loadSession(id);
    if (loaded) setDetail(loaded);
  }, []);

  const append = useCallback(
    (line: string) => setLog((prev) => [`${new Date().toLocaleTimeString()}  ${line}`, ...prev].slice(0, 60)),
    [],
  );

  const refreshCounts = useCallback(async () => {
    try {
      const [count, geofences] = await Promise.all([
        BackgroundGeolocation.getCount(),
        BackgroundGeolocation.getGeofences(),
      ]);
      setPendingCount(count);
      setGeofenceCount(geofences.length);
    } catch (error) {
      append(`counts failed  ${errorMessage(error)}`);
    }
  }, [append]);

  // Rebuild the drawn path (and derived stats) from the persisted SQLite track.
  // The live `trail` is in-memory only, so without this an app reopen or an iOS
  // background relaunch mid-hike would restart the polyline from empty even
  // though every fix is safe in the database. Start Hike clears the DB, so a
  // fresh hike hydrates to nothing; a resumed one redraws the whole route.
  const hydratePath = useCallback(
    async (isEnabled: boolean) => {
      try {
        const stored = await BackgroundGeolocation.getLocations({ order: 'ASC' });
        const pts = stored.filter((l) => !l.sample);
        if (pts.length === 0) return;

        setTrail(pts.map((l) => ({ latitude: l.coords.latitude, longitude: l.coords.longitude })));
        setFixCount(pts.length);
        setLastFix(pts[pts.length - 1]);

        let gain = 0;
        let prevAlt: number | null = null;
        for (const l of pts) {
          const a = l.coords.altitude;
          if (typeof a === 'number') {
            if (prevAlt !== null && a - prevAlt > ELEV_NOISE_M) gain += a - prevAlt;
            prevAlt = a;
          }
        }
        setElevGain(gain);
        lastAltitude.current = prevAlt;

        // Anchor the duration to the real first fix, not the reopen time.
        if (isEnabled) {
          const firstTs = Date.parse(pts[0].timestamp);
          if (!Number.isNaN(firstTs)) setStartedAt(firstTs);
        }
        append(`hydrated path  ${pts.length} points`);
      } catch (error) {
        append(`hydrate failed  ${errorMessage(error)}`);
      }
    },
    [append],
  );

  // Tick the duration display once a second while tracking.
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [enabled]);

  useEffect(() => {
    const subs = [
      BackgroundGeolocation.onLocation(
        (location) => {
          setLastFix(location);
          setOdometer(location.odometer);
          setFixCount((n) => n + 1);

          const { latitude, longitude, altitude } = location.coords;
          setTrail((prev) => [...prev, { latitude, longitude }]);

          if (typeof altitude === 'number') {
            const prev = lastAltitude.current;
            if (prev !== null && altitude - prev > ELEV_NOISE_M) {
              setElevGain((g) => g + (altitude - prev));
            }
            lastAltitude.current = altitude;
          }
        },
        (error) => append(`ERROR  ${error.code}: ${error.message}`),
      ),
      BackgroundGeolocation.onMotionChange(({ isMoving }) => {
        setMotionState(isMoving ? 'moving' : 'stationary');
        append(`motionchange  ${isMoving ? 'MOVING' : 'STATIONARY'}`);
      }),
      BackgroundGeolocation.onActivityChange(({ type, confidence }) =>
        append(`activity  ${type} (${confidence}%)`),
      ),
      BackgroundGeolocation.onProviderChange((state) =>
        append(`provider  status=${state.status} enabled=${String(state.enabled)}`),
      ),
      BackgroundGeolocation.onGeofence(({ identifier, action }) =>
        append(`geofence  ${action} ${identifier}`),
      ),
      BackgroundGeolocation.onHttp(({ success, status }) =>
        append(`http  ${success ? 'ok' : 'fail'} ${status}`),
      ),
      BackgroundGeolocation.onEnabledChange(({ enabled: isEnabled }) => setEnabled(isEnabled)),
    ];

    void (async () => {
      try {
        // Config tuned for an all-day hike: densest clean track we can keep,
        // nothing pruned, survives termination/reboot, battery-smart self-pause
        // during rests (the platform resumes on movement).
        const state = await BackgroundGeolocation.ready({
          desiredAccuracy: -1, // best / navigation-grade
          distanceFilter: 5, // a point roughly every 5 m of travel
          elasticityMultiplier: 0, // keep the 5 m filter tight even at pace
          stopTimeout: 5,
          stationaryRadius: 25,
          activityType: 'fitness',
          stopOnTerminate: false,
          startOnBoot: true,
          enableHeadless: true, // deliver events to headlessTask.ts when no UI is running
          maxDaysToPersist: 0, // keep forever…
          maxRecordsToPersist: 0, // …and never cap by row count
          debug: true,
          logLevel: 4,
          notification: {
            title: 'Hike tracking',
            text: 'Recording your route',
          },
        });
        setEnabled(state.enabled);
        setMotionState(state.motionState);
        setOdometer(state.odometer);
        setPendingCount(state.pendingCount);
        if (state.enabled) setStartedAt((t) => t ?? Date.now());
        append(`ready  enabled=${String(state.enabled)} state=${state.motionState}`);
        await refreshCounts();
        await hydratePath(state.enabled);
        setSessions(await listSessions());
      } catch (error) {
        append(`ready failed  ${errorMessage(error)}`);
      }
    })();

    return () => subs.forEach((s) => s.remove());
  }, [append, refreshCounts, hydratePath]);

  const toggle = async () => {
    try {
      if (enabled) {
        // Snapshot this hike's rows before stop() (the next Start wipes the
        // queue), then archive it to the browsable/pullable session history.
        const points = await BackgroundGeolocation.getLocations();
        const state = await BackgroundGeolocation.stop();
        setEnabled(state.enabled);
        setMotionState(state.motionState);
        const begun = startedAt ?? (points.length ? Date.parse(points[0].timestamp) : Date.now());
        try {
          const summary = await recordSession(
            {
              id: String(begun),
              label: new Date(begun).toLocaleString(),
              startedAt: begun,
              stoppedAt: Date.now(),
            },
            points,
          );
          setSessions(await listSessions());
          append(`stop  saved session (${summary.rowCount} rows, ${summary.distanceKm} km)`);
        } catch (error) {
          append(`stop  (session save failed: ${errorMessage(error)})`);
        }
      } else {
        const status = await BackgroundGeolocation.requestPermission();
        append(`permission  status=${status}`);
        // On Doze-aggressive Androids the exemption is what keeps the wake path
        // alive across a long hike; prompt for it on start if not yet granted.
        if (Platform.OS === 'android') {
          try {
            const exempt = await BackgroundGeolocation.isIgnoringBatteryOptimizations();
            if (!exempt) await BackgroundGeolocation.requestIgnoreBatteryOptimizations();
          } catch {
            /* best-effort */
          }
        }
        // Start each hike as a clean dataset: zero the odometer and clear the
        // persisted queue so the SQLite track + GPX cover only this hike.
        await BackgroundGeolocation.resetOdometer();
        await BackgroundGeolocation.destroyLocations();
        const state = await BackgroundGeolocation.start();
        setEnabled(state.enabled);
        setMotionState(state.motionState);
        setStartedAt(Date.now());
        setTrail([]);
        setFixCount(0);
        setElevGain(0);
        setOdometer(0);
        setPendingCount(0);
        lastAltitude.current = null;
        append('start (odometer + queue reset)');
      }
    } catch (error) {
      append(`toggle failed  ${errorMessage(error)}`);
    }
  };

  const sampleOnce = async () => {
    try {
      const location = await BackgroundGeolocation.getCurrentPosition({ timeout: 30000 });
      setLastFix(location);
      append(`sample  ±${Math.round(location.coords.accuracy)}m`);
    } catch (error) {
      append(`sample failed  ${errorMessage(error)}`);
    }
  };

  const addGeofenceHere = async () => {
    try {
      const location = lastFix ?? (await BackgroundGeolocation.getCurrentPosition({ timeout: 30000 }));
      const identifier = `example-${Date.now()}`;
      await BackgroundGeolocation.addGeofence({
        identifier,
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        radius: SAMPLE_GEOFENCE_RADIUS,
        notifyOnEntry: true,
        notifyOnExit: true,
      });
      append(`addGeofence  ${identifier} (${SAMPLE_GEOFENCE_RADIUS}m)`);
      await refreshCounts();
    } catch (error) {
      append(`addGeofence failed  ${errorMessage(error)}`);
    }
  };

  const clearGeofences = async () => {
    try {
      await BackgroundGeolocation.removeGeofences();
      append('removeGeofences  all');
      await refreshCounts();
    } catch (error) {
      append(`removeGeofences failed  ${errorMessage(error)}`);
    }
  };

  const syncNow = async () => {
    try {
      const uploaded = await BackgroundGeolocation.sync();
      append(`sync  uploaded ${uploaded.length}`);
      await refreshCounts();
    } catch (error) {
      append(`sync failed  ${errorMessage(error)}`);
    }
  };

  const resetOdometer = async () => {
    try {
      const value = await BackgroundGeolocation.resetOdometer();
      setOdometer(value);
      append('resetOdometer');
    } catch (error) {
      append(`resetOdometer failed  ${errorMessage(error)}`);
    }
  };

  const fixBatteryOptimization = async () => {
    try {
      const exempt = await BackgroundGeolocation.isIgnoringBatteryOptimizations();
      append(`batteryOpt  ignoring=${String(exempt)}`);
      if (!exempt) {
        const nowExempt = await BackgroundGeolocation.requestIgnoreBatteryOptimizations();
        append(`batteryOpt  requested; nowExempt=${String(nowExempt)} (re-check after returning)`);
      }
    } catch (error) {
      append(`batteryOpt failed  ${errorMessage(error)}`);
    }
  };

  const openAutostart = async () => {
    try {
      const state = await BackgroundGeolocation.isAutoStartEnabled();
      append(`autostart  state=${state}`);
      if (state !== 'enabled') {
        const opened = await BackgroundGeolocation.openSettings('autostart');
        append(`autostart  opened=${String(opened)} (enable it, then re-check)`);
      }
    } catch (error) {
      append(`autostart failed  ${errorMessage(error)}`);
    }
  };

  // Decimate the drawn route; keep the newest points at full resolution.
  const displayTrail = useMemo(() => {
    if (trail.length <= MAX_TRAIL_POINTS) return trail;
    const step = Math.ceil(trail.length / MAX_TRAIL_POINTS);
    const thinned = trail.filter((_, i) => i % step === 0);
    const last = trail[trail.length - 1];
    if (thinned[thinned.length - 1] !== last) thinned.push(last);
    return thinned;
  }, [trail]);

  const routeFeature = useMemo<GeoJSON.Feature | null>(() => {
    if (displayTrail.length < 2) return null;
    return {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: displayTrail.map(lngLat) },
    };
  }, [displayTrail]);

  const here: LatLng | null = lastFix
    ? { latitude: lastFix.coords.latitude, longitude: lastFix.coords.longitude }
    : trail.length > 0
      ? trail[trail.length - 1]
      : null;

  const speedKmh =
    lastFix && typeof lastFix.coords.speed === 'number' && lastFix.coords.speed >= 0
      ? lastFix.coords.speed * 3.6
      : 0;
  const durationMs = startedAt ? now - startedAt : 0;

  if (detail) {
    return (
      <View style={styles.container}>
        <StatusBar style="light" />
        <SessionDetailScreen detail={detail} onBack={() => setDetail(null)} />
      </View>
    );
  }

  if (historyOpen) {
    return (
      <View style={styles.container}>
        <StatusBar style="light" />
        <HistoryScreen sessions={sessions} onBack={() => setHistoryOpen(false)} onSelect={openSession} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      {!enabled && (
        <Pressable style={styles.offBanner} onPress={toggle}>
          <Text style={styles.offBannerText}>TRACKING IS OFF</Text>
          <Text style={styles.offBannerSub}>Tap here to start recording before you head out</Text>
        </Pressable>
      )}

      <View style={styles.mapWrap}>
        {here ? (
          <MapLibreMap style={styles.map} mapStyle={MAP_STYLE_URL} compass onDidFinishLoadingMap={() => {}}>
            <Camera
              center={follow ? lngLat(here) : undefined}
              zoom={follow ? 15 : undefined}
              duration={600}
            />
            {routeFeature && (
              <GeoJSONSource id="route" data={routeFeature}>
                <Layer
                  id="route-line"
                  type="line"
                  layout={{ 'line-cap': 'round', 'line-join': 'round' }}
                  paint={{ 'line-color': '#f97316', 'line-width': 4 }}
                />
              </GeoJSONSource>
            )}
            <Marker id="me" lngLat={lngLat(here)} anchor="center">
              <View style={styles.meDot} />
            </Marker>
          </MapLibreMap>
        ) : (
          <View style={[styles.map, styles.mapPlaceholder]}>
            <Text style={styles.placeholderText}>Acquiring GPS…</Text>
            <Text style={styles.placeholderSub}>Press Start Hike to begin</Text>
          </View>
        )}

        <View style={styles.statePill}>
          <View style={[styles.pillDot, { backgroundColor: enabled ? '#22c55e' : '#9ca3af' }]} />
          <Text style={styles.statePillText}>
            {enabled ? 'tracking' : 'stopped'} · {motionState}
          </Text>
        </View>

        {here && (
          <Pressable style={styles.followBtn} onPress={() => setFollow((f) => !f)}>
            <Text style={styles.followBtnText}>{follow ? 'Following' : 'Recenter'}</Text>
          </Pressable>
        )}
      </View>

      <View style={styles.hud}>
        <View style={styles.hudRow}>
          <Metric value={(odometer / 1000).toFixed(2)} unit="km" label="Distance" />
          <Metric value={formatDuration(durationMs)} unit="" label="Duration" />
          <Metric value={Math.round(elevGain).toString()} unit="m" label="Elev gain" />
        </View>
        <View style={styles.hudRow}>
          <Metric value={speedKmh.toFixed(1)} unit="km/h" label="Speed" />
          <Metric value={String(fixCount)} unit="" label="Fixes" />
          <Metric
            value={lastFix ? `±${Math.round(lastFix.coords.accuracy)}` : '—'}
            unit={lastFix ? 'm' : ''}
            label="Accuracy"
          />
        </View>
        <Pressable style={[styles.hikeBtn, enabled && styles.hikeBtnStop]} onPress={toggle}>
          <Text style={styles.hikeBtnText}>{enabled ? 'Stop Hike' : 'Start Hike'}</Text>
        </Pressable>
      </View>

      <ScrollView style={styles.panel} contentContainerStyle={styles.panelContent}>
        <View style={styles.statsMini}>
          <Mini label="Queued" value={String(pendingCount)} />
          <Mini label="Geofences" value={String(geofenceCount)} />
          <Mini label="Points" value={String(trail.length)} />
        </View>

        <Section title="Tracking">
          <Btn
            title={motionState === 'moving' ? 'Force stationary' : 'Force moving'}
            onPress={async () => {
              const next = motionState !== 'moving';
              try {
                await BackgroundGeolocation.changePace(next);
                append(`changePace → ${next ? 'MOVING' : 'STATIONARY'}`);
              } catch (error) {
                append(`changePace failed  ${errorMessage(error)}`);
              }
            }}
          />
          <Btn title="getCurrentPosition" onPress={sampleOnce} />
        </Section>
        <Text style={styles.hint}>
          A one-time nudge, not a locked mode: “Force moving” turns the GPS on now, “Force stationary” parks
          it. Automatic detection then resumes on its own — stay still past stopTimeout → stationary; move →
          moving. Live state is in the map pill (now: {motionState}).
        </Text>

        <Section title="Geofences & odometer">
          <Btn title="Add geofence here" onPress={addGeofenceHere} />
          <Btn title="Clear geofences" onPress={clearGeofences} />
          <Btn title="Reset odometer" onPress={resetOdometer} />
        </Section>

        <Section title="Persistence">
          <Btn title="Sync now" onPress={syncNow} />
          <Btn title="Refresh counts" onPress={refreshCounts} />
        </Section>

        <Section title={`Session history (${sessions.length})`}>
          <Btn title="Open history" onPress={() => setHistoryOpen(true)} />
        </Section>
        {sessions.length === 0 && (
          <Text style={styles.hint}>
            Each Start..Stop is archived with its full track. Open history to browse hikes, tap one for its
            map and stats. Files live in the app documents folder (bg-sessions/) for pulling off-device.
          </Text>
        )}

        {Platform.OS === 'android' && (
          <Section title="Reliability (Android)">
            <Btn title="Fix battery optimization" onPress={fixBatteryOptimization} />
            <Btn title="Auto-start (check & fix)" onPress={openAutostart} />
          </Section>
        )}

        <Text style={styles.logTitle}>
          Events{Platform.OS === 'android' ? ' (also logged headless)' : ''}
        </Text>
        {log.map((line, index) => (
          <Text key={index} style={styles.logLine}>
            {line}
          </Text>
        ))}
      </ScrollView>
    </View>
  );
}

function Metric({ value, unit, label }: { value: string; unit: string; label: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricValue}>
        {value}
        {unit ? <Text style={styles.metricUnit}> {unit}</Text> : null}
      </Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.mini}>
      <Text style={styles.miniValue}>{value}</Text>
      <Text style={styles.miniLabel}>{label}</Text>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.row}>{children}</View>
    </View>
  );
}

function Btn({ title, onPress, primary }: { title: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.btn, primary && styles.btnPrimary, pressed && styles.btnPressed]}
    >
      <Text style={[styles.btnText, primary && styles.btnTextPrimary]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0f14' },
  // Unmissable warning when tracking is off, so the Start button is never
  // forgotten before a hike. Tappable: it starts recording directly. Top inset
  // is hardcoded to clear the status bar / notch, matching statePill's top: 52.
  offBanner: {
    backgroundColor: '#b91c1c',
    paddingTop: Platform.OS === 'ios' ? 52 : 36,
    paddingBottom: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  offBannerText: { color: '#ffffff', fontSize: 15, fontWeight: '800', letterSpacing: 1 },
  offBannerSub: { color: '#fecaca', fontSize: 12, marginTop: 3 },
  mapWrap: { flex: 1, minHeight: 240 },
  map: { flex: 1 },
  mapPlaceholder: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#111827' },
  placeholderText: { color: '#e5e7eb', fontSize: 18, fontWeight: '700' },
  placeholderSub: { color: '#9ca3af', fontSize: 13, marginTop: 4 },
  meDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#3b82f6',
    borderWidth: 3,
    borderColor: '#fff',
  },
  statePill: {
    position: 'absolute',
    top: 52,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(17,24,39,0.85)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
  },
  pillDot: { width: 8, height: 8, borderRadius: 4, marginRight: 6 },
  statePillText: { color: '#e5e7eb', fontSize: 12, fontWeight: '600' },
  followBtn: {
    position: 'absolute',
    top: 52,
    right: 12,
    backgroundColor: 'rgba(17,24,39,0.85)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  followBtnText: { color: '#e5e7eb', fontSize: 12, fontWeight: '600' },

  hud: { backgroundColor: '#0b0f14', paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8 },
  hudRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  metric: { flex: 1, alignItems: 'center' },
  metricValue: { color: '#f9fafb', fontSize: 22, fontWeight: '800' },
  metricUnit: { color: '#9ca3af', fontSize: 13, fontWeight: '600' },
  metricLabel: { color: '#9ca3af', fontSize: 11, marginTop: 2 },
  hikeBtn: {
    backgroundColor: '#f97316',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  hikeBtnStop: { backgroundColor: '#ef4444' },
  hikeBtnText: { color: '#fff', fontSize: 17, fontWeight: '800' },

  panel: { maxHeight: 260, backgroundColor: '#0b0f14' },
  // Extra bottom inset: Android runs edge-to-edge (edgeToEdgeEnabled=true), so
  // without it the last rows scroll behind the navigation bar. Generous padding
  // is harmless (just trailing space) and avoids a native safe-area dependency.
  panelContent: { padding: 12, paddingTop: 4, paddingBottom: Platform.OS === 'android' ? 72 : 40 },
  statsMini: { flexDirection: 'row', justifyContent: 'space-around', marginBottom: 8 },
  mini: { alignItems: 'center' },
  miniValue: { color: '#e5e7eb', fontSize: 15, fontWeight: '700' },
  miniLabel: { color: '#6b7280', fontSize: 10 },
  section: { marginBottom: 8 },
  sectionTitle: {
    color: '#6b7280',
    fontSize: 11,
    textTransform: 'uppercase',
    marginBottom: 4,
    letterSpacing: 0.5,
  },
  hint: { color: '#6b7280', fontSize: 11, lineHeight: 15, marginTop: 6, marginBottom: 2 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  btn: { backgroundColor: '#1f2937', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  btnPrimary: { backgroundColor: '#f97316' },
  btnPressed: { opacity: 0.6 },
  btnText: { color: '#e5e7eb', fontSize: 13, fontWeight: '600' },
  btnTextPrimary: { color: '#fff' },
  logTitle: { color: '#6b7280', fontSize: 11, textTransform: 'uppercase', marginTop: 6, marginBottom: 4 },
  logLine: { color: '#9ca3af', fontSize: 11, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
});
