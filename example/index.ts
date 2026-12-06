import { registerRootComponent } from 'expo';

// Registered at module scope, before the component tree, so it is present if the
// OS loads the JS bundle into a headless context on Android.
import './headlessTask';
import App from './App';

registerRootComponent(App);
