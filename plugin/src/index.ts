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
}

const pkg = { name: 'expo-background-geolocation', version: '0.1.0' };

const withBackgroundGeolocation: ConfigPlugin<BackgroundGeolocationPluginProps | void> = (
  config,
  props
) => {
  const options: BackgroundGeolocationPluginProps = props || {};
  return withPlugins(config, [
    [withAndroid, options],
    [withIos, options],
  ]);
};

export default createRunOncePlugin(withBackgroundGeolocation, pkg.name, pkg.version);
