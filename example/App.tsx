import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import BackgroundGeolocation, { type Location, type MotionState } from 'expo-background-geolocation';

// A small geofence near the device's first fix is added at runtime (see
// `addGeofenceHere`), so there is no hard-coded coordinate to go stale.
const SAMPLE_GEOFENCE_RADIUS = 200;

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

  useEffect(() => {
    const subs = [
      BackgroundGeolocation.onLocation(
        (location) => {
          setLastFix(location);
          setOdometer(location.odometer);
          append(
            `location  ${location.coords.latitude.toFixed(5)}, ` +
              `${location.coords.longitude.toFixed(5)}  ±${Math.round(location.coords.accuracy)}m  ` +
              `odo ${(location.odometer / 1000).toFixed(2)}km`,
          );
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
        const state = await BackgroundGeolocation.ready({
          desiredAccuracy: -1,
          distanceFilter: 10,
          stopTimeout: 5,
          stationaryRadius: 150,
          stopOnTerminate: false,
          startOnBoot: true,
          debug: true,
          logLevel: 4,
          notification: {
            title: 'Example tracking',
            text: 'Recording your route',
          },
        });
        setEnabled(state.enabled);
        setMotionState(state.motionState);
        setOdometer(state.odometer);
        setPendingCount(state.pendingCount);
        append(`ready  enabled=${String(state.enabled)} state=${state.motionState}`);
        await refreshCounts();
      } catch (error) {
        append(`ready failed  ${errorMessage(error)}`);
      }
    })();

    return () => subs.forEach((s) => s.remove());
  }, [append, refreshCounts]);

  const toggle = async () => {
    try {
      if (enabled) {
        const state = await BackgroundGeolocation.stop();
        setEnabled(state.enabled);
        setMotionState(state.motionState);
        append('stop');
      } else {
        const status = await BackgroundGeolocation.requestPermission();
        append(`permission  status=${status}`);
        const state = await BackgroundGeolocation.start();
        setEnabled(state.enabled);
        setMotionState(state.motionState);
        append('start');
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
        const now = await BackgroundGeolocation.requestIgnoreBatteryOptimizations();
        append(`batteryOpt  requested; nowExempt=${String(now)} (re-check after returning)`);
      }
    } catch (error) {
      append(`batteryOpt failed  ${errorMessage(error)}`);
    }
  };

  const openAutostart = async () => {
    try {
      const state = await BackgroundGeolocation.isAutoStartEnabled();
      append(`autostart  state=${state}`);
      // 'unknown' means unreadable (non-MIUI / moved API), not "off" — still
      // offer the screen, but don't claim it's disabled.
      if (state !== 'enabled') {
        const opened = await BackgroundGeolocation.openSettings('autostart');
        append(`autostart  opened=${String(opened)} (enable it, then re-check)`);
      }
    } catch (error) {
      append(`autostart failed  ${errorMessage(error)}`);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar style="auto" />
      <Text style={styles.heading}>expo-background-geolocation</Text>
      <Text style={styles.state}>
        {enabled ? 'tracking' : 'stopped'} · {motionState}
      </Text>

      <View style={styles.stats}>
        <Stat label="Odometer" value={`${(odometer / 1000).toFixed(2)} km`} />
        <Stat label="Queued" value={String(pendingCount)} />
        <Stat label="Geofences" value={String(geofenceCount)} />
      </View>

      <Section title="Tracking">
        <Btn title={enabled ? 'Stop' : 'Start'} primary onPress={toggle} />
        <Btn title="changePace" onPress={() => BackgroundGeolocation.changePace(motionState !== 'moving')} />
        <Btn title="getCurrentPosition" onPress={sampleOnce} />
      </Section>

      <Section title="Geofences & odometer">
        <Btn title="Add geofence here" onPress={addGeofenceHere} />
        <Btn title="Clear geofences" onPress={clearGeofences} />
        <Btn title="Reset odometer" onPress={resetOdometer} />
      </Section>

      <Section title="Persistence">
        <Btn title="Sync now" onPress={syncNow} />
        <Btn title="Refresh counts" onPress={refreshCounts} />
      </Section>

      {Platform.OS === 'android' && (
        <Section title="Reliability (Android)">
          <Btn title="Fix battery optimization" onPress={fixBatteryOptimization} />
          <Btn title="Auto-start (check & fix)" onPress={openAutostart} />
        </Section>
      )}

      <Text style={styles.logTitle}>Events{Platform.OS === 'android' ? ' (also logged headless)' : ''}</Text>
      <ScrollView style={styles.log}>
        {log.map((line, index) => (
          <Text key={index} style={styles.logLine}>
            {line}
          </Text>
        ))}
      </ScrollView>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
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
  container: { flex: 1, paddingTop: 64, paddingHorizontal: 16, backgroundColor: '#fff' },
  heading: { fontSize: 18, fontWeight: '600' },
  state: { fontSize: 14, color: '#666', marginTop: 4, marginBottom: 16 },
  stats: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  stat: { flex: 1, backgroundColor: '#f4f4f5', borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  statValue: { fontSize: 16, fontWeight: '600' },
  statLabel: { fontSize: 11, color: '#888', marginTop: 2 },
  section: { marginBottom: 12 },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#888',
    marginBottom: 6,
    textTransform: 'uppercase',
  },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  btn: { backgroundColor: '#e4e4e7', borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12 },
  btnPrimary: { backgroundColor: '#2563eb' },
  btnPressed: { opacity: 0.6 },
  btnText: { fontSize: 13, fontWeight: '500', color: '#111' },
  btnTextPrimary: { color: '#fff' },
  logTitle: { fontSize: 12, fontWeight: '600', color: '#888', marginTop: 4, marginBottom: 4 },
  log: { flex: 1, borderTopWidth: 1, borderTopColor: '#eee', paddingTop: 8 },
  logLine: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 11, marginBottom: 2 },
});
