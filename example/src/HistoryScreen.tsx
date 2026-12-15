import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { formatDuration } from './geo';
import type { SessionSummary } from './sessionHistory';

/** Full-screen list of recorded hikes. Tap a row to open its detail map. */
export function HistoryScreen({
  sessions,
  onBack,
  onSelect,
}: {
  sessions: SessionSummary[];
  onBack: () => void;
  onSelect: (id: string) => void;
}) {
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable style={styles.back} onPress={onBack} hitSlop={12}>
          <Text style={styles.backText}>‹ Back</Text>
        </Pressable>
        <Text style={styles.title}>History ({sessions.length})</Text>
        <View style={styles.back} />
      </View>

      {sessions.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>No sessions yet</Text>
          <Text style={styles.emptySub}>Record a hike (Start then Stop) to see it here.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {sessions.map((s) => (
            <Pressable key={s.id} style={styles.row} onPress={() => onSelect(s.id)}>
              <View style={styles.rowTop}>
                <Text style={styles.rowLabel}>{s.label}</Text>
                <Text style={styles.rowChevron}>›</Text>
              </View>
              <View style={styles.rowStats}>
                <Stat value={`${s.distanceKm}`} unit="km" />
                <Stat value={formatDuration(s.durationMs)} unit="" />
                <Stat value={`${s.fixCount}`} unit="fix" />
                <Stat value={s.avgAccuracyM != null ? `±${s.avgAccuracyM}` : '-'} unit="m" />
              </View>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function Stat({ value, unit }: { value: string; unit: string }) {
  return (
    <Text style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      {unit ? <Text style={styles.statUnit}> {unit}</Text> : null}
    </Text>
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
  back: { minWidth: 60 },
  backText: { color: '#f97316', fontSize: 16, fontWeight: '600' },
  title: { color: '#f9fafb', fontSize: 17, fontWeight: '800' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptyText: { color: '#e5e7eb', fontSize: 16, fontWeight: '700' },
  emptySub: { color: '#6b7280', fontSize: 13, marginTop: 6 },
  list: { padding: 12, gap: 10 },
  row: { backgroundColor: '#1f2937', borderRadius: 10, padding: 14 },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowLabel: { color: '#f9fafb', fontSize: 15, fontWeight: '700' },
  rowChevron: { color: '#6b7280', fontSize: 20, fontWeight: '700' },
  rowStats: { flexDirection: 'row', gap: 16, marginTop: 8 },
  stat: { color: '#9ca3af' },
  statValue: { color: '#e5e7eb', fontSize: 15, fontWeight: '700' },
  statUnit: { color: '#6b7280', fontSize: 12 },
});
