import { maskForViewers, type PlaceEvent, type PresenceUpdate } from '../../domain/entities';

/** Wire shapes for the Socket.IO events (Dates as ISO strings). */
export interface PresenceUpdateWire {
  userId: string;
  name: string;
  color: string;
  coords: { latitude: number; longitude: number } | null;
  battery: number | null;
  isMoving: boolean;
  sharing: 'live' | 'ghost';
  lastSeenAt: string;
}

export interface PlaceEventWire {
  userId: string;
  name: string;
  placeId: string;
  placeName: string;
  action: 'arrive' | 'leave';
  at: string;
}

export const toPresenceWire = (update: PresenceUpdate): PresenceUpdateWire => {
  const u = maskForViewers(update); // ghost users never emit coordinates
  return {
    userId: u.userId,
    name: u.name,
    color: u.color,
    coords: u.coords ? { latitude: u.coords.latitude, longitude: u.coords.longitude } : null,
    battery: u.battery,
    isMoving: u.isMoving,
    sharing: u.sharing,
    lastSeenAt: u.lastSeenAt.toISOString(),
  };
};

export const toPlaceWire = (e: PlaceEvent): PlaceEventWire => ({
  userId: e.userId,
  name: e.name,
  placeId: e.placeId,
  placeName: e.placeName,
  action: e.action,
  at: e.at.toISOString(),
});
