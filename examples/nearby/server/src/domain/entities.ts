import type { LatLng } from './coordinates';

/** `live` shares precise location with friends; `ghost` pauses it (friends see "paused"). */
export type SharingMode = 'live' | 'ghost';

export interface User {
  readonly id: string;
  readonly handle: string;
  readonly name: string;
  /** A display colour for the demo UI (friend dots on the map). */
  readonly color: string;
  readonly sharing: SharingMode;
}

export type FriendshipStatus = 'pending' | 'accepted';

/**
 * A directed friendship row: `requester` asked, `addressee` accepts. One
 * accepted row makes the pair mutual friends (both may see each other).
 */
export interface Friendship {
  readonly id: string;
  readonly requesterId: string;
  readonly addresseeId: string;
  readonly status: FriendshipStatus;
  readonly createdAt: Date;
}

/** An incoming request, resolved to the sender, for the requests screen. */
export interface IncomingRequest {
  readonly id: string;
  readonly from: User;
  readonly createdAt: Date;
}

export type GeofenceAction = 'ENTER' | 'EXIT';

/**
 * One location sample uploaded by the library. Carries the geofence crossing
 * when the fix is a geofence event (`event === 'geofence'`), which the server
 * turns into a friend-facing place event.
 */
export interface LocationFix {
  readonly userId: string;
  readonly uuid: string | null;
  readonly coords: LatLng;
  readonly accuracy: number | null;
  readonly speed: number | null;
  readonly heading: number | null;
  readonly battery: number | null;
  readonly isMoving: boolean;
  readonly event: string | null;
  readonly geofenceId: string | null;
  readonly geofenceAction: GeofenceAction | null;
  readonly recordedAt: Date;
}

/** A user's current state — the thing friends actually watch. */
export interface Presence {
  readonly userId: string;
  /** null while the user is in ghost mode (sharing paused). */
  readonly coords: LatLng | null;
  readonly battery: number | null;
  readonly isMoving: boolean;
  readonly sharing: SharingMode;
  readonly lastSeenAt: Date;
}

/** Presence plus the identity a friend's UI needs — the realtime payload. */
export interface PresenceUpdate extends Presence {
  readonly name: string;
  readonly color: string;
}

/**
 * Viewer-facing masking: a friend never sees the coordinates of someone in ghost
 * mode, even though the server stores the true position (so the user can resume
 * to their last-known point). The single place privacy is enforced on the way
 * out — apply it at every viewer boundary.
 */
export function maskForViewers<T extends { sharing: SharingMode; coords: LatLng | null }>(p: T): T {
  return p.sharing === 'ghost' && p.coords !== null ? { ...p, coords: null } : p;
}

/** A user-defined place (Home, Work, …), monitored as a geofence on the device. */
export interface Place {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly center: LatLng;
  readonly radiusMetres: number;
}

export type PlaceAction = 'arrive' | 'leave';

/** "Alice arrived at Home" — broadcast to the user's friends. */
export interface PlaceEvent {
  readonly userId: string;
  readonly name: string;
  readonly placeId: string;
  readonly placeName: string;
  readonly action: PlaceAction;
  readonly at: Date;
}
