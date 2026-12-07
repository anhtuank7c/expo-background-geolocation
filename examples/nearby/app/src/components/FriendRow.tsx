import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Presence, User } from '../types';

function sinceLabel(iso: string): string {
  const secs = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (secs < 60) return 'just now';
  if (secs < 3600) return `${Math.round(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.round(secs / 3600)}h ago`;
  return `${Math.round(secs / 86400)}d ago`;
}

function status(presence: Presence | null): string {
  if (!presence) return 'no location yet';
  if (presence.sharing === 'ghost') return `paused · ${sinceLabel(presence.lastSeenAt)}`;
  const parts = [presence.isMoving ? 'moving' : 'stopped', sinceLabel(presence.lastSeenAt)];
  if (presence.battery !== null) parts.push(`${Math.round(presence.battery * 100)}%`);
  return parts.join(' · ');
}

/** One friend in the list: a colored dot, name, and a compact presence line. */
export const FriendRow = memo(function FriendRow({
  user,
  presence,
}: {
  user: User;
  presence: Presence | null;
}) {
  return (
    <View style={styles.row}>
      <View style={[styles.dot, { backgroundColor: user.color }]} />
      <View style={styles.text}>
        <Text style={styles.name}>{user.name}</Text>
        <Text style={styles.status}>{status(presence)}</Text>
      </View>
      <Text style={styles.handle}>@{user.handle}</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  dot: { width: 14, height: 14, borderRadius: 7, marginRight: 12 },
  text: { flex: 1 },
  name: { fontSize: 16, fontWeight: '600' },
  status: { fontSize: 13, color: '#666', marginTop: 2 },
  handle: { fontSize: 13, color: '#999' },
});
