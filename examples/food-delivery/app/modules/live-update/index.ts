import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

// Android-only: the native module is autolinked only on Android (Live Updates are
// an Android 16 / API 36 feature), so on iOS this returns null and every call
// no-ops. Unsupported below API 36 too — `isSupported()` reports that.
const Native = Platform.OS === 'android' ? requireOptionalNativeModule('LiveUpdate') : null;

/** Whether promoted Live Updates can be posted (Android 16+, notifications on). */
export function isSupported(): boolean {
  try {
    return (Native?.isSupported() as boolean | undefined) ?? false;
  } catch {
    return false;
  }
}

/** Post the delivery Live Update. Returns an id (for update/end), or null. */
export function start(
  orderTitle: string,
  status: string,
  etaSeconds: number,
  distanceText: string,
  moving: boolean,
  progress: number,
): string | null {
  try {
    return (
      (Native?.start(orderTitle, status, etaSeconds, distanceText, moving, progress) as string | null) ?? null
    );
  } catch {
    return null;
  }
}

export async function update(
  id: string,
  orderTitle: string,
  status: string,
  etaSeconds: number,
  distanceText: string,
  moving: boolean,
  progress: number,
): Promise<void> {
  try {
    await Native?.update(id, orderTitle, status, etaSeconds, distanceText, moving, progress);
  } catch {
    // ignore — a dismissed/stale update is not worth surfacing
  }
}

export async function end(id: string): Promise<void> {
  try {
    await Native?.end(id);
  } catch {
    // ignore
  }
}
