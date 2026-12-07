import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { EtaBanner } from '../components/EtaBanner';
import { TrackingMap } from '../components/TrackingMap';
import { signedOut } from '../store/authSlice';
import {
  useAssignDriverMutation,
  useCreateOrderMutation,
  useGetOrderTrackingQuery,
} from '../store/api';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { socketDisconnect, socketSubscribe, socketUnsubscribe } from '../store/socketMiddleware';

// Generic demo route (downtown San Francisco) — not a real address.
const RESTAURANT = { latitude: 37.7749, longitude: -122.4194 };
const DROPOFF = { latitude: 37.7849, longitude: -122.4094 };

export function CustomerScreen() {
  const dispatch = useAppDispatch();
  const connected = useAppSelector((s) => s.tracking.connected);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [driverId, setDriverId] = useState('');

  const [createOrder, createState] = useCreateOrderMutation();
  const [assignDriver, assignState] = useAssignDriverMutation();

  // Initial / reconnect load; live updates then arrive via the socket.
  const { data: tracking } = useGetOrderTrackingQuery(orderId ?? '', { skip: !orderId });
  const liveSnapshot = useAppSelector((s) => (orderId ? s.tracking.byOrder[orderId] : undefined));
  const snapshot = liveSnapshot ?? tracking?.snapshot ?? null;

  // Subscribe to the order room while an order is open.
  useEffect(() => {
    if (!orderId) return;
    dispatch(socketSubscribe({ orderId }));
    return () => {
      dispatch(socketUnsubscribe({ orderId }));
    };
  }, [dispatch, orderId]);

  const placeOrder = async (): Promise<void> => {
    const order = await createOrder({ restaurant: RESTAURANT, dropoff: DROPOFF }).unwrap();
    setOrderId(order.id);
  };

  const assign = async (): Promise<void> => {
    if (!orderId || !driverId) return;
    await assignDriver({ orderId, driverId: driverId.trim() }).unwrap();
  };

  const signOut = (): void => {
    dispatch(socketDisconnect());
    dispatch(signedOut());
  };

  if (!orderId) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Hungry?</Text>
        <Pressable style={styles.button} onPress={placeOrder} disabled={createState.isLoading}>
          <Text style={styles.buttonText}>
            {createState.isLoading ? 'Placing…' : 'Place demo order'}
          </Text>
        </Pressable>
        <Pressable onPress={signOut} style={styles.link}>
          <Text style={styles.linkText}>Sign out</Text>
        </Pressable>
      </View>
    );
  }

  const order = tracking?.order;

  return (
    <View style={styles.flex}>
      {order ? (
        <TrackingMap order={order} snapshot={snapshot} />
      ) : (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      )}

      <EtaBanner snapshot={snapshot} />

      {order?.driverId == null && (
        <View style={styles.assignRow}>
          <TextInput
            style={styles.input}
            placeholder="Paste the driver id to dispatch"
            autoCapitalize="none"
            value={driverId}
            onChangeText={setDriverId}
          />
          <Pressable style={styles.assignButton} onPress={assign} disabled={assignState.isLoading}>
            <Text style={styles.buttonText}>Assign</Text>
          </Pressable>
        </View>
      )}

      <Text style={styles.conn}>{connected ? '● live' : '○ connecting…'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 16 },
  title: { fontSize: 30, fontWeight: '800' },
  button: { backgroundColor: '#16a34a', padding: 18, borderRadius: 14, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '700' },
  link: { marginTop: 8 },
  linkText: { color: '#2563eb', fontSize: 15 },
  assignRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingBottom: 12 },
  input: { flex: 1, borderWidth: 1, borderColor: '#ccc', borderRadius: 10, padding: 12 },
  assignButton: { backgroundColor: '#2563eb', paddingHorizontal: 18, borderRadius: 10, justifyContent: 'center' },
  conn: { textAlign: 'center', color: '#666', paddingBottom: 8 },
});
