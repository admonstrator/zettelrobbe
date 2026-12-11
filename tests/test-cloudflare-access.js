'use strict';

/**
 * Sign-in through Cloudflare Access (services/cloudflareAccessService.js,
 * GET /login and GET /logout in routes/login.js); see E43.
 *
 * The team's signing keys are served by a stubbed axios.get, so nothing goes
 * to the network. Covered:
 *   1. Team domain spelling and the configuration errors.
 *   2. A valid token signs in to the one account and skips the MFA step.
 *   3. Wrong audience, wrong issuer, expired, wrong algorithm and unknown key
 *      are refused and leave the login page with an error, no session.
 *   4. Without a token, or switched off, the normal login page stays.
 *   5. Logout behind Access ends the Access session too.
 */

const assert = require('assert');
const crypto = require('crypto');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { mountRouter, REPO_ROOT } = require('./helpers/mount-router');

const TEAM = 'zr-test.cloudflareaccess.com';
const AUD = 'a'.repeat(64);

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

async function main() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const jwk = {
    ...publicKey.export({ format: 'jwk' }),
    kid: 'k1',
    alg: 'RS256',
  };

  const harness = await mountRouter({
    env: {
      CF_ACCESS_ENABLED: 'yes',
      CF_ACCESS_TEAM_DOMAIN: 'zr-test',
      CF_ACCESS_AUD: AUD,
    },
  });

  const axios = require(path.join(REPO_ROOT, 'node_modules', 'axios'));
  const certRequests = [];
  axios.get = async (url) => {
    certRequests.push(url);
    return { data: { keys: [jwk] } };
  };

  const cloudflareAccess = require(
    path.join(REPO_ROOT, 'services', 'cloudflareAccessService.js')
  );

  harness.app.engine('ejs', (filePath, options, callback) =>
    callback(
      null,
      JSON.stringify({
        view: path.basename(filePath, '.ejs'),
        error: options.error || null,
        mfaRequired: Boolean(options.mfaRequired),
      })
    )
  );

  await harness.documentModel.addUser('admin', await bcrypt.hash('pw', 4));
  // MFA on: an Access sign-in must skip the code all the same.
  await harness.documentModel.setUserMfaSettings(
    'admin',
    true,
    'JBSWY3DPEHPK3PXP'
  );

  const sign = (claims = {}, options = {}) =>
    jwt.sign(
      { email: 'andy@example.com', sub: 'u-1', type: 'app', ...claims },
      options.key || privateKey,
      {
        algorithm: options.algorithm || 'RS256',
        keyid: options.kid || 'k1',
        audience: options.audience || [AUD],
        issuer: options.issuer || `https://${TEAM}`,
        expiresIn: options.expiresIn || '5m',
      }
    );

  const getLogin = (token) =>
    fetch(`${harness.base}/login`, {
      headers: token ? { 'Cf-Access-Jwt-Assertion': token } : {},
      redirect: 'manual',
    });

  try {
    await test('team domain spellings normalize, others are refused', () => {
      const n = cloudflareAccess.normalizeTeamDomain;
      assert.strictEqual(n('myteam'), 'myteam.cloudflareaccess.com');
      assert.strictEqual(
        n('https://MyTeam.cloudflareaccess.com/'),
        'myteam.cloudflareaccess.com'
      );
      assert.strictEqual(
        n('myteam.cloudflareaccess.com'),
        'myteam.cloudflareaccess.com'
      );
      assert.strictEqual(n('evil.example.com'), null);
      assert.strictEqual(n('a.b.cloudflareaccess.com'), null);
      assert.strictEqual(n('myteam.cloudflareaccess.com.evil.com'), null);
      assert.strictEqual(n('http://myteam.cloudflareaccess.com'), null);
      assert.strictEqual(n(''), null);
    });

    await test('configuration errors name what is missing', () => {
      const errors = cloudflareAccess.getConfigErrors({
        enabled: true,
        teamDomain: '',
        audience: '',
      });
      assert.strictEqual(errors.length, 2);
      assert.deepStrictEqual(
        cloudflareAccess.getConfigErrors({
          enabled: false,
          teamDomain: '',
          audience: '',
        }),
        []
      );
    });

    await test('a valid token signs in and skips the MFA step', async () => {
      const res = await getLogin(sign());
      assert.strictEqual(res.status, 302);
      assert.strictEqual(res.headers.get('location'), '/dashboard');
      const cookie = res.headers.get('set-cookie') || '';
      assert.match(cookie, /^jwt=/);
      const token = cookie.split(';')[0].slice(4);
      const session = jwt.verify(token, process.env.JWT_SECRET);
      assert.strictEqual(session.typ, 'session');
      assert.strictEqual(session.username, 'admin');
      assert.strictEqual(
        certRequests[0],
        `https://${TEAM}/cdn-cgi/access/certs`
      );
    });

    await test('the keys are cached between sign-ins', async () => {
      const before = certRequests.length;
      const res = await getLogin(sign());
      assert.strictEqual(res.status, 302);
      assert.strictEqual(certRequests.length, before);
    });

    const refused = [
      ['another audience', () => sign({}, { audience: ['b'.repeat(64)] })],
      [
        'another issuer',
        () => sign({}, { issuer: 'https://other.cloudflareaccess.com' }),
      ],
      [
        'an expired token',
        () =>
          sign(
            { exp: Math.floor(Date.now() / 1000) - 60 },
            { expiresIn: undefined }
          ),
      ],
      [
        'a token signed with another key under the same kid',
        () =>
          sign(
            {},
            {
              key: crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
                .privateKey,
            }
          ),
      ],
      [
        'an HS256 token',
        () => sign({}, { key: 'shared-secret', algorithm: 'HS256' }),
      ],
      ['an unknown key ID', () => sign({}, { kid: 'k-unknown' })],
      ['garbage', () => 'not-a-jwt'],
    ];
    for (const [name, make] of refused) {
      await test(`${name} is refused with an error and no session`, async () => {
        let token;
        try {
          token = make();
        } catch {
          // jwt.sign refuses expiresIn together with an exp claim; sign by hand.
          token = jwt.sign(
            {
              email: 'x@example.com',
              aud: [AUD],
              iss: `https://${TEAM}`,
              exp: Math.floor(Date.now() / 1000) - 60,
            },
            privateKey,
            { algorithm: 'RS256', keyid: 'k1' }
          );
        }
        const res = await getLogin(token);
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.headers.get('set-cookie'), null);
        const body = JSON.parse(await res.text());
        assert.strictEqual(body.view, 'login');
        assert.match(body.error, /Cloudflare Access sign-in failed/);
      });
    }

    await test('without a token the normal login page stays', async () => {
      const res = await getLogin();
      assert.strictEqual(res.status, 200);
      const body = JSON.parse(await res.text());
      assert.strictEqual(body.view, 'login');
      assert.strictEqual(body.error, null);
    });

    await test('switched off, a valid token is ignored', async () => {
      process.env.CF_ACCESS_ENABLED = 'no';
      try {
        const res = await getLogin(sign());
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.headers.get('set-cookie'), null);
      } finally {
        process.env.CF_ACCESS_ENABLED = 'yes';
      }
    });

    await test('logout behind Access ends the Access session', async () => {
      const res = await fetch(`${harness.base}/logout`, {
        headers: { 'Cf-Access-Jwt-Assertion': sign() },
        redirect: 'manual',
      });
      assert.strictEqual(res.status, 302);
      assert.strictEqual(res.headers.get('location'), '/cdn-cgi/access/logout');
    });

    await test('logout without Access goes to the login page', async () => {
      const res = await fetch(`${harness.base}/logout`, { redirect: 'manual' });
      assert.strictEqual(res.status, 302);
      assert.strictEqual(res.headers.get('location'), '/login');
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
