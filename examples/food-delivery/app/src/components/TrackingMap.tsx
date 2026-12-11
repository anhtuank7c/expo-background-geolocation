import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Camera, Map as MapLibreMap, Marker } from '@maplibre/maplibre-react-native';
import type { LatLng, Order, TrackingSnapshot } from '../types';

/**
 * Free, no-API-key basemap: OpenFreeMap's hosted vector style, built from
 * OpenStreetMap data — no Google/Apple Maps key, no token, no rate limit. Same
 * choice as the Nearby example; see examples/nearby/app/README.md "Maps" for why
 * not OSM's raw tile server (it blocks MapLibre-Android's default User-Agent).
 * Self-host the style for production or heavy traffic.
 */
const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

const lngLat = (c: LatLng): [number, number] => [c.longitude, c.latitude];

/**
 * The customer's live map: restaurant, destination, and the driver's current
 * position. Memoised so unrelated store updates don't re-render the map; the
 * camera follows the driver as snapshots arrive. Renders OpenStreetMap tiles via
 * MapLibre, so it needs no maps API key on either platform.
 */
export const TrackingMap = memo(function TrackingMap({
  order,
  snapshot,
}: {
  order: Order;
  snapshot: TrackingSnapshot | null;
}) {
  const center = snapshot?.coords ?? order.dropoff;

  return (
    <MapLibreMap style={styles.map} mapStyle={MAP_STYLE_URL} compass={false}>
      <Camera center={lngLat(center)} zoom={13} />

      <Marker id="restaurant" lngLat={lngLat(order.restaurant)} anchor="bottom">
        <LabelledPin color="#f59e0b" label="Restaurant" />
      </Marker>

      <Marker id="dropoff" lngLat={lngLat(order.dropoff)} anchor="bottom">
        <LabelledPin color="#22c55e" label="Destination" />
      </Marker>

      {snapshot && (
        <Marker id="driver" lngLat={lngLat(snapshot.coords)} anchor="center">
          <View style={styles.driverWrap}>
            {/* Rotate a pointer by the driver's heading; falls back to a plain
                dot when heading is unknown. */}
            <View style={[styles.driverArrow, { transform: [{ rotate: `${snapshot.heading ?? 0}deg` }] }]} />
            <Text style={styles.label}>{snapshot.isMoving ? 'Driver · moving' : 'Driver · stopped'}</Text>
          </View>
        </Marker>
      )}
    </MapLibreMap>
  );
});

function LabelledPin({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.pinWrap}>
      <View style={[styles.pin, { backgroundColor: color }]} />
      <View style={styles.pinTip} />
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  map: { flex: 1 },
  pinWrap: { alignItems: 'center' },
  pin: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#fff',
  },
  pinTip: {
    width: 2,
    height: 6,
    backgroundColor: '#fff',
    marginTop: -1,
  },
  driverWrap: { alignItems: 'center' },
  driverArrow: {
    width: 0,
    height: 0,
    borderLeftWidth: 8,
    borderRightWidth: 8,
    borderBottomWidth: 16,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: '#2563eb',
  },
  label: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '600',
    color: '#111',
    backgroundColor: 'rgba(255,255,255,0.85)',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: 'hidden',
  },
});
