import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { EtaBanner } from '../components/EtaBanner';
import { TrackingMap } from '../components/TrackingMap';
import { offsetPoint } from '../geo';
import { getCurrentCoords } from '../services/geolocation';
import { signedOut } from '../store/authSlice';
import { useCreateOrderMutation, useGetOrderTrackingQuery } from '../store/api';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { trackingCleared } from '../store/trackingSlice';
import { socketDisconnect, socketSubscribe, socketUnsubscribe } from '../store/socketMiddleware';
import type { LatLng, OrderStatus } from '../types';

const EMPTY_TRAIL: LatLng[] = [];

/** Human-friendly line for each order status, from the customer's point of view. */
const STATUS_TEXT: Record<OrderStatus, string> = {
  pending: 'Finding a driver near you…',
  assigned: 'Driver assigned — heading to the restaurant',
  picked_up: 'Order picked up — on the way',
  en_route: 'Your driver is on the way',
  delivered: 'Delivered — enjoy! 🎉',
  cancelled: 'Order cancelled',
};

export function CustomerScreen() {
  const dispatch = useAppDispatch();
  const connected = useAppSelector((s) => s.tracking.connected);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  const [createOrder, createState] = useCreateOrderMutation();

  // Initial / reconnect load + status changes (assigned, delivered …) via polling;
  // fast position updates arrive on the socket and are merged below.
  const { data: tracking } = useGetOrderTrackingQuery(orderId ?? '', {
    skip: !orderId,
    pollingInterval: 4000,
  });
  const liveSnapshot = useAppSelector((s) => (orderId ? s.tracking.byOrder[orderId] : undefined));
  const trail = useAppSelector((s) => (orderId ? s.tracking.trailByOrder[orderId] : undefined) ?? EMPTY_TRAIL);
  const snapshot = liveSnapshot ?? tracking?.snapshot ?? null;
  const order = tracking?.order;
  const status = order?.status;

  // Subscribe to the order room while an order is open.
  useEffect(() => {
    if (!orderId) return;
    dispatch(socketSubscribe({ orderId }));
    return () => {
      dispatch(socketUnsubscribe({ orderId }));
    };
  }, [dispatch, orderId]);

  const placeOrder = async (): Promise<void> => {
    setLocating(true);
    try {
      // Realistic: deliver to where the customer actually is. The restaurant is
      // placed a few hundred metres away so there is a believable pickup point.
      const dropoff = await getCurrentCoords();
      const restaurant = offsetPoint(dropoff, 500);
      const created = await createOrder({ restaurant, dropoff }).unwrap();
      setOrderId(created.id);
    } catch (err) {
      Alert.alert('Could not place order', String(err));
    } finally {
      setLocating(false);
    }
  };

  const reset = (): void => {
    if (orderId) {
      dispatch(socketUnsubscribe({ orderId }));
      dispatch(trackingCleared(orderId));
    }
    setOrderId(null);
  };

  const signOut = (): void => {
    reset();
    dispatch(socketDisconnect());
    dispatch(signedOut());
  };

  if (!orderId) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Hungry?</Text>
        <Text style={styles.subtitle}>
          Place an order and watch your driver come to you, live.
        </Text>
        <Pressable style={styles.button} onPress={placeOrder} disabled={locating || createState.isLoading}>
          <Text style={styles.buttonText}>
            {locating ? 'Finding you…' : createState.isLoading ? 'Placing…' : 'Place order here'}
          </Text>
        </Pressable>
        <Pressable onPress={signOut} style={styles.link}>
          <Text style={styles.linkText}>Sign out</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      {order ? (
        <TrackingMap order={order} snapshot={snapshot} trail={trail} />
      ) : (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      )}

      {status === 'delivered' ? (
        <View style={styles.banner}>
          <Text style={styles.deliveredText}>{STATUS_TEXT.delivered}</Text>
        </View>
      ) : snapshot ? (
        <EtaBanner snapshot={snapshot} />
      ) : (
        <View style={styles.banner}>
          <Text style={styles.waiting}>{status ? STATUS_TEXT[status] : 'Loading…'}</Text>
        </View>
      )}

      <View style={styles.footer}>
        <Text style={styles.statusLine}>{status ? STATUS_TEXT[status] : ''}</Text>
        <Text style={styles.conn}>{connected ? '● live' : '○ connecting…'}</Text>
      </View>

      {status === 'delivered' && (
        <Pressable style={[styles.button, styles.again]} onPress={reset}>
          <Text style={styles.buttonText}>Order again</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 16 },
  title: { fontSize: 30, fontWeight: '800' },
  subtitle: { fontSize: 15, color: '#666', textAlign: 'center' },
  button: { backgroundColor: '#16a34a', padding: 18, borderRadius: 14, alignItems: 'center', marginHorizontal: 12 },
  again: { marginBottom: 12 },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '700' },
  link: { marginTop: 8 },
  linkText: { color: '#2563eb', fontSize: 15 },
  banner: { padding: 16, backgroundColor: '#111', borderRadius: 12, margin: 12 },
  deliveredText: { color: '#fff', fontSize: 20, fontWeight: '700' },
  waiting: { color: '#bbb', fontSize: 15 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
  statusLine: { color: '#444', fontSize: 13, flex: 1 },
  conn: { color: '#666', fontSize: 13 },
});
