/**
 * The example app uses `expo-background-geolocation` from the source in the
 * parent folder (../src) and shares the parent's node_modules. Do not run
 * `npm install` inside example/: a second copy of react or react-native causes
 * hard-to-trace errors.
 */
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const root = path.resolve(__dirname, '..');
const config = getDefaultConfig(__dirname);

config.watchFolders = [root];
config.resolver.nodeModulesPaths = [path.resolve(root, 'node_modules')];
// expo-file-system is autolinked (native pod is in the build) but lives nested
// under expo/node_modules, so a bare import does not resolve against the shared
// root node_modules. Map it explicitly; the example uses it for session history.
config.resolver.extraNodeModules = {
  'expo-background-geolocation': root,
  'expo-file-system': path.resolve(root, 'node_modules/expo/node_modules/expo-file-system'),
};

module.exports = config;
