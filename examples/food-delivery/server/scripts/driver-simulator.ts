/* eslint-disable no-console */
/**
 * End-to-end driver simulator. Stands in for a phone running the Expo driver app
 * with expo-background-geolocation: it logs in, creates and assigns an order,
 * then streams location batches to the tracking endpoint exactly as the library
 * would (`{ location: [...] }` under a Bearer token). A customer socket is
 * subscribed alongside so you can watch `tracking:update` events arrive live.
 *
 *   npm run simulate              # against http://localhost:4000
 *   API_URL=... STEPS=40 npm run simulate
 *
 * Coordinates are a generic downtown San Francisco route — demo data only.
 */
import { io as connect } from 'socket.io-client';

const API = process.env.API_URL ?? 'http://localhost:4000';
const STEPS = Number(process.env.STEPS ?? 30);
const INTERVAL_MS = Number(process.env.INTERVAL_MS ?? 1000);

const RESTAURANT = { latitude: 37.7749, longitude: -122.4194 };
const DROPOFF = { latitude: 37.7849, longitude: -122.4094 };

interface AuthResponse {
  token: string;
  profile: { id: string };
}

async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`POST ${path} → ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

async function patch(path: string, body: unknown, token: string): Promise<void> {
  const res = await fetch(`${API}${path}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`PATCH ${path} → ${res.status} ${await res.text()}`);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function bearingDegrees(from: typeof RESTAURANT, to: typeof DROPOFF): number {
  const dLon = ((to.longitude - from.longitude) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos((to.latitude * Math.PI) / 180);
  const x =
    Math.cos((from.latitude * Math.PI) / 180) * Math.sin((to.latitude * Math.PI) / 180) -
    Math.sin((from.latitude * Math.PI) / 180) *
      Math.cos((to.latitude * Math.PI) / 180) *
      Math.cos(dLon);
  return (((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const driver = await post<AuthResponse>('/api/v1/auth/driver', {
    name: 'Sim Driver',
    vehicle: 'Motorbike',
  });
  const customer = await post<AuthResponse>('/api/v1/auth/customer', { name: 'Sim Customer' });
  console.log(`driver=${driver.profile.id} customer=${customer.profile.id}`);

  const order = await post<{ id: string }>(
    '/api/v1/orders',
    { restaurant: RESTAURANT, dropoff: DROPOFF },
    customer.token,
  );
  await post(`/api/v1/orders/${order.id}/assign`, { driverId: driver.profile.id }, customer.token);
  console.log(`order=${order.id} assigned`);

  // Customer watches live, like the tracking screen would.
  const socket = connect(API, { auth: { token: customer.token } });
  socket.on('connect', () => socket.emit('subscribe', { orderId: order.id }));
  socket.on('tracking:update', (s: { remainingMetres: number; etaSeconds: number }) => {
    console.log(`  ↳ live: ${s.remainingMetres} m left, ETA ${s.etaSeconds}s`);
  });

  const heading = bearingDegrees(RESTAURANT, DROPOFF);
  let odometer = 0;
  let prev = RESTAURANT;

  await patch(`/api/v1/orders/${order.id}/status`, { status: 'picked_up' }, driver.token);

  for (let step = 1; step <= STEPS; step++) {
    const t = step / STEPS;
    const coords = {
      latitude: lerp(RESTAURANT.latitude, DROPOFF.latitude, t),
      longitude: lerp(RESTAURANT.longitude, DROPOFF.longitude, t),
    };
    const segment = haversine(prev, coords);
    odometer += segment;
    prev = coords;

    const fix = {
      uuid: `sim-${step}`,
      timestamp: new Date().toISOString(),
      isMoving: true,
      odometer,
      coords: { ...coords, accuracy: 5, speed: segment / (INTERVAL_MS / 1000), heading },
      activity: { type: 'in_vehicle', confidence: 100 },
      battery: { level: 0.9, isCharging: false },
    };

    const ack = await post<{ accepted: number; queued: boolean }>(
      '/api/v1/tracking/batch',
      { location: [fix] },
      driver.token,
    );
    console.log(
      `step ${step}/${STEPS} → accepted=${ack.accepted} ${ack.queued ? '(queued)' : '(inline)'}`,
    );

    if (step === STEPS) {
      await patch(`/api/v1/orders/${order.id}/status`, { status: 'en_route' }, driver.token);
    }
    await sleep(INTERVAL_MS);
  }

  await patch(`/api/v1/orders/${order.id}/status`, { status: 'delivered' }, driver.token);
  console.log('delivered');
  socket.close();
}

function haversine(a: typeof RESTAURANT, b: typeof RESTAURANT): number {
  const R = 6_371_000;
  const toRad = (d: number): number => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
