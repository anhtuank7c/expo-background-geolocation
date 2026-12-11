import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Camera,
  Map as MapLibreMap,
  Marker,
  UserLocation,
  type StyleSpecification,
} from '@maplibre/maplibre-react-native';
import type { PresenceUpdate } from '../types';

// Generic San Francisco, as [longitude, latitude] (MapLibre order), used until a
// friend is located or the user's own position is tracked.
const SF: [number, number] = [-122.4194, 37.7749];

/**
 * Free, no-API-key basemap: OpenStreetMap raster tiles rendered by MapLibre.
 * Works identically on Android and iOS with no Google/Apple Maps key.
 *
 * NOTE: OSM's public tile server is fine for a demo but has a usage policy
 * (https://operations.osmfoundation.org/policies/tiles/) — no heavy or bulk use.
 * A production app should point `tiles` at its own tile source or a provider.
 */
const OSM_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://a.tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
};

/**
 * The friend map: one colored dot per friend who is live and has a position,
 * plus the current user's own location puck. Memoised so unrelated store updates
 * don't re-render it. When a friend is located the camera centers on them;
 * otherwise it follows the user so you always see where you are.
 */
export const FriendsMap = memo(function FriendsMap({ friends }: { friends: PresenceUpdate[] }) {
  const located = useMemo(() => friends.filter((f) => f.coords !== null), [friends]);
  const hasFriend = located.length > 0;

  const center = useMemo<[number, number]>(() => {
    const c = located[0]?.coords;
    return c ? [c.longitude, c.latitude] : SF;
  }, [located]);

  return (
    <MapLibreMap style={styles.map} mapStyle={OSM_STYLE} compass={false}>
      {/* Center on a located friend when there is one; otherwise follow the
          user so their own position is always on screen. */}
      <Camera
        zoom={hasFriend ? 13 : 14}
        center={hasFriend ? center : undefined}
        trackUserLocation={hasFriend ? undefined : 'default'}
      />
      <UserLocation />
      {located.map((f) => (
        <Marker
          key={f.userId}
          id={`friend-${f.userId}`}
          lngLat={[f.coords!.longitude, f.coords!.latitude]}
          anchor="bottom"
        >
          <View style={styles.pinWrap}>
            <View style={[styles.pin, { backgroundColor: f.color }]} />
            <View style={styles.pinTip} />
          </View>
        </Marker>
      ))}
    </MapLibreMap>
  );
});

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
});
