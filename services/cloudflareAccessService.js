// @ts-check
'use strict';

/**
 * Sign-in through Cloudflare Access (see E43).
 *
 * Cloudflare Access sits in front of Zettelrobbe and adds a signed JWT to every
 * request it lets through, in the Cf-Access-Jwt-Assertion header. This module
 * checks that token: RS256 signature against the team's published keys, the
 * issuer (the team domain), the audience (the AUD tag of the Access
 * application) and the expiry. It does not decide who is calling; a valid
 * token only lets the login page issue the ordinary session cookie.
 *
 * The keys come from https://<team>.cloudflareaccess.com/cdn-cgi/access/certs.
 * They are cached and fetched again when a token names a key the cache does
 * not hold (Cloudflare rotates them), at most once a minute.
 */

const crypto = require('crypto');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const config = require('../config/config.js');
const { stripTrailingSlashes } = require('./serviceUtils');

/** The header Cloudflare Access puts the token in. */
const ACCESS_TOKEN_HEADER = 'cf-access-jwt-assertion';
/** Where a browser ends its Cloudflare Access session. */
const ACCESS_LOGOUT_PATH = '/cdn-cgi/access/logout';
const TEAM_DOMAIN_SUFFIX = '.cloudflareaccess.com';
const KEYS_TTL_MS = 60 * 60 * 1000;
const KEYS_REFETCH_MIN_INTERVAL_MS = 60 * 1000;
const KEYS_FETCH_TIMEOUT_MS = 5000;

/**
 * @typedef {object} AccessSettings
 * @property {boolean} enabled
 * @property {string} teamDomain - as configured
 * @property {string} audience
 */

/** @type {{ domain: string, fetchedAt: number, keys: Map<string, crypto.KeyObject> } | null} */
let keyCache = null;
let lastFetchAttempt = 0;

/**
 * Turns what an operator types for the team domain into the bare host name:
 * "myteam", "myteam.cloudflareaccess.com" and
 * "https://myteam.cloudflareaccess.com/" all become
 * "myteam.cloudflareaccess.com". Anything else is null, so the keys are only
 * ever fetched from Cloudflare.
 *
 * @param {string} value
 * @returns {string|null}
 */
