import { AndroidConfig, ConfigPlugin, withAndroidManifest } from '@expo/config-plugins';

import type { BackgroundGeolocationPluginProps } from './index';

const { getMainApplicationOrThrow } = AndroidConfig.Manifest;

/**
 * Android configuration.
 *
 * The library's own AndroidManifest already declares the service, the receivers
 * and the full permission set, and the manifest merger unions them into the
 * app. This plugin exists to *remove* what an app has opted out of — you cannot
 * un-declare a permission a dependency added without `tools:node="remove"` —
 * and to make the declarations visible in the generated project rather than
 * buried in a dependency.
 */
const withAndroid: ConfigPlugin<BackgroundGeolocationPluginProps> = (config, props) => {
  config = AndroidConfig.Permissions.withPermissions(config, buildPermissions(props));

  config = withAndroidManifest(config, (config) => {
    const manifest = config.modResults;
    const application = getMainApplicationOrThrow(manifest);

    // Opted-out permissions must be explicitly removed, or the merger keeps the
    // library's declaration and the app ships a permission it does not want.
    const removals: string[] = [];
    if (props.enableBackgroundLocation === false) {
      removals.push('android.permission.ACCESS_BACKGROUND_LOCATION');
    }
    if (props.enableActivityRecognition === false) {
      removals.push('android.permission.ACTIVITY_RECOGNITION');
    }
    if (props.enableStartOnBoot === false) {
      removals.push('android.permission.RECEIVE_BOOT_COMPLETED');
    }

    if (removals.length > 0) {
      manifest.manifest.$ = {
        ...manifest.manifest.$,
        'xmlns:tools': 'http://schemas.android.com/tools',
      };
      manifest.manifest['uses-permission'] = manifest.manifest['uses-permission'] ?? [];
      for (const name of removals) {
        // Drop any additive declaration first so the two do not conflict.
        manifest.manifest['uses-permission'] = manifest.manifest['uses-permission'].filter(
          (entry) => entry.$?.['android:name'] !== name,
        );
        manifest.manifest['uses-permission'].push({
          $: { 'android:name': name, 'tools:node': 'remove' },
        });
      }
    }

    // Surface the service in the app's own manifest. The merger would supply it
    // from the library anyway, but an explicit entry means `foregroundServiceType`
    // is visible to anyone auditing the project — and Play Console reviewers do
    // look for it.
    application.service = application.service ?? [];
    const serviceName = 'expo.modules.backgroundgeolocation.TrackingService';
    if (!application.service.some((s) => s.$?.['android:name'] === serviceName)) {
      application.service.push({
        $: {
          'android:name': serviceName,
          'android:exported': 'false',
          'android:foregroundServiceType': 'location',
          'android:stopWithTask': 'false',
        } as any,
      });
    }

    return config;
  });

  return config;
};

function buildPermissions(props: BackgroundGeolocationPluginProps): string[] {
  const permissions = [
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.FOREGROUND_SERVICE',
    // Required from Android 14 (API 34) for a `location`-type foreground
    // service; the service fails to start without it.
    'android.permission.FOREGROUND_SERVICE_LOCATION',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.WAKE_LOCK',
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
  ];

  if (props.enableBackgroundLocation !== false) {
    permissions.push('android.permission.ACCESS_BACKGROUND_LOCATION');
  }
  if (props.enableActivityRecognition !== false) {
    permissions.push('android.permission.ACTIVITY_RECOGNITION');
  }
  if (props.enableStartOnBoot !== false) {
    permissions.push('android.permission.RECEIVE_BOOT_COMPLETED');
  }
  // Opt-in and Play-sensitive: enables the one-tap exemption dialog. Not in the
  // library's base manifest, so it ships only when an app asks for it here.
  if (props.enableBatteryOptimizationExemption === true) {
    permissions.push('android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS');
  }

  return permissions;
}

export default withAndroid;
