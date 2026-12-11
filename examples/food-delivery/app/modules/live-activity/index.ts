import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

// iOS-only: the native module is autolinked only on Apple platforms, so on
// Android `requireOptionalNativeModule` returns null and every call no-ops.
const Native = Platform.OS === 'ios' ? requireOptionalNativeModule('LiveActivity') : null;

/** Whether Live Activities are available and enabled by the user (iOS 16.2+). */
export function isSupported(): boolean {
  try {
    return (Native?.isSupported() as boolean | undefined) ?? false;
  } catch {
    return false;
  }
}

/** Start a delivery Live Activity. Returns its id (to update/end), or null. */
export function start(
  orderTitle: string,
  status: string,
  etaSeconds: number,
  distanceText: string,
  moving: boolean,
): string | null {
  try {
    return (Native?.start(orderTitle, status, etaSeconds, distanceText, moving) as string | null) ?? null;
  } catch {
    return null;
  }
}

export async function update(
  id: string,
  status: string,
  etaSeconds: number,
  distanceText: string,
  moving: boolean,
): Promise<void> {
  try {
    await Native?.update(id, status, etaSeconds, distanceText, moving);
  } catch {
    // ignore — a stale id or a dismissed activity is not worth surfacing
  }
}

export async function end(id: string): Promise<void> {
  try {
    await Native?.end(id);
  } catch {
    // ignore
  }
}

export async function endAll(): Promise<void> {
  try {
    await Native?.endAll();
  } catch {
    // ignore
  }
}
