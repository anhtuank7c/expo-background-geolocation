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
config.resolver.extraNodeModules = { 'expo-background-geolocation': root };

module.exports = config;
