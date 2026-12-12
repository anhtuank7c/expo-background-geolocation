import { ConfigPlugin, withInfoPlist } from '@expo/config-plugins';

import type { BackgroundGeolocationPluginProps } from './index';

/**
 * iOS configuration.
 *
 * Two things here are load-bearing and easy to get wrong by hand:
 *
 *  1. `UIBackgroundModes: ["location"]` — without it,
 *     `allowsBackgroundLocationUpdates = true` raises at runtime, so the native
 *     layer checks for this key before setting the flag. No key, no background
 *     tracking.
 *  2. `NSLocationAlwaysAndWhenInUseUsageDescription` — without it iOS silently
 *     refuses to show the Always prompt at all, and the only symptom is that
 *     authorization never upgrades past WhenInUse.
 */
const withIos: ConfigPlugin<BackgroundGeolocationPluginProps> = (config, props) => {
  return withInfoPlist(config, (config) => {
    const plist = config.modResults;

    const modes = new Set<string>(Array.isArray(plist.UIBackgroundModes) ? plist.UIBackgroundModes : []);
    modes.add('location');
    // `fetch` is opt-in only. On iOS 18+ declaring a background-fetch/processing
    // mode is reported to destabilise `CLServiceSession(.always)` location
    // delivery — the modern tier's wake path — so it is NOT added by default.
    // `location` alone is what tracking requires. See `enableBackgroundFetch`.
    if (props.enableBackgroundFetch === true) {
      modes.add('fetch');
    } else {
      modes.delete('fetch');
    }
    plist.UIBackgroundModes = Array.from(modes);

    if (props.locationWhenInUsePermission !== undefined) {
      plist.NSLocationWhenInUseUsageDescription = props.locationWhenInUsePermission;
    } else if (!plist.NSLocationWhenInUseUsageDescription) {
      plist.NSLocationWhenInUseUsageDescription = 'This app uses your location to track your trips.';
    }

    if (props.locationAlwaysAndWhenInUsePermission !== undefined) {
      plist.NSLocationAlwaysAndWhenInUseUsageDescription = props.locationAlwaysAndWhenInUsePermission;
    } else if (!plist.NSLocationAlwaysAndWhenInUseUsageDescription) {
      plist.NSLocationAlwaysAndWhenInUseUsageDescription =
        'This app records your location in the background so trips are captured ' +
        'even when the app is closed.';
    }

    // Deprecated but still read by older iOS versions; harmless to include.
    if (!plist.NSLocationAlwaysUsageDescription) {
      plist.NSLocationAlwaysUsageDescription = plist.NSLocationAlwaysAndWhenInUseUsageDescription;
    }

    if (props.enableActivityRecognition !== false) {
      if (props.motionPermission !== undefined) {
        plist.NSMotionUsageDescription = props.motionPermission;
      } else if (!plist.NSMotionUsageDescription) {
        plist.NSMotionUsageDescription =
          'Motion data lets this app detect when you start and stop moving, ' + 'so it can save battery.';
      }
    }

    if (props.temporaryFullAccuracyPurposeKey && props.temporaryFullAccuracyPermission) {
      const existing = (plist.NSLocationTemporaryUsageDescriptionDictionary as Record<string, string>) ?? {};
      plist.NSLocationTemporaryUsageDescriptionDictionary = {
        ...existing,
        [props.temporaryFullAccuracyPurposeKey]: props.temporaryFullAccuracyPermission,
      };
    }

    return config;
  });
};

export default withIos;
