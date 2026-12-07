import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, StyleSheet } from 'react-native';
import { Provider } from 'react-redux';
import { store } from './src/store';
import { useAppSelector } from './src/store/hooks';
import { LoginScreen } from './src/screens/LoginScreen';
import { MapScreen } from './src/screens/MapScreen';

function Root(): React.JSX.Element {
  const signedIn = useAppSelector((s) => s.auth.token !== null);
  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="auto" />
      {signedIn ? <MapScreen /> : <LoginScreen />}
    </SafeAreaView>
  );
}

export default function App(): React.JSX.Element {
  return (
    <Provider store={store}>
      <Root />
    </Provider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
