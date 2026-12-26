// Turn alerts: browser push notifications (Web Push). This device's subscription is stored in the
// database under the seat it plays, and relay/worker.mjs sends to it. sw.js shows the notification.
import { savePush } from './net.js';

const PUBLIC_KEY = 'BFVDARqWC8BGPfCeoBciqysHW4SMKlK5LyDfU3yY4fYNcxyVtvyYHAuE3yl5os3bsfKxoh09Hf5l0cjF0oAZDDE'; // same as in relay/worker.mjs
const STORE = 'captains.push'; // { id, code, seat }: this device's id, and the seat it is registered for

const stored = () => { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } };

// 'on', 'off', 'blocked' (notifications refused in the browser) or 'unsupported' (e.g. an iPhone browser tab).
export function alertState() {
  if (!globalThis.PushManager || !globalThis.Notification || !navigator.serviceWorker) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return stored() && Notification.permission === 'granted' ? 'on' : 'off';
}

async function subscription() {
  await navigator.serviceWorker.register('sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: PUBLIC_KEY });
}

// Registers this device for a seat, and drops the seat it had before in the same game.
async function register(code, seat) {
  const old = stored();
  const id = old?.id || Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
  if (!(await savePush(code, seat, id, JSON.stringify(await subscription())))) throw new Error('the database refused the subscription');
  if (old?.code === code && old.seat !== seat) await savePush(code, old.seat, id, null);
  localStorage.setItem(STORE, JSON.stringify({ id, code, seat }));
}

// Call from a tap: browsers only ask for permission then. Resolves to the new alertState().
export async function turnOnAlerts(code, seat) {
  if ((await Notification.requestPermission()) === 'granted') await register(code, seat);
  return alertState();
}

// Alerts stay on for the games opened later on this device.
export async function refreshAlerts(code, seat) {
  if (alertState() === 'on') await register(code, seat);
}

export async function turnOffAlerts() {
  const old = stored();
  localStorage.removeItem(STORE);
  if (old) await savePush(old.code, old.seat, old.id, null);
  const reg = await navigator.serviceWorker.getRegistration('sw.js');
  await (await reg?.pushManager.getSubscription())?.unsubscribe();
}
