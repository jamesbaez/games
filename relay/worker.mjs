// Cloudflare Worker that sends the games' alerts as browser push notifications (Web Push).
// Deployed by hand, with the secret VAPID_PRIVATE_KEY: see README.md.
// Request: POST /<drillers|captains>/<CODE>/<seat>, with the message as the body.
// Each device that turned alerts on is stored in the database by js/push.js, under push/<CODE>/<seat>.
const SITE = 'https://jamesbaez.github.io';
const DB = 'https://drillers-6dbe9-default-rtdb.firebaseio.com';
const PUBLIC_KEY = 'BFVDARqWC8BGPfCeoBciqysHW4SMKlK5LyDfU3yY4fYNcxyVtvyYHAuE3yl5os3bsfKxoh09Hf5l0cjF0oAZDDE'; // same as in js/push.js
const GAMES = {
  drillers: { title: 'Drillers', path: 'drillers', db: 'push' },
  captains: { title: 'Starship Captains', path: 'starship-captains', db: 'captains/push' },
};
const MAX_MESSAGE = 600; // an encrypted push holds about 4000 bytes
const MAX_DEVICES = 10;
const LOCAL = /^http:\/\/localhost(:\d+)?$/;
// The browsers' own push services. The database is writable by players, so never post anywhere else.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|web\.push\.apple\.com|.+\.push\.apple\.com|.+\.push\.services\.mozilla\.com|.+\.notify\.windows\.com)$/;

const utf8 = (text) => new TextEncoder().encode(text);
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

// Encrypts a message so only the subscribed browser can read it (RFC 8291, one aes128gcm record).
async function encrypt(text, { p256dh, auth }) {
  const theirs = unb64(p256dh);
  const theirKey = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey }, pair.privateKey, 256));
  const secret = await hkdf(unb64(auth), shared, join(utf8('WebPush: info\0'), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, secret, utf8('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(utf8(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body); // record size 4096
}

// Proves to the push service that the message comes from us (RFC 8292).
async function authorization(endpoint, privateKey) {
  const pub = unb64(PUBLIC_KEY);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64(pub.slice(1, 33)), y: b64(pub.slice(33)), d: privateKey.trim() };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = (obj) => b64(utf8(JSON.stringify(obj)));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: `${SITE}/games/` };
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(unsigned));
  return `vapid t=${unsigned}.${b64(signature)}, k=${PUBLIC_KEY}`;
}

// Resolves to 'sent', 'gone' (the browser dropped the subscription) or 'failed'.
async function push(subscription, payload, privateKey) {
  try {
    const { endpoint, keys } = JSON.parse(subscription);
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || !PUSH_HOSTS.test(url.host)) return 'gone';
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: await authorization(endpoint, privateKey), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' },
      body: await encrypt(payload, keys),
    });
    if (!res.ok) console.log(`push refused: ${res.status} ${await res.text()}`);
    return res.ok ? 'sent' : res.status === 404 || res.status === 410 ? 'gone' : 'failed';
  } catch (e) {
    console.log(`push failed: ${e}`);
    return 'failed';
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (origin !== SITE && !LOCAL.test(origin)) return new Response('Forbidden', { status: 403 });
    const reply = (text, status = 200) => new Response(text, { status, headers: { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } });
    if (request.method !== 'POST') return reply('POST only', 405);
    if (!env.VAPID_PRIVATE_KEY) return reply('The VAPID_PRIVATE_KEY secret is missing', 500);

    const [, id, code, seat] = new URL(request.url).pathname.match(/^\/(drillers|captains)\/([A-Z]{8})\/([0-3])$/) || [];
    if (!id) return reply('Unknown game', 400);
    const message = await request.text();
    if (!message || message.length > MAX_MESSAGE) return reply('Bad message', 400);

    const game = GAMES[id];
    const path = `${DB}/${game.db}/${code}/${seat}`;
    let devices;
    try {
      const res = await fetch(`${path}.json`);
      if (!res.ok) return reply(`database error ${res.status}`, 502);
      devices = Object.entries((await res.json()) || {}).slice(0, MAX_DEVICES);
    } catch {
      return reply('database unreachable', 502);
    }
    // The title and link are set here, so an alert can only ever point at our own games.
    const payload = JSON.stringify({ title: game.title, body: message, code, url: `${SITE}/games/${game.path}/#room=${code}` });
    const results = await Promise.all(devices.map(async ([device, subscription]) => {
      const result = await push(subscription, payload, env.VAPID_PRIVATE_KEY);
      if (result === 'gone') await fetch(`${path}/${device}.json?x-http-method-override=DELETE`, { method: 'POST' }).catch(() => {});
      return result;
    }));
    if (results.includes('sent')) return reply('Sent');
    return results.includes('failed') ? reply('The push service refused the alert', 502) : reply('No devices');
  },
};
