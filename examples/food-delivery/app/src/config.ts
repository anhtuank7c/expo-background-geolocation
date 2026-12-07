import { Platform } from 'react-native';

/**
 * Base URL of the tracking server. Android emulators reach the host machine at
 * 10.0.2.2, not localhost. Override with EXPO_PUBLIC_API_URL for a device on the
 * same network (e.g. http://192.168.1.x:4000).
 */
export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ??
  (Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000');
