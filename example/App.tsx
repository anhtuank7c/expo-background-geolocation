import { useEffect, useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native';
import BackgroundGeolocation, {
  type Location,
  type MotionState,
} from 'expo-background-geolocation';

export default function App() {
  const [enabled, setEnabled] = useState(false);
  const [motionState, setMotionState] = useState<MotionState>('stopped');
  const [log, setLog] = useState<string[]>([]);

  const append = (line: string) =>
    setLog((prev) => [`${new Date().toLocaleTimeString()}  ${line}`, ...prev].slice(0, 40));

  useEffect(() => {
    const subs = [
      BackgroundGeolocation.onLocation(
        (location: Location) =>
          append(
            `location  ${location.coords.latitude.toFixed(5)}, ` +
              `${location.coords.longitude.toFixed(5)}  ±${Math.round(location.coords.accuracy)}m  ` +
              `odo ${(location.odometer / 1000).toFixed(2)}km`
          ),
        (error) => append(`ERROR  ${error.code}: ${error.message}`)
      ),
      BackgroundGeolocation.onMotionChange(({ isMoving }) => {
        setMotionState(isMoving ? 'moving' : 'stationary');
        append(`motionchange  ${isMoving ? 'MOVING' : 'STATIONARY'}`);
      }),
      BackgroundGeolocation.onActivityChange(({ type, confidence }) =>
        append(`activity  ${type} (${confidence}%)`)
      ),
      BackgroundGeolocation.onProviderChange((state) =>
        append(`provider  status=${state.status} enabled=${state.enabled}`)
      ),
      BackgroundGeolocation.onHttp(({ success, status }) =>
        append(`http  ${success ? 'ok' : 'fail'} ${status}`)
      ),
    ];

    (async () => {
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
      append(`ready  enabled=${state.enabled} state=${state.motionState}`);
    })();

    return () => subs.forEach((s) => s.remove());
  }, []);

  const toggle = async () => {
    if (enabled) {
      const state = await BackgroundGeolocation.stop();
      setEnabled(state.enabled);
      setMotionState(state.motionState);
    } else {
      const status = await BackgroundGeolocation.requestPermission();
      append(`permission  status=${status}`);
      const state = await BackgroundGeolocation.start();
      setEnabled(state.enabled);
      setMotionState(state.motionState);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>expo-background-geolocation</Text>
      <Text style={styles.state}>
        {enabled ? 'tracking' : 'stopped'} · {motionState}
      </Text>

      <View style={styles.row}>
        <Button title={enabled ? 'Stop' : 'Start'} onPress={toggle} />
        <Button
          title="changePace"
          onPress={() => BackgroundGeolocation.changePace(motionState !== 'moving')}
        />
        <Button
          title="getCurrentPosition"
          onPress={async () => {
            try {
              const location = await BackgroundGeolocation.getCurrentPosition({ timeout: 30000 });
              append(`sample  ±${Math.round(location.coords.accuracy)}m`);
            } catch (error: any) {
              append(`sample failed  ${error.message}`);
            }
          }}
        />
      </View>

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

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: 64, paddingHorizontal: 16, backgroundColor: '#fff' },
  heading: { fontSize: 18, fontWeight: '600' },
  state: { fontSize: 14, color: '#666', marginTop: 4, marginBottom: 16 },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 16 },
  log: { flex: 1, borderTopWidth: 1, borderTopColor: '#eee', paddingTop: 8 },
  logLine: { fontFamily: 'Courier', fontSize: 11, marginBottom: 2 },
});
