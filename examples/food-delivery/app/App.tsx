import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, StyleSheet, View } from 'react-native';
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
  safe: { flex: 1, backgroundColor: '#fff' },
  body: { flex: 1 },
});
