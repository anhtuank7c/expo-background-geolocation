import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLoginMutation } from '../store/api';
import { useAppDispatch } from '../store/hooks';
import { signedIn } from '../store/authSlice';

/**
 * Demo sign-in: a handle and a display name. A new handle is provisioned; an
 * existing one signs back in. Try two devices (or simulators) with different
 * handles, friend them, and watch each other move.
 */
export function LoginScreen(): React.JSX.Element {
  const [handle, setHandle] = useState('');
  const [name, setName] = useState('');
  const [login, { isLoading, error }] = useLoginMutation();
  const dispatch = useAppDispatch();

  const submit = async (): Promise<void> => {
    if (!handle.trim() || !name.trim()) return;
    const result = await login({ handle: handle.trim(), name: name.trim() }).unwrap();
    dispatch(signedIn({ token: result.token, user: result.user }));
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Nearby</Text>
      <Text style={styles.subtitle}>Share your location with friends, all day.</Text>

      <TextInput
        style={styles.input}
        placeholder="handle (e.g. alice)"
        autoCapitalize="none"
        autoCorrect={false}
        value={handle}
        onChangeText={setHandle}
      />
      <TextInput
        style={styles.input}
        placeholder="your name"
        value={name}
        onChangeText={setName}
      />

      <Pressable style={styles.button} onPress={submit} disabled={isLoading}>
        {isLoading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Sign in</Text>}
      </Pressable>
      {error ? <Text style={styles.error}>Could not sign in. Is the server running?</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontSize: 40, fontWeight: '800', textAlign: 'center' },
  subtitle: { fontSize: 15, color: '#666', textAlign: 'center', marginBottom: 20 },
  input: { borderWidth: 1, borderColor: '#ddd', borderRadius: 10, padding: 14, fontSize: 16 },
  button: { backgroundColor: '#3b82f6', borderRadius: 10, padding: 16, alignItems: 'center', marginTop: 8 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  error: { color: '#ef4444', textAlign: 'center' },
});