function normalizeTeamDomain(value) {
  let text = String(value || '')
    .trim()
    .toLowerCase();
  if (!text) return null;
  text = stripTrailingSlashes(text.replace(/^https:\/\//, ''));
  if (!text.includes('.')) {
    text = `${text}${TEAM_DOMAIN_SUFFIX}`;
  }
  if (!text.endsWith(TEAM_DOMAIN_SUFFIX)) return null;
  const team = text.slice(0, -TEAM_DOMAIN_SUFFIX.length);
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(team) ? text : null;
}

/**
 * What keeps the configuration from working, as sentences for the settings
 * page and the log. Empty when it is switched off or complete.
 *
 * @param {AccessSettings} settings
 * @returns {string[]}
 */
function getConfigErrors(settings) {
  if (!settings.enabled) return [];
  /** @type {string[]} */
  const errors = [];
  if (!settings.teamDomain) {
    errors.push('CF_ACCESS_TEAM_DOMAIN is not set.');
  } else if (!normalizeTeamDomain(settings.teamDomain)) {
    errors.push(
      'CF_ACCESS_TEAM_DOMAIN must be your team name or <team>.cloudflareaccess.com.'
    );
  }
  if (!settings.audience) {
    errors.push('CF_ACCESS_AUD is not set.');
  }
  return errors;
}

/** @returns {AccessSettings} */
function getSettings() {
  return config.getCloudflareAccessConfig();
}

/**
 * True when Cloudflare Access is switched on and configured completely.
 *
 * @returns {boolean}
 */
function isEnabled() {
  const settings = getSettings();
  return settings.enabled && getConfigErrors(settings).length === 0;
}

/**
 * The Access token of a request, or undefined.
 *
 * @param {import('express').Request} req
 * @returns {string|undefined}
 */
function readAccessToken(req) {
  const value = req.headers[ACCESS_TOKEN_HEADER];
  const token = Array.isArray(value) ? value[0] : value;
  return typeof token === 'string' && token.trim() ? token.trim() : undefined;
}

/**
 * Fetches the team's signing keys.
 *
 * @param {string} domain - normalized team domain
 * @returns {Promise<Map<string, crypto.KeyObject>>}
 */
async function fetchKeys(domain) {
  const response = await axios.get(`https://${domain}/cdn-cgi/access/certs`, {
    timeout: KEYS_FETCH_TIMEOUT_MS,
    maxRedirects: 0,
    responseType: 'json',
  });
  const list = Array.isArray(response.data?.keys) ? response.data.keys : [];
  /** @type {Map<string, crypto.KeyObject>} */
  const keys = new Map();
  for (const jwk of list) {
    if (!jwk || typeof jwk.kid !== 'string' || jwk.kty !== 'RSA') continue;
    try {
      keys.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' }));
    } catch {
      // A key Node cannot read is skipped; the others still work.
    }
  }
  return keys;
}

/**
 * The public key for `kid`, from the cache or a fresh fetch.
 *
 * @param {string} domain
 * @param {string} kid
 * @returns {Promise<crypto.KeyObject|null>}
 */
async function getKey(domain, kid) {
  const now = Date.now();
  const cacheUsable =
    keyCache &&
    keyCache.domain === domain &&
    now - keyCache.fetchedAt < KEYS_TTL_MS;
  const cached = cacheUsable ? keyCache?.keys.get(kid) : undefined;
  if (cached) return cached;
  if (cacheUsable && now - lastFetchAttempt < KEYS_REFETCH_MIN_INTERVAL_MS) {
    return null;
  }
  lastFetchAttempt = now;
  const keys = await fetchKeys(domain);
  keyCache = { domain, fetchedAt: now, keys };
  return keys.get(kid) || null;
}

/**
 * Checks an Access token and returns its claims. Throws with a sentence
 * that says what is wrong when the token does not hold.
 *
 * @param {string} token
 * @returns {Promise<Record<string, any>>}
 */
async function verifyAccessToken(token) {
  const settings = getSettings();
  const domain = normalizeTeamDomain(settings.teamDomain);
  if (!settings.enabled || !domain || !settings.audience) {
    throw new Error('Cloudflare Access is not configured.');
  }

  const decoded = jwt.decode(token, { complete: true });
  const kid = decoded && typeof decoded === 'object' ? decoded.header?.kid : '';
  if (!kid) {
    throw new Error('The Cloudflare Access token carries no key ID.');
  }

  const key = await getKey(domain, kid);
  if (!key) {
    throw new Error(
      'The Cloudflare Access token was signed with an unknown key.'
    );
  }

  const claims = jwt.verify(token, key, {
    algorithms: ['RS256'],
    audience: settings.audience,
    issuer: `https://${domain}`,
  });
  if (!claims || typeof claims !== 'object') {
    throw new Error('The Cloudflare Access token has no claims.');
  }
  return /** @type {Record<string, any>} */ (claims);
}

/**
 * A name for the log: the e-mail of a person, the common name of a service
 * token, or the subject.
 *
 * @param {Record<string, any>} claims
 * @returns {string}
 */
function describeIdentity(claims) {
  return String(claims.email || claims.common_name || claims.sub || 'unknown');
}

/** For tests: forget the cached keys. */
function resetKeyCache() {
  keyCache = null;
  lastFetchAttempt = 0;
}

module.exports = {
  ACCESS_TOKEN_HEADER,
  ACCESS_LOGOUT_PATH,
  normalizeTeamDomain,
  getConfigErrors,
  getSettings,
  isEnabled,
  readAccessToken,
  verifyAccessToken,
  describeIdentity,
  resetKeyCache,
};
