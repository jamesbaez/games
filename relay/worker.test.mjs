import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import worker from './worker.mjs';

const PUBLIC_KEY = readFileSync(new URL('worker.mjs', import.meta.url), 'utf8').match(/PUBLIC_KEY = '(.+?)'/)[1];

globalThis.crypto ??= webcrypto;

// A pretend browser: its keys, and how it decrypts a push (RFC 8291), written with node:crypto instead of WebCrypto.
const ecdh = createECDH('prime256v1');
ecdh.generateKeys();
const auth = randomBytes(16);
const keys = { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') };
function decrypt(body) {
  const buf = Buffer.from(body);
  const salt = buf.subarray(0, 16);
  const sender = buf.subarray(21, 21 + buf[20]);
  const data = buf.subarray(21 + buf[20]);
  const secret = Buffer.from(hkdfSync('sha256', ecdh.computeSecret(sender), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), sender]), 32));
  const d = createDecipheriv('aes-128-gcm', Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: aes128gcm\0', 16)), Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: nonce\0', 12)));
  d.setAuthTag(data.subarray(-16));
  const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
  assert.equal(plain.at(-1), 2);
  return plain.subarray(0, -1).toString();
}

const env = { VAPID_PRIVATE_KEY: '' };
const sub = (endpoint) => JSON.stringify({ endpoint, keys });
let devices, pushes, deleted, status;
globalThis.fetch = async (url, opts = {}) => {
  if (String(url).includes('firebaseio.com')) {
    if (String(url).includes('DELETE')) { deleted.push(String(url)); return new Response('null'); }
    return new Response(JSON.stringify(devices));
  }
  pushes.push({ url, ...opts });
  return new Response('', { status });
};
const post = (path, { origin = 'https://jamesbaez.github.io', body = 'Your turn', method = 'POST', e = env } = {}) => {
  pushes = [];
  deleted = [];
  return worker.fetch(new Request(`https://relay.test/${path}`, { method, headers: { Origin: origin }, body: method === 'POST' ? body : undefined }), e);
};
// Signing needs a private key that belongs to PUBLIC_KEY; stand in for the import so tests don't need the secret.
const signer = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const realImport = crypto.subtle.importKey.bind(crypto.subtle);
crypto.subtle.importKey = (format, ...rest) => (format === 'jwk' ? Promise.resolve(signer.privateKey) : realImport(format, ...rest));
env.VAPID_PRIVATE_KEY = 'test';

test('sends to every device of the seat, signed, with a link to the game', async () => {
  status = 201;
  devices = { aaaaaaaa: sub('https://fcm.googleapis.com/fcm/send/x'), bbbbbbbb: sub('https://web.push.apple.com/y') };
  const res = await post('captains/ABCDEFGH/1', { body: 'Your turn 🚀' });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'Sent');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://jamesbaez.github.io');
  assert.equal(pushes.length, 2);
  assert.deepEqual(JSON.parse(decrypt(pushes[0].body)), { title: 'Starship Captains', body: 'Your turn 🚀', code: 'ABCDEFGH', url: 'https://jamesbaez.github.io/games/starship-captains/#room=ABCDEFGH' });
  const apple = pushes.find((p) => p.url.includes('apple')); // sent at once, so in any order
  const [, token] = apple.headers.Authorization.match(/^vapid t=(.+), k=/);
  const [head, claims, signature] = token.split('.');
  assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).aud, 'https://web.push.apple.com');
  const pub = createPublicKey({ key: await crypto.subtle.exportKey('jwk', signer.publicKey), format: 'jwk' });
  assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')));
});

test('the longest message still fits in a push', async () => {
  status = 201;
  devices = { aaaaaaaa: sub('https://fcm.googleapis.com/x') };
  await post('drillers/ABCDEFGH/0', { body: '"€'.repeat(300) });
  assert.ok(pushes[0].body.length <= 4096, `${pushes[0].body.length} bytes`);
});

test('forgets devices that are gone, and never posts to unknown hosts', async () => {
  status = 410;
  devices = { aaaaaaaa: sub('https://fcm.googleapis.com/x'), bbbbbbbb: sub('https://evil.example/fcm.googleapis.com') };
  assert.equal(await (await post('drillers/ABCDEFGH/0')).text(), 'No devices');
  assert.equal(pushes.length, 1);
  assert.equal(deleted.length, 2);
  assert.match(deleted[0], /\/push\/ABCDEFGH\/0\/[ab]{8}\.json/);
});

test('reports a failure, but not a seat without alerts', async () => {
  status = 500;
  devices = { aaaaaaaa: sub('https://fcm.googleapis.com/x') };
  assert.equal((await post('drillers/ABCDEFGH/0')).status, 502);
  devices = null;
  assert.equal((await post('drillers/ABCDEFGH/0')).status, 200);
});

test('refuses anything else', async () => {
  for (const [path, opts, want] of [
    ['drillers/ABCDEFGH/0', { origin: 'https://evil.example' }, 403],
    ['drillers/ABCDEFGH/4', {}, 400],
    ['drillers/abcdefgh/0', {}, 400],
    ['chess/ABCDEFGH/0', {}, 400],
    ['drillers/ABCDEFGH/0', { body: '' }, 400],
    ['drillers/ABCDEFGH/0', { body: 'x'.repeat(601) }, 400],
    ['drillers/ABCDEFGH/0', { method: 'GET' }, 405],
    ['drillers/ABCDEFGH/0', { e: {} }, 500],
  ]) {
    assert.equal((await post(path, opts)).status, want, path);
    assert.equal(pushes.length, 0);
  }
});

test('the games use the same public key', () => {
  for (const game of ['drillers', 'starship-captains']) {
    assert.ok(readFileSync(new URL(`../${game}/js/push.js`, import.meta.url), 'utf8').includes(`'${PUBLIC_KEY}'`), game);
  }
});
