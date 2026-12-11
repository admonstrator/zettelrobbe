'use strict';

/**
 * Passkeys (routes/passkeys.js, services/passkeyService.js); see E42.
 *
 * A software authenticator (an ES256 key pair, "none" attestation) plays the
 * browser, so the real WebAuthn verification runs end to end. Covered:
 *   1. Adding a passkey asks for the current password, and needs a session:
 *      the API key cannot manage passkeys.
 *   2. A registered passkey signs in to the account and skips the MFA step;
 *      the login page offers the button once a passkey exists.
 *   3. A challenge is used once, belongs to the browser that asked for it and
 *      to its purpose; a forged signature, another origin and an unknown
 *      passkey are refused.
 *   4. Listing returns no key material; removing works only on the own
 *      account.
 */

const assert = require('assert');
const crypto = require('crypto');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { mountRouter, REPO_ROOT } = require('./helpers/mount-router');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`✅  ${name}`);
    passed++;
  } catch (err) {
    console.error(`❌  ${name}`);
    console.error(`    ${err.message}`);
    failed++;
  }
}

// ── A minimal CBOR encoder: maps, integers, byte and text strings ──────────

function cborHead(major, length) {
  if (length < 24) return Buffer.from([(major << 5) | length]);
  if (length < 256) return Buffer.from([(major << 5) | 24, length]);
  const b = Buffer.alloc(3);
  b[0] = (major << 5) | 25;
  b.writeUInt16BE(length, 1);
  return b;
}

function cbor(value) {
  if (typeof value === 'number') {
    return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);
  }
  if (typeof value === 'string') {
    const bytes = Buffer.from(value, 'utf8');
    return Buffer.concat([cborHead(3, bytes.length), bytes]);
  }
  if (Buffer.isBuffer(value)) {
    return Buffer.concat([cborHead(2, value.length), value]);
  }
  if (value instanceof Map) {
    const parts = [cborHead(5, value.size)];
    for (const [k, v] of value) parts.push(cbor(k), cbor(v));
    return Buffer.concat(parts);
  }
  throw new Error(`cbor: unsupported ${typeof value}`);
}

const b64url = (buffer) => Buffer.from(buffer).toString('base64url');
const sha256 = (data) => crypto.createHash('sha256').update(data).digest();

/** An authenticator that holds one ES256 passkey. */
function makeAuthenticator() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const jwk = publicKey.export({ format: 'jwk' });
  const credentialId = crypto.randomBytes(32);
  const coseKey = cbor(
    new Map([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x, 'base64url')],
      [-3, Buffer.from(jwk.y, 'base64url')],
    ])
  );
  let signCount = 0;

  return {
    credentialId: b64url(credentialId),
    register(options, origin) {
      const clientDataJSON = Buffer.from(
        JSON.stringify({
          type: 'webauthn.create',
          challenge: options.challenge,
          origin,
          crossOrigin: false,
        })
      );
      const idLength = Buffer.alloc(2);
      idLength.writeUInt16BE(credentialId.length);
      const authData = Buffer.concat([
        sha256(options.rp.id),
        Buffer.from([0x45]), // UP, UV, AT
        Buffer.alloc(4),
        Buffer.alloc(16), // AAGUID
        idLength,
        credentialId,
        coseKey,
      ]);
      const attestationObject = cbor(
        new Map([
          ['fmt', 'none'],
          ['attStmt', new Map()],
          ['authData', authData],
        ])
      );
      return {
        id: b64url(credentialId),
        rawId: b64url(credentialId),
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: b64url(clientDataJSON),
          attestationObject: b64url(attestationObject),
          transports: ['internal'],
        },
      };
    },
    assert(options, origin, rpId, { forge = false } = {}) {
      signCount += 1;
      const clientDataJSON = Buffer.from(
        JSON.stringify({
          type: 'webauthn.get',
          challenge: options.challenge,
          origin,
          crossOrigin: false,
        })
      );
      const count = Buffer.alloc(4);
      count.writeUInt32BE(signCount);
      const authData = Buffer.concat([
        sha256(rpId),
        Buffer.from([0x05]), // UP, UV
        count,
      ]);
      const signer = forge
        ? crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey
        : privateKey;
      const signature = crypto.sign(
        'sha256',
        Buffer.concat([authData, sha256(clientDataJSON)]),
        signer
      );
      return {
        id: b64url(credentialId),
        rawId: b64url(credentialId),
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: b64url(clientDataJSON),
          authenticatorData: b64url(authData),
          signature: b64url(signature),
          userHandle: b64url(Buffer.from('zettelrobbe-user-1')),
        },
      };
    },
  };
}

