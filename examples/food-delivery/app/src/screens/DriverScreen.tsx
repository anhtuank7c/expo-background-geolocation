import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { EtaBanner } from '../components/EtaBanner';
import { TrackingMap } from '../components/TrackingMap';
import { haversineMetres } from '../geo';
import {
  getCurrentCoords,
  startDriverSimulation,
  startDriverTracking,
  stopDriverSimulation,
  stopDriverTracking,
} from '../services/geolocation';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import {
  parseGpx,
  SIMULATION_SPEED_PRESETS,
  type SimulationMode,
} from 'expo-background-geolocation';
import { DEMO_ROUTES, deliveryLegRoute, type DemoRoute } from '../routes';
import {
  beginDeliveryActivity,
  endDeliveryActivity,
  refreshDeliveryActivity,
} from '../services/liveActivity';
import { signedOut } from '../store/authSlice';
import {
  useAcceptOrderMutation,
  useActiveOrderQuery,
  useAvailableOrdersQuery,
  useGetOrderTrackingQuery,
  useUpdateStatusMutation,
} from '../store/api';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { trackingCleared } from '../store/trackingSlice';
import { socketDisconnect, socketSubscribe, socketUnsubscribe } from '../store/socketMiddleware';
import type { LatLng, Order, OrderStatus } from '../types';

const EMPTY_TRAIL: LatLng[] = [];

/** The next lifecycle step a driver can trigger, and its button label. */
const NEXT_STEP: Partial<Record<OrderStatus, { status: OrderStatus; label: string }>> = {
  assigned: { status: 'picked_up', label: 'Picked up the food' },
  picked_up: { status: 'en_route', label: 'Start delivery' },
  en_route: { status: 'delivered', label: 'Mark delivered' },
};

