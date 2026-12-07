import { describe, expect, it } from 'vitest';
import { IngestLocationBatch } from '../src/application/use-cases/ingest-location-batch';
import type {
  LocationFix,
  Place,
  Presence,
  PresenceUpdate,
  PlaceEvent,
  User,
} from '../src/domain/entities';
import type {
  LocationHistoryRepository,
  PlaceRepository,
  PresenceBroadcaster,
  PresenceStore,
  UserRepository,
} from '../src/domain/ports';

function makeFix(over: Partial<LocationFix> = {}): LocationFix {
  return {
    userId: 'alice',
    uuid: 'u-1',
    coords: { latitude: 37.7749, longitude: -122.4194 },
    accuracy: 5,
    speed: 1.4,
    heading: 90,
    battery: 0.8,
    isMoving: true,
    event: null,
    geofenceId: null,
    geofenceAction: null,
    recordedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...over,
  };
}

interface Harness {
  useCase: IngestLocationBatch;
  inserted: LocationFix[][];
  recorded: Presence[];
  presenceUpdates: PresenceUpdate[];
  placeEvents: PlaceEvent[];
}

function harness(user: User, place?: Place): Harness {
  const inserted: LocationFix[][] = [];
  const recorded: Presence[] = [];
  const presenceUpdates: PresenceUpdate[] = [];
  const placeEvents: PlaceEvent[] = [];

  const users: UserRepository = {
    findById: async (id) => (id === user.id ? user : null),
    findByHandle: async () => null,
    findManyByIds: async () => [],
    create: async () => {},
    setSharing: async () => {},
  };
  const history: LocationHistoryRepository = {
    insertBatch: async (fixes) => {
      inserted.push(fixes);
    },
  };
  const presence: PresenceStore = {
    record: async (p) => {
      recorded.push(p);
    },
    get: async () => null,
    getMany: async () => [],
    nearby: async () => [],
  };
  const places: PlaceRepository = {
    create: async () => {},
    listByUser: async () => [],
    findById: async (id) => (place && place.id === id ? place : null),
    delete: async () => {},
  };
  const broadcaster: PresenceBroadcaster = {
    publishPresence: (u) => presenceUpdates.push(u),
    publishPlaceEvent: (e) => placeEvents.push(e),
    notifyRequest: () => {},
  };

  const useCase = new IngestLocationBatch(users, history, presence, places, broadcaster);
  return { useCase, inserted, recorded, presenceUpdates, placeEvents };
}

const liveUser: User = {
  id: 'alice',
  handle: 'alice',
  name: 'Alice',
  color: '#f00',
  sharing: 'live',
};
const ghostUser: User = { ...liveUser, sharing: 'ghost' };

describe('IngestLocationBatch', () => {
  it('persists, records presence from the newest fix, and broadcasts it (live)', async () => {
    const { useCase, inserted, recorded, presenceUpdates } = harness(liveUser);
    const older = makeFix({ uuid: 'u-1', recordedAt: new Date('2026-01-01T00:00:00Z') });
    const newer = makeFix({
      uuid: 'u-2',
      recordedAt: new Date('2026-01-01T00:00:10Z'),
      coords: { latitude: 37.78, longitude: -122.41 },
    });

    const result = await useCase.execute('alice', [older, newer]);

    expect(result.accepted).toBe(2);
    expect(inserted[0]).toHaveLength(2);
    expect(recorded[0]?.coords).toEqual({ latitude: 37.78, longitude: -122.41 });
    expect(presenceUpdates[0]?.sharing).toBe('live');
    expect(presenceUpdates[0]?.name).toBe('Alice');
  });

  it('stores the true position but suppresses place events in ghost mode', async () => {
    const place: Place = {
      id: 'p1',
      userId: 'alice',
      name: 'Home',
      center: { latitude: 37.78, longitude: -122.41 },
      radiusMetres: 100,
    };
    const { useCase, recorded, presenceUpdates, placeEvents } = harness(ghostUser, place);

    await useCase.execute('alice', [
      makeFix({ event: 'geofence', geofenceId: 'p1', geofenceAction: 'ENTER' }),
    ]);

    // The row keeps the real position (so resuming to live restores it); hiding
    // from friends is the serializer's job, tested separately.
    expect(recorded[0]?.coords).not.toBeNull();
    expect(recorded[0]?.sharing).toBe('ghost');
    expect(presenceUpdates[0]?.sharing).toBe('ghost');
    expect(placeEvents).toHaveLength(0); // ghost reveals no place crossings
  });

  it('turns a geofence ENTER into an arrive place event (live)', async () => {
    const place: Place = {
      id: 'p1',
      userId: 'alice',
      name: 'Home',
      center: { latitude: 37.78, longitude: -122.41 },
      radiusMetres: 100,
    };
    const { useCase, placeEvents } = harness(liveUser, place);

    await useCase.execute('alice', [
      makeFix({ event: 'geofence', geofenceId: 'p1', geofenceAction: 'ENTER' }),
    ]);

    expect(placeEvents).toHaveLength(1);
    expect(placeEvents[0]).toMatchObject({ placeName: 'Home', action: 'arrive', name: 'Alice' });
  });

  it("ignores a geofence event for someone else's place", async () => {
    const othersPlace: Place = {
      id: 'p1',
      userId: 'bob',
      name: 'Bob Home',
      center: { latitude: 0, longitude: 0 },
      radiusMetres: 100,
    };
    const { useCase, placeEvents } = harness(liveUser, othersPlace);

    await useCase.execute('alice', [
      makeFix({ event: 'geofence', geofenceId: 'p1', geofenceAction: 'ENTER' }),
    ]);

    expect(placeEvents).toHaveLength(0);
  });
});
