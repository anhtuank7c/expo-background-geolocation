import { memo, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import MapView, { Marker, type Region } from 'react-native-maps';
import type { PresenceUpdate } from '../types';

// A neutral default view (generic San Francisco) when no friend is live yet.
const DEFAULT_REGION: Region = {
  latitude: 37.7749,
  longitude: -122.4194,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08,
};

/**
 * The friend map: one colored marker per friend who is live and has a position.
 * Memoised so unrelated store updates don't re-render it; the markers key off
 * friend id so a single presence update only moves that pin.
 */
export const FriendsMap = memo(function FriendsMap({ friends }: { friends: PresenceUpdate[] }) {
  const located = useMemo(() => friends.filter((f) => f.coords !== null), [friends]);

  const region = useMemo<Region>(() => {
    const first = located[0];
    if (!first?.coords) return DEFAULT_REGION;
    return { ...DEFAULT_REGION, latitude: first.coords.latitude, longitude: first.coords.longitude };
  }, [located]);

  return (
    <MapView style={styles.map} initialRegion={region}>
      {located.map((f) => (
        <Marker
          key={f.userId}
          coordinate={f.coords!}
          title={f.name}
          description={f.isMoving ? 'On the move' : 'Stopped'}
          pinColor={f.color}
        />
      ))}
    </MapView>
  );
});

const styles = StyleSheet.create({
  map: { flex: 1 },
});
