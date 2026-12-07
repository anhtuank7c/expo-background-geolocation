// Wire types mirrored from the server's domain. Kept small and explicit rather
// than shared through a package, so the example stays a two-folder read.

export type SharingMode = 'live' | 'ghost';

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface User {
  id: string;
  handle: string;
  name: string;
  color: string;
  sharing: SharingMode;
}

export interface Presence {
  userId: string;
  coords: LatLng | null;
  battery: number | null;
  isMoving: boolean;
  sharing: SharingMode;
  lastSeenAt: string;
}

/** The realtime presence payload — presence plus the friend's identity. */
export interface PresenceUpdate extends Presence {
  name: string;
  color: string;
}

export interface FriendWithPresence {
  user: User;
  presence: Presence | null;
}

export interface IncomingRequest {
  id: string;
  createdAt: string;
  from: User;
}

export interface Place {
  id: string;
  userId: string;
  name: string;
  center: LatLng;
  radiusMetres: number;
}

export type PlaceAction = 'arrive' | 'leave';

export interface PlaceEvent {
  userId: string;
  name: string;
  placeId: string;
  placeName: string;
  action: PlaceAction;
  at: string;
}

export interface NearbyFriend {
  userId: string;
  distanceMetres: number;
}

export interface AuthResponse {
  token: string;
  user: User;
}
