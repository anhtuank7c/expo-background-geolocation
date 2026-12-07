import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import BackgroundGeolocation from 'expo-background-geolocation';
import { FriendRow } from '../components/FriendRow';
import { FriendsMap } from '../components/FriendsMap';
import {
  useAcceptRequestMutation,
  useCreatePlaceMutation,
  useGetFriendsQuery,
  useGetPlacesQuery,
  useGetRequestsQuery,
  useSendRequestMutation,
  useSetSharingMutation,
} from '../store/api';
import { sharingChanged, signedOut } from '../store/authSlice';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { presenceCleared } from '../store/presenceSlice';
import { socketConnect, socketDisconnect, socketResync } from '../store/socketMiddleware';
import { startSharing, stopSharing, syncPlaceGeofences } from '../services/geolocation';

export function MapScreen(): React.JSX.Element {
  const dispatch = useAppDispatch();
  const user = useAppSelector((s) => s.auth.user);
  const token = useAppSelector((s) => s.auth.token);
  const connected = useAppSelector((s) => s.presence.connected);
  const byUser = useAppSelector((s) => s.presence.byUser);
  const placeFeed = useAppSelector((s) => s.presence.placeFeed);

  const { data: friendsData } = useGetFriendsQuery();
  const { data: requestsData } = useGetRequestsQuery();
  const { data: placesData } = useGetPlacesQuery();
  const [sendRequest] = useSendRequestMutation();
  const [acceptRequest] = useAcceptRequestMutation();
  const [setSharing] = useSetSharingMutation();
  const [createPlace, { isLoading: creatingPlace }] = useCreatePlaceMutation();

  const [friendHandle, setFriendHandle] = useState('');
  const [placeName, setPlaceName] = useState('');

  // One socket + tracking session for the whole signed-in session.
  useEffect(() => {
    if (!token) return;
    dispatch(socketConnect({ token }));
    startSharing(token).catch(() => {
      /* native module unavailable (e.g. web) — socket still works */
    });
    return () => {
      dispatch(socketDisconnect());
      stopSharing().catch(() => {});
    };
  }, [token, dispatch]);

  // Mirror places onto the device as geofences whenever they change.
  const places = placesData?.places;
  useEffect(() => {
    if (places) syncPlaceGeofences(places).catch(() => {});
  }, [places]);

  const livePresences = useMemo(() => Object.values(byUser), [byUser]);

  if (!user) return <View />;

  const toggleGhost = async (live: boolean): Promise<void> => {
    const mode = live ? 'live' : 'ghost';
    dispatch(sharingChanged(mode));
    try {
      await setSharing({ mode }).unwrap();
    } catch {
      dispatch(sharingChanged(live ? 'ghost' : 'live')); // revert on failure
    }
  };

  const onSendRequest = async (): Promise<void> => {
    const handle = friendHandle.trim();
    if (!handle) return;
    try {
      await sendRequest({ handle }).unwrap();
      setFriendHandle('');
      Alert.alert('Request sent', `Waiting for @${handle} to accept.`);
    } catch {
      Alert.alert('Could not send request', 'Check the handle and try again.');
    }
  };

  const onAccept = async (id: string): Promise<void> => {
    await acceptRequest({ id }).unwrap();
    dispatch(socketResync()); // join the new friend's room right away
  };

  const onAddPlace = async (): Promise<void> => {
    const name = placeName.trim();
    if (!name) return;
    try {
      const pos = await BackgroundGeolocation.getCurrentPosition({ samples: 1 });
      await createPlace({
        name,
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        radiusMetres: 150,
      }).unwrap();
      setPlaceName('');
    } catch {
      Alert.alert('Could not add place', 'A current location is required.');
    }
  };

  const signOut = (): void => {
    dispatch(socketDisconnect());
    stopSharing().catch(() => {});
    dispatch(presenceCleared());
    dispatch(signedOut());
  };

  const friends = friendsData?.friends ?? [];
  const requests = requestsData?.requests ?? [];
  const live = user.sharing === 'live';

  return (
    <View style={styles.container}>
      <View style={styles.mapWrap}>
        <FriendsMap friends={livePresences} />
      </View>

      <ScrollView style={styles.panel} contentContainerStyle={styles.panelContent}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.hello}>Hi, {user.name}</Text>
            <Text style={styles.sub}>
              {connected ? '● connected' : '○ connecting…'} · @{user.handle}
            </Text>
          </View>
          <Pressable onPress={signOut}>
            <Text style={styles.signOut}>Sign out</Text>
          </Pressable>
        </View>

        <View style={styles.card}>
          <View style={styles.toggleRow}>
            <View>
              <Text style={styles.cardTitle}>{live ? 'Sharing live' : 'Ghost mode'}</Text>
              <Text style={styles.sub}>
                {live ? 'Friends can see where you are' : 'Your location is hidden'}
              </Text>
            </View>
            <Switch value={live} onValueChange={toggleGhost} />
          </View>
        </View>

        <Text style={styles.section}>Friends ({friends.length})</Text>
        {friends.length === 0 ? (
          <Text style={styles.empty}>No friends yet — add someone by handle below.</Text>
        ) : (
          friends.map((f) => (
            <FriendRow key={f.user.id} user={f.user} presence={byUser[f.user.id] ?? f.presence} />
          ))
        )}

        <View style={styles.addRow}>
          <TextInput
            style={styles.input}
            placeholder="add friend by handle"
            autoCapitalize="none"
            autoCorrect={false}
            value={friendHandle}
            onChangeText={setFriendHandle}
          />
          <Pressable style={styles.smallButton} onPress={onSendRequest}>
            <Text style={styles.smallButtonText}>Add</Text>
          </Pressable>
        </View>

        {requests.length > 0 && (
          <>
            <Text style={styles.section}>Requests ({requests.length})</Text>
            {requests.map((r) => (
              <View key={r.id} style={styles.requestRow}>
                <Text style={styles.name}>
                  {r.from.name} <Text style={styles.sub}>@{r.from.handle}</Text>
                </Text>
                <Pressable style={styles.smallButton} onPress={() => onAccept(r.id)}>
                  <Text style={styles.smallButtonText}>Accept</Text>
                </Pressable>
              </View>
            ))}
          </>
        )}

        <Text style={styles.section}>Places</Text>
        {(placesData?.places ?? []).map((p) => (
          <Text key={p.id} style={styles.place}>
            📍 {p.name}
          </Text>
        ))}
        <View style={styles.addRow}>
          <TextInput
            style={styles.input}
            placeholder="name a place at your current location"
            value={placeName}
            onChangeText={setPlaceName}
          />
          <Pressable style={styles.smallButton} onPress={onAddPlace} disabled={creatingPlace}>
            {creatingPlace ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.smallButtonText}>Save</Text>
            )}
          </Pressable>
        </View>

        {placeFeed.length > 0 && (
          <>
            <Text style={styles.section}>Recent</Text>
            {placeFeed.map((e, i) => (
              <Text key={`${e.placeId}-${e.at}-${i}`} style={styles.feed}>
                {e.name} {e.action === 'arrive' ? 'arrived at' : 'left'} {e.placeName}
              </Text>
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  mapWrap: { height: '42%' },
  panel: { flex: 1, backgroundColor: '#fff' },
  panelContent: { padding: 16, paddingBottom: 48 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  hello: { fontSize: 22, fontWeight: '800' },
  sub: { fontSize: 13, color: '#888' },
  signOut: { color: '#ef4444', fontWeight: '600' },
  card: { backgroundColor: '#f6f7f9', borderRadius: 12, padding: 14, marginTop: 14 },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  section: { fontSize: 13, fontWeight: '700', color: '#999', marginTop: 22, textTransform: 'uppercase' },
  empty: { color: '#888', marginTop: 8 },
  name: { fontSize: 16, fontWeight: '600' },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  input: { flex: 1, borderWidth: 1, borderColor: '#ddd', borderRadius: 10, padding: 12, fontSize: 15 },
  smallButton: {
    backgroundColor: '#3b82f6',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minWidth: 64,
    alignItems: 'center',
  },
  smallButtonText: { color: '#fff', fontWeight: '700' },
  requestRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  place: { fontSize: 15, marginTop: 8 },
  feed: { fontSize: 14, color: '#444', marginTop: 6 },
});
