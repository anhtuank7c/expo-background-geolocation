import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SessionMap } from './SessionMap';
import { formatDuration, type LatLng } from './geo';
import type { SessionDetail } from './sessionHistory';

/** One hike: the recorded track on a map, plus its statistics. */
export function SessionDetailScreen({ detail, onBack }: { detail: SessionDetail; onBack: () => void }) {
  const { summary, points } = detail;

  const track = useMemo<LatLng[]>(
    () =>
      points
        .filter((p) => p.coords && (p.coords.latitude !== 0 || p.coords.longitude !== 0))
        .map((p) => ({ latitude: p.coords.latitude, longitude: p.coords.longitude })),
    [points],
  );

  const activityRows = Object.entries(summary.activity).sort((a, b) => b[1] - a[1]);
  const eventRows = Object.entries(summary.events).sort((a, b) => b[1] - a[1]);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.back} onPress={onBack}>
          ‹ Back
        </Text>
        <Text style={styles.title} numberOfLines={1}>
          {summary.label}
        </Text>
        <View style={{ minWidth: 60 }} />
      </View>

      <View style={styles.mapWrap}>
        <SessionMap points={track} />
      </View>

      <ScrollView style={styles.stats} contentContainerStyle={styles.statsContent}>
        <View style={styles.grid}>
          <Metric value={`${summary.distanceKm}`} unit="km" label="Distance" />
          <Metric value={formatDuration(summary.durationMs)} unit="" label="Duration" />
          <Metric value={`${summary.fixCount}`} unit="" label="Fixes" />
          <Metric
            value={summary.avgAccuracyM != null ? `±${summary.avgAccuracyM}` : '-'}
            unit="m"
            label="Avg accuracy"
          />
          <Metric value={`${summary.rowCount}`} unit="" label="Rows total" />
          <Metric value={`${track.length}`} unit="" label="Track points" />
        </View>

        {activityRows.length > 0 && (
          <View style={styles.breakdown}>
            <Text style={styles.breakdownTitle}>Activity</Text>
            {activityRows.map(([k, v]) => (
              <Text key={k} style={styles.breakdownRow}>
                {k}
                <Text style={styles.breakdownVal}> {v}</Text>
              </Text>
            ))}
          </View>
        )}

        <View style={styles.breakdown}>
          <Text style={styles.breakdownTitle}>Rows by type</Text>
          {eventRows.map(([k, v]) => (
            <Text key={k} style={styles.breakdownRow}>
              {k}
              <Text style={styles.breakdownVal}> {v}</Text>
            </Text>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function Metric({ value, unit, label }: { value: string; unit: string; label: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricValue}>
        {value}
        {unit ? <Text style={styles.metricUnit}> {unit}</Text> : null}
      </Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0f14' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 54,
    paddingBottom: 12,
    paddingHorizontal: 14,
    backgroundColor: '#111827',
  },
  back: { color: '#f97316', fontSize: 16, fontWeight: '600', minWidth: 60 },
  title: { color: '#f9fafb', fontSize: 16, fontWeight: '800', flex: 1, textAlign: 'center' },
  mapWrap: { height: '45%' },
  stats: { flex: 1 },
  statsContent: { padding: 14, paddingBottom: 40 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  metric: { width: '33.33%', paddingVertical: 8 },
  metricValue: { color: '#f9fafb', fontSize: 20, fontWeight: '800' },
  metricUnit: { color: '#9ca3af', fontSize: 12, fontWeight: '600' },
  metricLabel: { color: '#6b7280', fontSize: 11, marginTop: 2 },
  breakdown: { marginTop: 16 },
  breakdownTitle: {
    color: '#6b7280',
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 6,
  },
  breakdownRow: { color: '#9ca3af', fontSize: 13, paddingVertical: 2 },
  breakdownVal: { color: '#e5e7eb', fontWeight: '700' },
});
