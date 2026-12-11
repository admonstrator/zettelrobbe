// @ts-check
'use strict';

/**
 * Passkeys (WebAuthn): signing in without the password and without the
 * authenticator code (see E42), and adding and removing them in the settings.
 *
 * The relying party is the host the browser sees: the passkey belongs to that
 * host name, and the browser's origin must match it. Behind a proxy that means
 * trust proxy has to pass the forwarded host and protocol through, like it
 * does for the Secure cookie flag.
 *
 * A ceremony's challenge lives on the server, under a random handle that the
 * browser holds in a short-lived cookie, and is used once. The app runs as a
 * single process, so memory is enough.
 */

const crypto = require('crypto');
const {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} = require('@simplewebauthn/server');
const documentModel = require('../models/document.js');
const { isHttpsRequest, shouldUseSecureCookies } = require('./sessionCookie');

const RP_NAME = 'Zettelrobbe';
/** Cookie that holds the handle of the pending ceremony. */
const PASSKEY_CHALLENGE_COOKIE = 'zr_passkey';
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_PENDING = 500;
const MAX_NAME_LENGTH = 60;

/**
 * @typedef {'login'|'register'} Purpose
 * @typedef {{ challenge: string, purpose: Purpose, userId: number|null, expires: number }} Pending
 */

/** @type {Map<string, Pending>} */
const pending = new Map();

/** Drops expired ceremonies, and the oldest ones beyond MAX_PENDING. */
function prunePending() {
  const now = Date.now();
  for (const [handle, entry] of pending) {
    if (entry.expires <= now) pending.delete(handle);
  }
  while (pending.size > MAX_PENDING) {
    const oldest = pending.keys().next().value;
    if (oldest === undefined) break;
    pending.delete(oldest);
  }
}

/**
 * The relying party of a request: rpID is the host name, origin the scheme,
 * host and port the browser used.
 *
 * @param {import('express').Request} req
 * @returns {{ rpID: string, origin: string }}
 */
function relyingParty(req) {
  const scheme = isHttpsRequest(req) ? 'https' : 'http';
  return { rpID: req.hostname, origin: `${scheme}://${req.host}` };
}

/**
 * Remembers a challenge and hands the browser its handle.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {Pending} entry
 * @returns {void}
 */
function rememberChallenge(req, res, entry) {
  prunePending();
  const handle = crypto.randomBytes(24).toString('base64url');
  pending.set(handle, entry);
  res.cookie(PASSKEY_CHALLENGE_COOKIE, handle, {
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    sameSite: 'strict',
    path: '/',
    maxAge: CHALLENGE_TTL_MS,
  });
}

/**
 * Takes the pending ceremony of this browser, once. Null when there is none,
 * it expired, or it was started for another purpose.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {Purpose} purpose
 * @returns {Pending|null}
 */
function takeChallenge(req, res, purpose) {
  const handle = req.cookies?.[PASSKEY_CHALLENGE_COOKIE];
  res.clearCookie(PASSKEY_CHALLENGE_COOKIE, { path: '/' });
  if (typeof handle !== 'string' || !handle) return null;
  const entry = pending.get(handle);
  pending.delete(handle);
  if (!entry || entry.expires <= Date.now() || entry.purpose !== purpose) {
    return null;
  }
  return entry;
}

/**
 * True when at least one passkey exists, so the login page offers the button.
 *
 * @returns {boolean}
 */
function hasAnyPasskey() {
  try {
    return documentModel.countPasskeys() > 0;
  } catch {
    return false;
  }
}

/**
 * Options for signing in. No credentials are listed: the browser offers the
 * passkeys it holds for this host (discoverable credentials).
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
async function startLogin(req, res) {
  const { rpID } = relyingParty(req);
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: 'required',
  });
  rememberChallenge(req, res, {
    challenge: options.challenge,
    purpose: 'login',
    userId: null,
    expires: Date.now() + CHALLENGE_TTL_MS,
  });
  return options;
}

/**
 * Checks a sign-in and returns the account it opens, or throws.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {any} response - the browser's AuthenticationResponseJSON
 * @returns {Promise<Record<string, any>>} the user row
 */