/** Collects Set-Cookie values into one Cookie header, newest wins. */
function cookieJar() {
  const jar = new Map();
  return {
    take(res) {
      for (const line of res.headers.getSetCookie()) {
        const [pair] = line.split(';');
        const index = pair.indexOf('=');
        const name = pair.slice(0, index);
        const value = pair.slice(index + 1);
        if (value) jar.set(name, value);
        else jar.delete(name);
      }
    },
    header() {
      return [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    get(name) {
      return jar.get(name);
    },
  };
}

async function main() {
  const harness = await mountRouter({
    user: { id: 1, username: 'admin' },
    env: { LOGIN_RATE_LIMIT_MAX: '1000' },
  });
  harness.app.engine('ejs', (filePath, options, callback) =>
    callback(
      null,
      JSON.stringify({
        view: path.basename(filePath, '.ejs'),
        passkeyAvailable: options.passkeyAvailable,
      })
    )
  );

  const { documentModel } = harness;
  await documentModel.addUser('admin', await bcrypt.hash('pw', 4));
  await documentModel.setUserMfaSettings('admin', true, 'JBSWY3DPEHPK3PXP');
  const admin = await documentModel.getUser('admin');
  assert.strictEqual(admin.id, 1, 'the harness session belongs to user 1');

  const passkeyService = require(
    path.join(REPO_ROOT, 'services', 'passkeyService.js')
  );

  const url = new URL(harness.base);
  const origin = harness.base;
  const rpId = url.hostname;
  const authenticator = makeAuthenticator();

  const call = (route, { method = 'GET', body, headers = {} } = {}) =>
    fetch(harness.base + route, {
      method,
      redirect: 'manual',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });

  /** Runs the two login requests as one browser; returns the last response. */
  async function signIn(build) {
    const jar = cookieJar();
    const anon = harness.anonymousHeaders();
    const start = await call('/auth/passkey/options', {
      method: 'POST',
      headers: anon,
    });
    jar.take(start);
    const { data: options } = await start.json();
    const finish = await call('/auth/passkey/verify', {
      method: 'POST',
      body: build(options),
      headers: { ...anon, cookie: jar.header() },
    });
    jar.take(finish);
    return { res: finish, jar, options };
  }

  try {
    await test('without a passkey, sign-in is not offered', async () => {
      const res = await call('/auth/passkey/options', {
        method: 'POST',
        headers: harness.anonymousHeaders(),
      });
      assert.strictEqual(res.status, 404);
      const page = await call('/login', {
        headers: harness.anonymousHeaders(),
      });
      assert.strictEqual(JSON.parse(await page.text()).passkeyAvailable, false);
    });

    await test('adding a passkey needs the current password', async () => {
      let res = await call('/api/settings/passkeys/options', {
        method: 'POST',
        body: {},
        headers: harness.authHeaders(),
      });
      assert.strictEqual(res.status, 400);
      res = await call('/api/settings/passkeys/options', {
        method: 'POST',
        body: { currentPassword: 'wrong' },
        headers: harness.authHeaders(),
      });
      assert.strictEqual(res.status, 401);
    });

    await test('the API key cannot manage passkeys', async () => {
      const res = await call('/api/settings/passkeys', {
        headers: harness.apiKeyHeaders(),
      });
      assert.notStrictEqual(res.status, 200);
    });

    await test('a passkey is added after the password', async () => {
      const jar = cookieJar();
      const start = await call('/api/settings/passkeys/options', {
        method: 'POST',
        body: { currentPassword: 'pw' },
        headers: harness.authHeaders(),
      });
      assert.strictEqual(start.status, 200);
      jar.take(start);
      const { data: options } = await start.json();
      assert.strictEqual(options.rp.id, rpId);
      assert.strictEqual(
        options.authenticatorSelection.residentKey,
        'required'
      );

      const res = await call('/api/settings/passkeys', {
        method: 'POST',
        body: {
          name: '  My   laptop ',
          response: authenticator.register(options, origin),
        },
        headers: harness.authHeaders({
          cookie: `${harness.sessionCookie}; ${jar.header()}`,
        }),
      });
      const body = await res.json();
      assert.strictEqual(res.status, 200, body.error);
      assert.strictEqual(body.data.name, 'My laptop');
    });

    await test('the list carries no key material', async () => {
      const res = await call('/api/settings/passkeys', {
        headers: harness.authHeaders(),
      });
      const body = await res.json();
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.data.length, 1);
      assert.deepStrictEqual(Object.keys(body.data[0]).sort(), [
        'createdAt',
        'id',
        'lastUsedAt',
        'name',
      ]);
      assert.match(body.data[0].createdAt, /^\d{4}-\d{2}-\d{2}T.*Z$/);
    });

    await test('the login page offers the passkey once one exists', async () => {
      const page = await call('/login', {
        headers: harness.anonymousHeaders(),
      });
      assert.strictEqual(JSON.parse(await page.text()).passkeyAvailable, true);
    });

    await test('a passkey signs in and skips the MFA step', async () => {
      const { res, jar } = await signIn((options) =>
        authenticator.assert(options, origin, rpId)
      );
      const body = await res.json();
      assert.strictEqual(res.status, 200, body.error);
      assert.strictEqual(body.data.redirect, '/dashboard');
      const session = jwt.verify(jar.get('jwt'), process.env.JWT_SECRET);
      assert.strictEqual(session.typ, 'session');
      assert.strictEqual(session.username, 'admin');
      const stored = documentModel.getPasskeyByCredentialId(
        authenticator.credentialId
      );
      assert.ok(stored.counter > 0, 'the sign count is stored');
      assert.ok(stored.lastUsedAt, 'the use is recorded');
    });

    await test('a challenge is used only once', async () => {
      const jar = cookieJar();
      const anon = harness.anonymousHeaders();
      const start = await call('/auth/passkey/options', {
        method: 'POST',
        headers: anon,
      });
      jar.take(start);
      const { data: options } = await start.json();
      const cookie = jar.header();
      const first = await call('/auth/passkey/verify', {
        method: 'POST',
        body: authenticator.assert(options, origin, rpId),
        headers: { ...anon, cookie },
      });
      assert.strictEqual(first.status, 200);
      const replay = await call('/auth/passkey/verify', {
        method: 'POST',
        body: authenticator.assert(options, origin, rpId),
        headers: { ...anon, cookie },
      });
      assert.strictEqual(replay.status, 401);
    });

    await test('without the challenge cookie the sign-in is refused', async () => {
      const start = await call('/auth/passkey/options', {
        method: 'POST',
        headers: harness.anonymousHeaders(),
      });
      const { data: options } = await start.json();
      const res = await call('/auth/passkey/verify', {
        method: 'POST',
        body: authenticator.assert(options, origin, rpId),
        headers: harness.anonymousHeaders(),
      });
      assert.strictEqual(res.status, 401);
    });

    await test('a registration challenge cannot sign in', async () => {
      const jar = cookieJar();
      const start = await call('/api/settings/passkeys/options', {
        method: 'POST',
        body: { currentPassword: 'pw' },
        headers: harness.authHeaders(),
      });
      jar.take(start);
      const { data: options } = await start.json();
      const res = await call('/auth/passkey/verify', {
        method: 'POST',
        body: authenticator.assert(options, origin, rpId),
        headers: harness.anonymousHeaders({ cookie: jar.header() }),
      });
      assert.strictEqual(res.status, 401);
    });

    for (const [name, build] of [
      [
        'a forged signature',
        (options) =>
          authenticator.assert(options, origin, rpId, { forge: true }),
      ],
      [
        'another origin',
        (options) =>
          authenticator.assert(options, 'https://evil.example', rpId),
      ],
      [
        'another relying party',
        (options) => authenticator.assert(options, origin, 'evil.example'),
      ],
      [
        'an unknown passkey',
        (options) => makeAuthenticator().assert(options, origin, rpId),
      ],
    ]) {
      await test(`${name} is refused`, async () => {
        const { res, jar } = await signIn(build);
        assert.strictEqual(res.status, 401);
        assert.strictEqual(jar.get('jwt'), undefined);
      });
    }

    await test('another account cannot remove the passkey', async () => {
      const [passkey] = passkeyService.listForUser(1);
      assert.strictEqual(passkeyService.removeForUser(2, passkey.id), false);
      assert.strictEqual(passkeyService.listForUser(1).length, 1);
    });

    await test('a passkey is removed', async () => {
      const [passkey] = passkeyService.listForUser(1);
      const res = await call(`/api/settings/passkeys/${passkey.id}`, {
        method: 'DELETE',
        headers: harness.authHeaders(),
      });
      assert.strictEqual(res.status, 200);
      const again = await call(`/api/settings/passkeys/${passkey.id}`, {
        method: 'DELETE',
        headers: harness.authHeaders(),
      });
      assert.strictEqual(again.status, 404);
      // The last passkey is gone, so sign-in is no longer offered at all.
      const start = await call('/auth/passkey/options', {
        method: 'POST',
        headers: harness.anonymousHeaders(),
      });
      assert.strictEqual(start.status, 404);
    });

    await test('names are trimmed, shortened and never empty', () => {
      assert.strictEqual(passkeyService.normalizeName(''), 'Passkey');
      assert.strictEqual(
        passkeyService.normalizeName('x'.repeat(80)).length,
        60
      );
      assert.strictEqual(
        passkeyService.sqliteTimeToIso('2026-12-11 08:00:00'),
        '2026-12-11T08:00:00Z'
      );
    });
  } finally {
    await harness.close();
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((error) => {
  console.error('[FATAL]', error);
  process.exit(1);
});
