import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Camera, GeoJSONSource, Layer, Map as MapLibreMap, Marker } from '@maplibre/maplibre-react-native';
import { boundsOf, lngLat, type LatLng } from './geo';

const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const MAX_TRAIL_POINTS = 1500;

/** Renders a recorded track: an orange polyline with start (green) and end
 *  (red) markers, framed to the track's bounds. Shared by the detail screen. */
export function SessionMap({ points }: { points: LatLng[] }) {
  const line = useMemo(() => {
    if (points.length <= MAX_TRAIL_POINTS) return points;
    const step = Math.ceil(points.length / MAX_TRAIL_POINTS);
    const thinned = points.filter((_, i) => i % step === 0);
    const last = points[points.length - 1];
    if (thinned[thinned.length - 1] !== last) thinned.push(last);
    return thinned;
  }, [points]);

  const bounds = useMemo(() => boundsOf(points), [points]);

  const routeFeature = useMemo<GeoJSON.Feature | null>(() => {
    if (line.length < 2) return null;
    return {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: line.map(lngLat) },
    };
  }, [line]);

  if (!bounds || points.length === 0) {
    return (
      <View style={[styles.map, styles.empty]}>
        <Text style={styles.emptyText}>No track points recorded</Text>
      </View>
    );
  }

  const start = points[0];
  const end = points[points.length - 1];

  return (
    <MapLibreMap style={styles.map} mapStyle={MAP_STYLE_URL} compass>
      <Camera bounds={bounds} padding={{ top: 56, bottom: 56, left: 40, right: 40 }} duration={0} />
      {routeFeature && (
        <GeoJSONSource id="session-route" data={routeFeature}>
          <Layer
            id="session-route-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': '#f97316', 'line-width': 4 }}
          />
        </GeoJSONSource>
      )}
      <Marker id="start" lngLat={lngLat(start)} anchor="center">
        <View style={[styles.endDot, { backgroundColor: '#22c55e' }]} />
      </Marker>
      <Marker id="end" lngLat={lngLat(end)} anchor="center">
        <View style={[styles.endDot, { backgroundColor: '#ef4444' }]} />
      </Marker>
    </MapLibreMap>
  );
}

const styles = StyleSheet.create({
  map: { flex: 1 },
  empty: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#111827' },
  emptyText: { color: '#9ca3af', fontSize: 14 },
  endDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: '#ffffff' },
});