function metresLabel(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

export function DriverScreen() {
  const dispatch = useAppDispatch();
  const { token, name } = useAppSelector((s) => s.auth);
  const connected = useAppSelector((s) => s.tracking.connected);

  const [online, setOnline] = useState(false);
  const [busy, setBusy] = useState(false);
  // Non-null while the current session is a simulated route rather than real GPS.
  const [simulating, setSimulating] = useState<DemoRoute | null>(null);
  const [mode, setMode] = useState<SimulationMode>('motorbike');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [here, setHere] = useState<LatLng | null>(null);

  // Recover an in-progress delivery after a reload / cold start.
  const { data: active } = useActiveOrderQuery(undefined, { pollingInterval: online ? 0 : 5000 });
  useEffect(() => {
    if (active?.order && !activeId) setActiveId(active.order.id);
  }, [active, activeId]);

  // Dispatch feed — only polled while online and free.
  const { data: available, isFetching: loadingList } = useAvailableOrdersQuery(undefined, {
    skip: !online || activeId !== null,
    pollingInterval: 4000,
  });

  // The active order's status + a fallback snapshot; live positions come on the socket.
  const { data: tracking } = useGetOrderTrackingQuery(activeId ?? '', {
    skip: !activeId,
    pollingInterval: 4000,
  });
  const liveSnapshot = useAppSelector((s) => (activeId ? s.tracking.byOrder[activeId] : undefined));
  const trail = useAppSelector((s) => (activeId ? s.tracking.trailByOrder[activeId] : undefined) ?? EMPTY_TRAIL);
  const snapshot = liveSnapshot ?? tracking?.snapshot ?? null;
  const order = tracking?.order;
  const status = order?.status;

  const [acceptOrder, acceptState] = useAcceptOrderMutation();
  const [updateStatus, updateState] = useUpdateStatusMutation();

  // Watch our own order room (allowed for the assigned driver) so the map shows
  // the live route — the same snapshots the customer sees, round-tripped through
  // the server from our own uploads.
  useEffect(() => {
    if (!activeId) return;
    dispatch(socketSubscribe({ orderId: activeId }));
    return () => {
      dispatch(socketUnsubscribe({ orderId: activeId }));
    };
  }, [dispatch, activeId]);

  // Drive the iOS Live Activity (Dynamic Island / Lock Screen) off the active
  // delivery: start it once the order is live, then push ETA/distance/status as
  // the driver moves. No-op on Android / unsupported iOS.
  useEffect(() => {
    if (!activeId || !order || !status || status === 'delivered' || status === 'cancelled') return;
    beginDeliveryActivity(order.id, status, snapshot);
    refreshDeliveryActivity(status, snapshot);
  }, [activeId, order, status, snapshot]);

  const goOnline = useCallback(async (): Promise<void> => {
    if (!token) return;
    setBusy(true);
    try {
      await startDriverTracking(token);
      setOnline(true);
      void getCurrentCoords()
        .then(setHere)
        .catch(() => undefined);
    } catch (err) {
      Alert.alert('Tracking error', String(err));
    } finally {
      setBusy(false);
    }
  }, [token]);

  const goOffline = useCallback(async (): Promise<void> => {
    setBusy(true);
    try {
      if (simulating) await stopDriverSimulation();
      else await stopDriverTracking();
      endDeliveryActivity();
      setOnline(false);
      setSimulating(null);
    } finally {
      setBusy(false);
    }
  }, [simulating]);

  // Start (or switch to) a simulated route. Goes "online" via replayed GPS, so
  // the dispatch feed, uploads and customer map all behave as for real movement.
  const startSim = useCallback(
    async (route: DemoRoute, opts: { useRecordedTime?: boolean } = {}): Promise<void> => {
      if (!token) return;
      setBusy(true);
      try {
        await startDriverSimulation(token, route.points, {
          loop: route.loop ?? false,
          speed: SIMULATION_SPEED_PRESETS[mode],
          useRecordedTime: opts.useRecordedTime ?? false,
        });
        setSimulating(route);
        setOnline(true);
        setHere(route.points[0] ?? null);
      } catch (err) {
        Alert.alert('Simulation error', String(err));
      } finally {
        setBusy(false);
      }
    },
    [token, mode],
  );

  // Pick a .gpx off the device and simulate it. The library bundles no routes;
  // the user brings their own recorded track (parseGpx turns it into points).
  const loadGpx = useCallback(async (): Promise<void> => {
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      const text = await FileSystem.readAsStringAsync(asset.uri);
      const points = parseGpx(text);
      if (points.length < 2) {
        Alert.alert('GPX', 'No usable track points found in that file.');
        return;
      }
      const route: DemoRoute = { id: 'gpx', name: `GPX: ${asset.name}`, points, loop: false };
      // If the track has <time> tags, let the user pick its recorded pace or the
      // chosen travel mode's constant speed.
      if (points.some((p) => p.timestamp !== undefined)) {
        Alert.alert('This track has timings', 'Replay at which speed?', [
          { text: 'Recorded pace', onPress: () => startSim(route, { useRecordedTime: true }) },
          { text: `${mode} speed`, onPress: () => startSim(route) },
          { text: 'Cancel', style: 'cancel' },
        ]);
        return;
      }
      await startSim(route);
    } catch (err) {
      Alert.alert('GPX error', String(err));
    }
  }, [startSim, mode]);

  const accept = async (id: string): Promise<void> => {
    try {
      await acceptOrder(id).unwrap();
      setActiveId(id);
    } catch (err) {
      Alert.alert('Could not accept', String(err));
    }
  };

  const advance = async (): Promise<void> => {
    if (!activeId || !status) return;
    const next = NEXT_STEP[status];
    if (!next) return;
    try {
      await updateStatus({ orderId: activeId, status: next.status }).unwrap();
      if (next.status === 'delivered') {
        endDeliveryActivity();
        dispatch(socketUnsubscribe({ orderId: activeId }));
        dispatch(trackingCleared(activeId));
        setActiveId(null); // free for the next order; stay online
      }
    } catch (err) {
      Alert.alert('Could not update', String(err));
    }
  };

  const signOut = (): void => {
    void stopDriverTracking();
    dispatch(socketDisconnect());
    dispatch(signedOut());
  };

  // --- Active delivery: the live map + status controls -----------------------
  if (activeId && order) {
    const next = status ? NEXT_STEP[status] : undefined;
    return (
      <View style={styles.flex}>
        <TrackingMap order={order} snapshot={snapshot} trail={trail} />
        {snapshot ? (
          <EtaBanner snapshot={snapshot} />
        ) : (
          <View style={styles.banner}>
            <Text style={styles.waiting}>Start walking — the route appears as you move.</Text>
          </View>
        )}
        <View style={styles.footer}>
          <Text style={styles.statusLine}>Order {status}</Text>
          <Text style={styles.conn}>{connected ? '● live' : '○ connecting…'}</Text>
        </View>
        {next && (
          <Pressable
            style={[styles.button, styles.go]}
            onPress={advance}
            disabled={updateState.isLoading}
          >
            <Text style={styles.buttonText}>{next.label}</Text>
          </Pressable>
        )}
        <Pressable
          onPress={() =>
            simulating ? goOffline() : startSim(deliveryLegRoute(order.restaurant, order.dropoff))
          }
          style={styles.link}
          disabled={busy}
        >
          <Text style={styles.linkText}>
            {simulating ? 'Stop simulation' : 'Simulate this delivery'}
          </Text>
        </Pressable>
      </View>
    );
  }

  // --- Online & free: the dispatch feed --------------------------------------
  if (online) {
    return (
      <View style={styles.listContainer}>
        <View style={styles.headerRow}>
          <View>
            <View style={styles.statusDotRow}>
              <View style={[styles.statusDot, styles.on]} />
              <Text style={styles.status}>Online — ready for orders</Text>
            </View>
            <Text style={styles.subtle}>Hi {name}. Accept an order, then walk it to the pin.</Text>
            {simulating && <Text style={styles.simBadge}>Simulating: {simulating.name}</Text>}
          </View>
          <Pressable onPress={goOffline} disabled={busy}>
            <Text style={styles.linkText}>Go offline</Text>
          </Pressable>
        </View>

        <Text style={styles.sectionTitle}>Available orders</Text>
        <FlatList
          data={available?.orders ?? []}
          keyExtractor={(o) => o.id}
          refreshing={loadingList}
          ListEmptyComponent={
            <Text style={styles.empty}>
              {loadingList ? 'Looking for orders…' : 'No orders waiting. Place one from the customer app.'}
            </Text>
          }
          renderItem={({ item }) => <OrderCard order={item} here={here} onAccept={accept} busy={acceptState.isLoading} />}
          contentContainerStyle={styles.listContent}
        />
        <Pressable onPress={signOut} style={styles.link}>
          <Text style={styles.linkText}>Sign out</Text>
        </Pressable>
      </View>
    );
  }

  // --- Offline landing -------------------------------------------------------
  return (
    <View style={styles.center}>
      <Text style={styles.hello}>Hi {name}</Text>
      <View style={[styles.statusDot, styles.off]} />
      <Text style={styles.status}>Offline</Text>
      <Text style={styles.subtle}>Go online to start sharing your location and pick up orders.</Text>
      <Pressable style={[styles.button, styles.go]} onPress={goOnline} disabled={busy}>
        <Text style={styles.buttonText}>{busy ? 'Starting…' : 'Go online'}</Text>
      </Pressable>
      <SimulatePanel
        routes={DEMO_ROUTES}
        active={simulating}
        busy={busy}
        mode={mode}
        onMode={setMode}
        onPick={startSim}
        onStop={goOffline}
        onLoadGpx={loadGpx}
      />
      <Pressable onPress={signOut} style={styles.link}>
        <Text style={styles.linkText}>Sign out</Text>
      </Pressable>
    </View>
  );
}

