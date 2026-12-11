// Metro config for an Expo app that consumes the library from source.
//
// `expo-background-geolocation` is installed with `file:../../..`, which npm
// turns into a symlink to the repo root — and the repo root has its OWN
// node_modules (react, react-native, expo-modules-core, …). Without help, Metro
// follows the symlink and resolves a SECOND copy of those singletons from the
// repo root. Two copies of react / react-native / expo-modules-core crash at
// startup with "TypeError: property is not writable" (the New Architecture
// registers native globals twice).
//
// Fix: force every shared singleton to resolve from THIS app's node_modules, and
// watch the repo root so Metro can read the linked library's source.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, '../../..');

const config = getDefaultConfig(projectRoot);

// Let Metro read files under the symlinked library (the repo root).
config.watchFolders = [repoRoot];

// Packages that must be a single instance in the bundle.
const SINGLETONS = new Set([
  'react',
  'react-dom',
  'react-native',
  'scheduler',
  'expo',
  'expo-modules-core',
  '@babel/runtime',
  'react-redux',
  '@reduxjs/toolkit',
  'redux',
  'immer',
  'reselect',
]);

const packageOf = (moduleName) =>
  moduleName.startsWith('@')
    ? moduleName.split('/').slice(0, 2).join('/')
    : moduleName.split('/')[0];

const defaultResolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (SINGLETONS.has(packageOf(moduleName))) {
    // Resolve as if the import came from the app root, so it always lands in the
    // app's own node_modules — subpaths (react/jsx-runtime, …) included.
    return context.resolveRequest(
      { ...context, originModulePath: path.join(projectRoot, 'index.ts') },
      moduleName,
      platform,
    );
  }
  return (defaultResolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
