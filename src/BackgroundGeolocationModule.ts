import { NativeModule, requireNativeModule } from 'expo';

import type {
  Config,
  CurrentPositionRequest,
  Geofence,
  Location,
  ProviderState,
  Sensors,
  SQLQuery,
  State,
  WatchPositionRequest,
  BackgroundGeolocationEvents,
  AuthorizationStatus,
  AutoStartState,
  Permission,
} from './types';

/**
 * The native module. Extending NativeModule gives us addListener/removeListener
 * typed against our event map — no NativeEventEmitter, no addListener/
 * removeListeners stubs on the native side.
 */
declare class BackgroundGeolocationNativeModule extends NativeModule<BackgroundGeolocationEvents> {
  // Lifecycle
  ready(config: Config): Promise<State>;
  setConfig(config: Config): Promise<State>;
  reset(config?: Config): Promise<State>;
  getState(): Promise<State>;
  start(): Promise<State>;
  stop(): Promise<State>;
  startGeofences(): Promise<State>;

  // Motion
  changePace(isMoving: boolean): Promise<State>;

  // Simulation
  startSimulation(params: Record<string, unknown>): Promise<State>;
  stopSimulation(): Promise<State>;

  // Geolocation
  getCurrentPosition(options: CurrentPositionRequest): Promise<Location>;
  watchPosition(options: WatchPositionRequest): Promise<number>;
  stopWatchPosition(watchId: number): Promise<boolean>;

  // Odometer
  getOdometer(): Promise<number>;
  setOdometer(value: number): Promise<number>;

  // Geofencing
  addGeofence(geofence: Geofence): Promise<boolean>;
  addGeofences(geofences: Geofence[]): Promise<boolean>;
  removeGeofence(identifier: string): Promise<boolean>;
  removeGeofences(identifiers: string[]): Promise<boolean>;
  getGeofences(): Promise<Geofence[]>;
  getGeofence(identifier: string): Promise<Geofence | null>;
  geofenceExists(identifier: string): Promise<boolean>;

  // Persistence
  getLocations(query: SQLQuery): Promise<Location[]>;
  getCount(): Promise<number>;
  insertLocation(location: Partial<Location>): Promise<string>;
  destroyLocation(uuid: string): Promise<boolean>;
  destroyLocations(): Promise<boolean>;
  sync(): Promise<Location[]>;

  // Permissions / device
  requestPermission(permission: Permission | null): Promise<AuthorizationStatus>;
  requestTemporaryFullAccuracy(purpose: string): Promise<number>;
  getProviderState(): Promise<ProviderState>;
  getSensors(): Promise<Sensors>;
  isPowerSaveMode(): Promise<boolean>;
  isIgnoringBatteryOptimizations(): Promise<boolean>;
  isAutoStartEnabled(): Promise<AutoStartState>;
  requestIgnoreBatteryOptimizations(): Promise<boolean>;
  openSettings(target: 'application' | 'location' | 'batteryOptimization' | 'autostart'): Promise<boolean>;

  // Headless
  finishHeadlessTask(taskId: number): Promise<boolean>;
}

export default requireNativeModule<BackgroundGeolocationNativeModule>('BackgroundGeolocation');
