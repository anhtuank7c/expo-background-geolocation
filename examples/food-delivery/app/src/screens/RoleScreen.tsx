import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuthCustomerMutation, useAuthDriverMutation } from '../store/api';
import { useAppDispatch } from '../store/hooks';
import { signedIn } from '../store/authSlice';
import { socketConnect } from '../store/socketMiddleware';

/** Entry screen: pick a role. Demo login provisions the account and returns a JWT. */
export function RoleScreen() {
  const dispatch = useAppDispatch();
  const [authDriver, driverState] = useAuthDriverMutation();
  const [authCustomer, customerState] = useAuthCustomerMutation();
  const [error, setError] = useState<string | null>(null);

  const asDriver = async (): Promise<void> => {
    try {
      const res = await authDriver({ name: 'Alex Rider', vehicle: 'Motorbike' }).unwrap();
      dispatch(
        signedIn({ role: 'driver', token: res.token, userId: res.profile.id, name: res.profile.name }),
      );
      dispatch(socketConnect({ token: res.token }));
    } catch {
      setError('Could not reach the server. Is it running?');
    }
  };

  const asCustomer = async (): Promise<void> => {
    try {
      const res = await authCustomer({ name: 'Sam Diner' }).unwrap();
      dispatch(
        signedIn({ role: 'customer', token: res.token, userId: res.profile.id, name: res.profile.name }),
      );
      dispatch(socketConnect({ token: res.token }));
    } catch {
      setError('Could not reach the server. Is it running?');
    }
  };

  const busy = driverState.isLoading || customerState.isLoading;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Food Delivery</Text>
      <Text style={styles.subtitle}>Live driver tracking, powered by expo-background-geolocation</Text>

      {busy ? (
        <ActivityIndicator size="large" />
      ) : (
        <>
          <Pressable style={[styles.button, styles.driver]} onPress={asDriver}>
            <Text style={styles.buttonText}>I’m the driver</Text>
          </Pressable>
          <Pressable style={[styles.button, styles.customer]} onPress={asCustomer}>
            <Text style={styles.buttonText}>I’m the customer</Text>
          </Pressable>
        </>
      )}
      {error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, gap: 16 },
  title: { fontSize: 34, fontWeight: '800', textAlign: 'center' },
  subtitle: { fontSize: 15, color: '#666', textAlign: 'center', marginBottom: 24 },
  button: { padding: 18, borderRadius: 14, alignItems: 'center' },
  driver: { backgroundColor: '#2563eb' },
  customer: { backgroundColor: '#16a34a' },
  buttonText: { color: '#fff', fontSize: 18, fontWeight: '700' },
  error: { color: '#dc2626', textAlign: 'center', marginTop: 12 },
});
