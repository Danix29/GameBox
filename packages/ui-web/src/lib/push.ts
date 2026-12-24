import { DEFAULT_PUSH_PREFS, pushPrefsSchema, type PushPrefs } from '@gamebox/core';
import * as z from 'zod/mini';
import { UserError } from './errors.ts';
import { runtime } from './native/runtime.ts';
import { PUSH_PUBLIC_KEY, rpc, supabase, unwrap } from './supabase.ts';

/**
 * - `not-configured`: this server has no keys to send with.
 * - `needs-install`: iPhone and iPad only allow it from the home screen.
 */
export type PushSupport = 'ready' | 'denied' | 'needs-install' | 'unsupported' | 'not-configured';

interface Device {
  userAgent: string;
  /** Of iPads that pretend to be a Mac. */
  touchPoints: number;
  isInstalled: boolean;
  hasPush: boolean;
  permission: NotificationPermission;
  publicKey: string;
}

export function detectPush(device: Device): PushSupport {
  if (!device.publicKey) return 'not-configured';
  const isApplePhone =
    /iphone|ipad|ipod/i.test(device.userAgent) ||
    (/macintosh/i.test(device.userAgent) && device.touchPoints > 1);
  if (isApplePhone && !device.isInstalled) return 'needs-install';
  if (!device.hasPush) return 'unsupported';
  return device.permission === 'denied' ? 'denied' : 'ready';
}

/** The native apps have no worker to receive them. */
const hasPush = () =>
  runtime === 'web' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const pushSupport = (): PushSupport =>
  detectPush({
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
    isInstalled: matchMedia('(display-mode: standalone)').matches,
    hasPush: hasPush(),
    permission: hasPush() ? Notification.permission : 'default',
    publicKey: PUSH_PUBLIC_KEY,
  });

/** The key travels as URL-safe base64 and browsers want its bytes. */
export function decodeKey(key: string): Uint8Array<ArrayBuffer> {
  const text = atob(key.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!hasPush()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** What this device receives now, or null when it receives nothing. */
export async function readPushPrefs(): Promise<PushPrefs | null> {
  const subscription = await currentSubscription();
  if (!subscription) return null;
  const rows = z.array(z.object({ prefs: pushPrefsSchema })).parse(
    await unwrap(
      supabase().rest.from('push_subscriptions').select('prefs').eq('endpoint', subscription.endpoint),
    ),
  );
  return rows[0]?.prefs ?? null;
}

async function save(subscription: PushSubscription, prefs: PushPrefs): Promise<void> {
  const { endpoint, keys } = subscription.toJSON();
  if (!endpoint || !keys?.['p256dh'] || !keys['auth']) throw new Error('invalid_subscription');
  await rpc('save_push_subscription', {
    endpoint,
    p256dh: keys['p256dh'],
    auth: keys['auth'],
    prefs,
    user_agent: navigator.userAgent.slice(0, 300),
  });
}

/** Call it from a tap: browsers ignore the question otherwise. */
export async function enablePush(): Promise<PushPrefs> {
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new UserError('Has bloqueado los avisos. Puedes permitirlos en los ajustes del navegador.');
  }
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.active) {
    throw new UserError('GameBox todavía se está instalando. Recarga la página y prueba otra vez.');
  }
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeKey(PUSH_PUBLIC_KEY),
    }));
  const prefs = { ...DEFAULT_PUSH_PREFS };
  try {
    await save(subscription, prefs);
  } catch (error) {
    await subscription.unsubscribe();
    throw error;
  }
  return prefs;
}

export async function changePushPrefs(prefs: PushPrefs): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) throw new UserError('Este dispositivo ya no recibe avisos. Actívalos otra vez.');
  await save(subscription, prefs);
}

/** The browser forgets first: whatever the server still has stops working by itself. */
export async function disablePush(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await subscription.unsubscribe();
  await rpc('delete_push_subscription', { endpoint: subscription.endpoint });
}
