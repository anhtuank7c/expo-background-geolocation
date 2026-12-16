import { StatusBar } from 'expo-status-bar';
import { Platform, SafeAreaView, StatusBar as RNStatusBar, StyleSheet, View } from 'react-native';
import { Provider } from 'react-redux';
import { SessionBar } from './src/components/SessionBar';
import { CustomerScreen } from './src/screens/CustomerScreen';
import { DriverScreen } from './src/screens/DriverScreen';
import { RoleScreen } from './src/screens/RoleScreen';
import { useAppSelector } from './src/store/hooks';
import { store } from './src/store';

function Root() {
  const role = useAppSelector((s) => s.auth.role);
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="auto" />
      <SessionBar />
      <View style={styles.body}>
        {role === 'driver' ? <DriverScreen /> : role === 'customer' ? <CustomerScreen /> : <RoleScreen />}
      </View>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <Provider store={store}>
      <Root />
    </Provider>
  );
}

const styles = StyleSheet.create({
  // RN's SafeAreaView only insets on iOS; on Android it is a plain View, so the
  // status bar would overlap the SessionBar (hiding "Switch role"). Pad the top
  // by the Android status-bar height to keep the bar fully visible.
  safe: {
    flex: 1,
    backgroundColor: '#fff',
    paddingTop: Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 0) : 0,
  },
  body: { flex: 1 },
});