async function finishLogin(req, res, response) {
  const entry = takeChallenge(req, res, 'login');
  if (!entry) {
    throw new Error('The passkey request expired. Please try again.');
  }
  const credentialId = typeof response?.id === 'string' ? response.id : '';
  const passkey = credentialId
    ? documentModel.getPasskeyByCredentialId(credentialId)
    : null;
  if (!passkey) {
    throw new Error('This passkey is not registered with Zettelrobbe.');
  }

  const { rpID, origin } = relyingParty(req);
  const verification = await verifyAuthenticationResponse({
    response,
    expectedChallenge: entry.challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
    credential: {
      id: passkey.credentialId,
      publicKey: passkey.publicKey,
      counter: passkey.counter,
      transports: passkey.transports,
    },
  });
  if (!verification.verified) {
    throw new Error('The passkey could not be verified.');
  }
  documentModel.recordPasskeyUse(
    passkey.credentialId,
    verification.authenticationInfo.newCounter
  );

  const users = await documentModel.getUsers();
  const user = users.find(
    (/** @type {any} */ row) => Number(row.id) === passkey.userId
  );
  if (!user) {
    throw new Error('The account of this passkey no longer exists.');
  }
  return user;
}

/**
 * Options for adding a passkey to the signed-in account. The caller has
 * checked the current password (see E42).
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {{ id: number, username: string }} user
 */
async function startRegistration(req, res, user) {
  const { rpID } = relyingParty(req);
  const existing = documentModel.listPasskeys(user.id);
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID,
    userName: user.username,
    userID: new TextEncoder().encode(`zettelrobbe-user-${user.id}`),
    attestationType: 'none',
    excludeCredentials: existing.map((/** @type {any} */ passkey) => ({
      id: passkey.credentialId,
      transports: passkey.transports,
    })),
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'required',
    },
  });
  rememberChallenge(req, res, {
    challenge: options.challenge,
    purpose: 'register',
    userId: Number(user.id),
    expires: Date.now() + CHALLENGE_TTL_MS,
  });
  return options;
}

/**
 * The name a passkey is listed under: trimmed, shortened, never empty.
 *
 * @param {unknown} value
 * @returns {string}
 */
function normalizeName(value) {
  const text = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return text || 'Passkey';
}

/**
 * Checks the browser's answer and stores the new passkey.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {{ id: number }} user
 * @param {any} response - the browser's RegistrationResponseJSON
 * @param {unknown} name
 * @returns {Promise<{ id: number, name: string }>}
 */
async function finishRegistration(req, res, user, response, name) {
  const entry = takeChallenge(req, res, 'register');
  if (!entry || entry.userId !== Number(user.id)) {
    throw new Error('The passkey request expired. Please start again.');
  }
  const { rpID, origin } = relyingParty(req);
  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge: entry.challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
  });
  if (!verification.verified) {
    throw new Error('The passkey could not be verified.');
  }
  const { credential } = verification.registrationInfo;
  if (documentModel.getPasskeyByCredentialId(credential.id)) {
    throw new Error('This passkey is already registered.');
  }
  const label = normalizeName(name);
  const id = documentModel.addPasskey({
    userId: Number(user.id),
    credentialId: credential.id,
    publicKey: credential.publicKey,
    counter: credential.counter,
    transports: credential.transports || [],
    name: label,
  });
  return { id, name: label };
}

/**
 * The passkeys of an account, without key material.
 *
 * @param {number} userId
 * @returns {Array<{ id: number, name: string, createdAt: string, lastUsedAt: string|null }>}
 */
function listForUser(userId) {
  return documentModel
    .listPasskeys(userId)
    .map((/** @type {any} */ passkey) => ({
      id: passkey.id,
      name: passkey.name,
      createdAt: sqliteTimeToIso(passkey.createdAt) || '',
      lastUsedAt: sqliteTimeToIso(passkey.lastUsedAt),
    }));
}

/**
 * SQLite's CURRENT_TIMESTAMP ("2026-12-11 08:00:00", UTC) as ISO 8601.
 *
 * @param {string|null|undefined} value
 * @returns {string|null}
 */
function sqliteTimeToIso(value) {
  if (!value) return null;
  const text = String(value);
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text)
    ? `${text.replace(' ', 'T')}Z`
    : text;
}

/**
 * @param {number} userId
 * @param {number} id
 * @returns {boolean} whether a passkey was removed
 */
function removeForUser(userId, id) {
  return documentModel.deletePasskey(userId, id);
}

module.exports = {
  PASSKEY_CHALLENGE_COOKIE,
  relyingParty,
  hasAnyPasskey,
  startLogin,
  finishLogin,
  startRegistration,
  finishRegistration,
  normalizeName,
  listForUser,
  removeForUser,
  sqliteTimeToIso,
};
