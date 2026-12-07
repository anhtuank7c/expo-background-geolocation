/* eslint-disable no-console */
/**
 * End-to-end demo without a phone. Creates two friends (Alice and Bob), has Bob
 * watch Alice over Socket.IO, then streams Alice's location batches to the
 * ingest endpoint exactly as expo-background-geolocation would — so you can see
 * presence fan out, a place (geofence) event fire, and ghost mode take effect.
 *
 * Coordinates are generic San Francisco points — demo data only.
 *
 *   docker compose up -d --build        # from examples/nearby
 *   cd server && npm install && npm run simulate
 */
import { randomUUID } from 'node:crypto';
import { io, type Socket } from 'socket.io-client';

const BASE = process.env.NEARBY_URL ?? 'http://localhost:4100';
const API = `${BASE}/api/v1`;

// A short walk around downtown San Francisco (generic demo coordinates).
const ROUTE: [number, number][] = [
  [37.7749, -122.4194],
  [37.7753, -122.4188],
  [37.7758, -122.4182],
  [37.7762, -122.4175],
  [37.7767, -122.4169],
  [37.7771, -122.4162],
  [37.7776, -122.4156],
];

interface AuthResponse {
  token: string;
  user: { id: string; handle: string; name: string; color: string };
}

async function api<T>(path: string, token: string | null, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  if (!res.ok)
    throw new Error(`${init.method ?? 'GET'} ${path} → ${res.status} ${await res.text()}`);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

const login = (handle: string, name: string): Promise<AuthResponse> =>
  api<AuthResponse>('/auth/login', null, {
    method: 'POST',
    body: JSON.stringify({ handle, name }),
  });

function batch(
  token: string,
  fixes: Array<Record<string, unknown>>,
): Promise<{ accepted: number; queued: boolean }> {
  // The library posts { "location": [ ... ] } under httpRootProperty.
  return api('/tracking/batch', token, {
    method: 'POST',
    body: JSON.stringify({ location: fixes }),
  });
}

const fix = (
  lat: number,
  lng: number,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  uuid: randomUUID(),
  timestamp: new Date().toISOString(),
  coords: { latitude: lat, longitude: lng, accuracy: 5, speed: 1.4, heading: 90 },
  battery: { level: 0.82, isCharging: false },
  isMoving: true,
  ...extra,
});

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  console.log(`▶︎ nearby demo against ${BASE}\n`);

  const alice = await login('alice', 'Alice');
  const bob = await login('bob', 'Bob');
  console.log(`signed in @${alice.user.handle} and @${bob.user.handle}`);

  // Alice asks Bob; Bob accepts.
  try {
    await api('/friends/requests', alice.token, {
      method: 'POST',
      body: JSON.stringify({ handle: 'bob' }),
    });
    const { requests } = await api<{ requests: Array<{ id: string }> }>(
      '/friends/requests',
      bob.token,
    );
    if (requests[0]) {
      await api(`/friends/requests/${requests[0].id}/accept`, bob.token, { method: 'POST' });
      console.log('Bob and Alice are now friends');
    }
  } catch (err) {
    console.log(`(friendship already exists: ${(err as Error).message.slice(0, 60)}…)`);
  }

  // Alice registers a place; the app would monitor it as a geofence.
  const { place } = await api<{ place: { id: string; name: string } }>('/places', alice.token, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Home',
      latitude: 37.7776,
      longitude: -122.4156,
      radiusMetres: 120,
    }),
  });
  console.log(`Alice added place "${place.name}"`);

  // Bob connects and watches. The server joins his socket to Alice's room.
  const bobSocket: Socket = io(BASE, { auth: { token: bob.token }, transports: ['websocket'] });
  bobSocket.on('presence:update', (p: { name: string; coords: unknown; sharing: string }) => {
    const where = p.coords ? JSON.stringify(p.coords) : 'hidden (ghost)';
    console.log(`  📍 Bob sees ${p.name} [${p.sharing}] → ${where}`);
  });
  bobSocket.on('place:event', (e: { name: string; placeName: string; action: string }) => {
    console.log(
      `  🏠 Bob sees ${e.name} ${e.action === 'arrive' ? 'arrived at' : 'left'} ${e.placeName}`,
    );
  });
  await new Promise<void>((resolve) => bobSocket.on('connect', () => resolve()));
  bobSocket.emit('resync');
  console.log('Bob is watching Alice\n');
  await sleep(300);

  // Alice walks the route.
  console.log('Alice starts moving…');
  for (const [lat, lng] of ROUTE.slice(0, -1)) {
    const r = await batch(alice.token, [fix(lat, lng)]);
    process.stdout.write(`  ↑ sent 1 fix (${r.queued ? 'queued' : 'inline'})\n`);
    await sleep(700);
  }

  // The last point crosses into Home — send it as a geofence ENTER event, as the
  // library would when the device enters the monitored region.
  const [hlat, hlng] = ROUTE[ROUTE.length - 1]!;
  await batch(alice.token, [
    fix(hlat, hlng, { event: 'geofence', geofence: { identifier: place.id, action: 'ENTER' } }),
  ]);
  console.log('  ↑ sent geofence ENTER (Home)');
  await sleep(600);

  // Alice goes ghost — Bob should see sharing flip to ghost with no coordinates.
  console.log('\nAlice switches to ghost mode…');
  await api('/me/sharing', alice.token, {
    method: 'PATCH',
    body: JSON.stringify({ mode: 'ghost' }),
  });
  await sleep(600);

  // Back to live.
  console.log('Alice switches back to live…');
  await api('/me/sharing', alice.token, {
    method: 'PATCH',
    body: JSON.stringify({ mode: 'live' }),
  });
  await sleep(600);

  // Who's nearby? Put Bob near Alice, then ask.
  await batch(bob.token, [fix(hlat + 0.0003, hlng + 0.0003)]);
  await sleep(400);
  const { nearby } = await api<{ nearby: Array<{ userId: string; distanceMetres: number }> }>(
    '/friends/nearby',
    alice.token,
  );
  console.log(
    `\nAlice's nearby friends: ${nearby.length ? nearby.map((n) => `${Math.round(n.distanceMetres)}m`).join(', ') : 'none'}`,
  );

  await sleep(400);
  bobSocket.close();
  console.log('\n✓ demo complete');
  process.exit(0);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
