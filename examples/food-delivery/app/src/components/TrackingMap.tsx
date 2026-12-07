import { memo } from 'react';
import { StyleSheet } from 'react-native';
import MapView, { Marker, type Region } from 'react-native-maps';
import type { Order, TrackingSnapshot } from '../types';

function regionFor(order: Order, snapshot: TrackingSnapshot | null): Region {
  const center = snapshot?.coords ?? order.dropoff;
  return {
    latitude: center.latitude,
    longitude: center.longitude,
    latitudeDelta: 0.03,
    longitudeDelta: 0.03,
  };
}

/**
 * The customer's live map: restaurant, destination, and the driver's current
 * position. Memoised so unrelated store updates don't re-render the map; it
 * follows the driver via the `region` prop as snapshots arrive.
 */
export const TrackingMap = memo(function TrackingMap({
  order,
  snapshot,
}: {
  order: Order;
  snapshot: TrackingSnapshot | null;
}) {
  return (
    <MapView style={styles.map} region={regionFor(order, snapshot)}>
      <Marker coordinate={order.restaurant} title="Restaurant" pinColor="orange" />
      <Marker coordinate={order.dropoff} title="Destination" pinColor="green" />
      {snapshot && (
        <Marker
          coordinate={snapshot.coords}
          title="Driver"
          description={snapshot.isMoving ? 'On the move' : 'Stopped'}
          rotation={snapshot.heading ?? 0}
          flat
        />
      )}
    </MapView>
  );
});

const styles = StyleSheet.create({
  map: { flex: 1 },
});
