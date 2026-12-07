import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { signedOut } from '../store/authSlice';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { socketDisconnect } from '../store/socketMiddleware';
import { startDriverTracking, stopDriverTracking } from '../services/geolocation';

/**
 * Driver side: go online to start background tracking. Once online, the library
 * uploads fixes to the server under this driver's token; when the driver is
 * assigned an active order, those fixes are broadcast to the watching customer.
 */
export function DriverScreen() {
  const dispatch = useAppDispatch();
  const { token, userId, name } = useAppSelector((s) => s.auth);
  const [online, setOnline] = useState(false);
  const [busy, setBusy] = useState(false);

  const toggle = async (): Promise<void> => {
    if (!token) return;
    setBusy(true);
    try {
      if (online) {
        await stopDriverTracking();
        setOnline(false);
      } else {
        await startDriverTracking(token);
        setOnline(true);
      }
    } catch (err) {
      Alert.alert('Tracking error', String(err));
    } finally {
      setBusy(false);
    }
  };

  const signOut = (): void => {
    void stopDriverTracking();
    dispatch(socketDisconnect());
    dispatch(signedOut());
  };

  return (
    <View style={styles.container}>
      <Text style={styles.hello}>Hi {name}</Text>
      <Text style={styles.label}>Your driver id (assign orders to this):</Text>
      <Text selectable style={styles.mono}>
        {userId}
      </Text>

      <View style={[styles.statusDot, online ? styles.on : styles.off]} />
      <Text style={styles.status}>{online ? 'Online — sharing location' : 'Offline'}</Text>

      <Pressable
        style={[styles.button, online ? styles.stop : styles.go]}
        onPress={toggle}
        disabled={busy}
      >
        <Text style={styles.buttonText}>{online ? 'Go offline' : 'Go online'}</Text>
      </Pressable>

      <Pressable onPress={signOut} style={styles.link}>
        <Text style={styles.linkText}>Sign out</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, gap: 12 },
  hello: { fontSize: 28, fontWeight: '800' },
  label: { fontSize: 13, color: '#666', marginTop: 12 },
  mono: { fontFamily: 'Courier', fontSize: 13 },
  statusDot: { width: 14, height: 14, borderRadius: 7, marginTop: 24 },
  on: { backgroundColor: '#16a34a' },
  off: { backgroundColor: '#9ca3af' },
  status: { fontSize: 16, fontWeight: '600' },
  button: { padding: 18, borderRadius: 14, alignItems: 'center', marginTop: 24 },
  go: { backgroundColor: '#2563eb' },
  stop: { backgroundColor: '#dc2626' },
  buttonText: { color: '#fff', fontSize: 18, fontWeight: '700' },
  link: { alignItems: 'center', marginTop: 16 },
  linkText: { color: '#2563eb', fontSize: 15 },
});