function OrderCard({
  order,
  here,
  onAccept,
  busy,
}: {
  order: Order;
  here: LatLng | null;
  onAccept: (id: string) => void;
  busy: boolean;
}) {
  const toPickup = here ? haversineMetres(here, order.restaurant) : null;
  const legMetres = haversineMetres(order.restaurant, order.dropoff);
  return (
    <View style={styles.card}>
      <View style={styles.cardBody}>
        <Text style={styles.cardTitle}>New delivery</Text>
        <Text style={styles.cardSub}>
          {toPickup != null ? `${metresLabel(toPickup)} to pickup · ` : ''}
          {metresLabel(legMetres)} trip
        </Text>
      </View>
      <Pressable style={[styles.accept, busy && styles.acceptBusy]} onPress={() => onAccept(order.id)} disabled={busy}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Accept</Text>}
      </Pressable>
    </View>
  );
}

/**
 * Route picker for the GPS simulator. Lists routes as buttons; tapping one
 * replays it as simulated location through the library. The active route is
 * highlighted, and tapping it (or "Stop") ends the simulation.
 */
const MODES: SimulationMode[] = ['walk', 'cycle', 'motorbike', 'car', 'horse'];

function SimulatePanel({
  routes,
  active,
  busy,
  mode,
  onMode,
  onPick,
  onStop,
  onLoadGpx,
}: {
  routes: DemoRoute[];
  active: DemoRoute | null;
  busy: boolean;
  mode: SimulationMode;
  onMode: (m: SimulationMode) => void;
  onPick: (route: DemoRoute) => void;
  onStop: () => void;
  onLoadGpx: () => void;
}) {
  const gpxActive = active?.id === 'gpx';
  return (
    <View style={styles.simPanel}>
      <Text style={styles.simTitle}>Simulate a route (no walking needed)</Text>
      <View style={styles.simModes}>
        {MODES.map((m) => (
          <Pressable
            key={m}
            style={[styles.simChip, m === mode && styles.simChipActive]}
            onPress={() => onMode(m)}
            disabled={busy || active !== null}
          >
            <Text style={[styles.simChipText, m === mode && styles.simChipTextActive]}>{m}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable
        style={[styles.simRow, gpxActive && styles.simRowActive]}
        onPress={() => (gpxActive ? onStop() : onLoadGpx())}
        disabled={busy}
      >
        <Text style={[styles.simRowText, gpxActive && styles.simRowTextActive]}>
          {gpxActive ? active?.name : 'Load a GPX file…'}
        </Text>
        <Text style={[styles.simRowText, gpxActive && styles.simRowTextActive]}>
          {gpxActive ? 'Stop' : 'Open'}
        </Text>
      </Pressable>
      {routes.map((route) => {
        const isActive = active?.id === route.id;
        return (
          <Pressable
            key={route.id}
            style={[styles.simRow, isActive && styles.simRowActive]}
            onPress={() => (isActive ? onStop() : onPick(route))}
            disabled={busy}
          >
            <Text style={[styles.simRowText, isActive && styles.simRowTextActive]}>
              {route.name}
            </Text>
            <Text style={[styles.simRowText, isActive && styles.simRowTextActive]}>
              {isActive ? 'Stop' : 'Play'}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 12 },
  listContainer: { flex: 1, padding: 16, gap: 8 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  statusDotRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hello: { fontSize: 28, fontWeight: '800' },
  subtle: { fontSize: 14, color: '#666', marginTop: 4, maxWidth: 260 },
  statusDot: { width: 12, height: 12, borderRadius: 6 },
  on: { backgroundColor: '#16a34a' },
  off: { backgroundColor: '#9ca3af', marginTop: 12 },
  status: { fontSize: 16, fontWeight: '700' },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: '#888', marginTop: 12, textTransform: 'uppercase' },
  listContent: { gap: 10, paddingVertical: 8, flexGrow: 1 },
  empty: { color: '#888', textAlign: 'center', marginTop: 40 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f3f4f6',
    borderRadius: 14,
    padding: 16,
  },
  cardBody: { flex: 1 },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  cardSub: { fontSize: 14, color: '#555', marginTop: 2 },
  accept: { backgroundColor: '#2563eb', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 10, minWidth: 92, alignItems: 'center' },
  acceptBusy: { opacity: 0.7 },
  button: { padding: 18, borderRadius: 14, alignItems: 'center', margin: 12 },
  go: { backgroundColor: '#2563eb' },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '700' },
  link: { alignItems: 'center', marginTop: 8 },
  linkText: { color: '#2563eb', fontSize: 15, fontWeight: '600' },
  banner: { padding: 16, backgroundColor: '#111', borderRadius: 12, margin: 12 },
  waiting: { color: '#bbb', fontSize: 15 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
  statusLine: { color: '#444', fontSize: 13, flex: 1, textTransform: 'capitalize' },
  conn: { color: '#666', fontSize: 13 },
  simPanel: { width: '100%', gap: 8, marginTop: 20, paddingHorizontal: 12 },
  simTitle: { fontSize: 12, fontWeight: '700', color: '#888', textTransform: 'uppercase' },
  simRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#f3f4f6',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  simRowActive: { backgroundColor: '#15803d' },
  simRowText: { fontSize: 15, fontWeight: '600', color: '#333' },
  simRowTextActive: { color: '#fff' },
  simModes: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  simChip: {
    backgroundColor: '#e5e7eb',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  simChipActive: { backgroundColor: '#2563eb' },
  simChipText: { fontSize: 13, fontWeight: '600', color: '#444', textTransform: 'capitalize' },
  simChipTextActive: { color: '#fff' },
  simBadge: { fontSize: 13, color: '#15803d', fontWeight: '700', marginTop: 2 },
});
