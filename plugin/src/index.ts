import { ConfigPlugin, createRunOncePlugin, withPlugins } from '@expo/config-plugins';

import withAndroid from './withAndroid';
import withIos from './withIos';

export interface BackgroundGeolocationPluginProps {
  /**
   * iOS: NSLocationAlwaysAndWhenInUseUsageDescription. Apple rejects apps whose
   * justification is vague, so there is no sensible default — say what the app
   * actually does with background location.
   */
  locationAlwaysAndWhenInUsePermission?: string;
  /** iOS: NSLocationWhenInUseUsageDescription. */
  locationWhenInUsePermission?: string;
  /** iOS: NSMotionUsageDescription. Needed for activity-based stop detection. */
  motionPermission?: string;
  /**
   * iOS: purpose key for `requestTemporaryFullAccuracy`. Written into
   * NSLocationTemporaryUsageDescriptionDictionary under this key.
   */
  temporaryFullAccuracyPurposeKey?: string;
  temporaryFullAccuracyPermission?: string;

  /**
   * Set false to leave ACCESS_BACKGROUND_LOCATION out of the Android manifest.
   *
   * Worth understanding before you disable it: without this permission Android
   * refuses to *create* a location foreground service while the app is in the
   * background, which is exactly the stationary-exit wake-up path. Tracking
   * then only works while the app is in the foreground.
   */
  enableBackgroundLocation?: boolean;

  /**
   * Set false to drop ACTIVITY_RECOGNITION. Stop detection then relies on the
   * stationary geofence alone, which reacts more slowly.
   */
  enableActivityRecognition?: boolean;

  /** Set false to drop RECEIVE_BOOT_COMPLETED and the boot receiver. */
  enableStartOnBoot?: boolean;

  /**
   * Android: set true to declare `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, which
   * lets `requestIgnoreBatteryOptimizations()` show the **one-tap** system dialog
   * instead of sending the user into the battery-optimization settings list.
   *
   * On Doze-aggressive OEMs (Xiaomi, Oppo, Vivo, Huawei) the exemption is what
   * keeps the stationary wake-up path alive, so this is worth enabling — but
   * Google Play treats the permission as sensitive and requires a Permissions
   * Declaration justifying it (a persistent, user-initiated background feature
   * such as continuous location qualifies). Left out by default for that reason;
   * without it the flow still works via the settings list, just not one-tap.
   */
  enableBatteryOptimizationExemption?: boolean;

  /**
   * iOS: set true to add the `fetch` UIBackgroundMode (opportunistic upload-queue
   * flushes via BGAppRefresh).
   *
   * Off by default, and deliberately so: on iOS 18+ there are credible reports
   * that declaring a background-fetch/processing mode destabilises
   * `CLServiceSession(.always)` location delivery — the modern tier's core wake
   * path. The `location` background mode alone is what tracking needs; `fetch`
   * only helps an app that wants the OS to wake it for *upload* independently of
   * location. Enable it only if you need that and have re-measured background
   * location delivery after turning it on.
   */
  enableBackgroundFetch?: boolean;

  // TODO(http-sync-optout): add `enableHttpSync?: boolean` (default true). When
  // false, drop the built-in uploader's declared surface for apps that only ever
  // bring their own transport (drain the queue in JS). Android: omit INTERNET and
  // ACCESS_NETWORK_STATE from buildPermissions(). iOS: force the `fetch`
  // UIBackgroundMode off regardless of enableBackgroundFetch (false wins). The
  // native uploader stays compiled in but is already a no-op without `url`, so
  // this trims only what the app declares, not behaviour. Scoped in
  // docs/roadmap.md (Milestone 6, Tier A); a true binary compile-out is Tier B,
  // deferred. See docs/architecture.md "Core vs optional: the queue is the contract".
}

const pkg = { name: 'expo-background-geolocation', version: '0.1.0' };

const withBackgroundGeolocation: ConfigPlugin<BackgroundGeolocationPluginProps | void> = (config, props) => {
  const options: BackgroundGeolocationPluginProps = props || {};
  return withPlugins(config, [
    [withAndroid, options],
    [withIos, options],
  ]);
};

export default createRunOncePlugin(withBackgroundGeolocation, pkg.name, pkg.version);
