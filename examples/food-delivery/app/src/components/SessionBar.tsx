import { Pressable, StyleSheet, Text, View } from 'react-native';
import { stopDriverTracking } from '../services/geolocation';
import { endDeliveryActivity } from '../services/liveActivity';
import { signedOut } from '../store/authSlice';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { socketDisconnect } from '../store/socketMiddleware';
import type { Role } from '../types';

const ROLE_LABEL: Record<Role, string> = { driver: 'Driver', customer: 'Customer' };

/**
 * Always-visible session bar: the current actor plus a one-tap way back to the
 * role picker. Reachable from every screen state -- including an active delivery
 * or an order being tracked -- which the per-screen "Sign out" links are not.
 * The point is to flip driver <-> customer on a single device to exercise the
 * full order -> accept -> move round-trip, and with it the Live Activity.
 */
export function SessionBar() {
  const dispatch = useAppDispatch();
  const role = useAppSelector((s) => s.auth.role);
  const name = useAppSelector((s) => s.auth.name);
  if (!role) return null;

  const switchRole = (): void => {
    // Tear down anything this session may have started before returning to the
    // picker. Each call is a no-op when it does not apply (a customer never
    // configured tracking; no Live Activity is running), so one path is safe for
    // both roles and any state. Screen-local state (active order id, online flag)
    // is discarded when signedOut() unmounts the screen.
    void stopDriverTracking();
    endDeliveryActivity();
    dispatch(socketDisconnect());
    dispatch(signedOut());
  };

  return (
    <View style={styles.bar}>
      <Text style={styles.label} numberOfLines={1}>
        {ROLE_LABEL[role]}
        {name ? ` · ${name}` : ''}
      </Text>
      <Pressable onPress={switchRole} hitSlop={8} style={styles.button}>
        <Text style={styles.buttonText}>Switch role</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e5e7eb',
    backgroundColor: '#fff',
  },
  label: { flex: 1, fontSize: 14, fontWeight: '700', color: '#111', marginRight: 12 },
  button: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#eef2ff' },
  buttonText: { color: '#2563eb', fontSize: 14, fontWeight: '700' },
});
