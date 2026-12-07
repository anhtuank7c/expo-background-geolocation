import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { TrackingSnapshot } from '../types';

function formatEta(seconds: number): string {
  if (seconds <= 0) return 'arriving';
  const mins = Math.round(seconds / 60);
  return mins <= 1 ? '~1 min' : `~${mins} min`;
}

function formatDistance(metres: number): string {
  return metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${metres} m`;
}

/** Compact ETA/distance banner. Memoised: re-renders only when the snapshot changes. */
export const EtaBanner = memo(function EtaBanner({
  snapshot,
}: {
  snapshot: TrackingSnapshot | null;
}) {
  if (!snapshot) {
    return (
      <View style={styles.banner}>
        <Text style={styles.waiting}>Waiting for the driver to start moving…</Text>
      </View>
    );
  }
  return (
    <View style={styles.banner}>
      <Text style={styles.eta}>{formatEta(snapshot.etaSeconds)}</Text>
      <Text style={styles.sub}>
        {formatDistance(snapshot.remainingMetres)} away · {snapshot.isMoving ? 'on the move' : 'stopped'}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  banner: { padding: 16, backgroundColor: '#111', borderRadius: 12, margin: 12 },
  eta: { color: '#fff', fontSize: 28, fontWeight: '700' },
  sub: { color: '#bbb', fontSize: 14, marginTop: 4 },
  waiting: { color: '#bbb', fontSize: 15 },
});
