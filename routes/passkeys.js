'use strict';

/**
 * Passkeys (see E42).
 *
 *   POST   /auth/passkey/options          Start a passkey sign-in (public)
 *   POST   /auth/passkey/verify           Finish it and open a session (public)
 *   GET    /api/settings/passkeys         List the passkeys of the signed-in account
 *   POST   /api/settings/passkeys/options Start adding a passkey (asks for the password)
 *   POST   /api/settings/passkeys         Finish adding it
 *   DELETE /api/settings/passkeys/:id     Remove one
 */

const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const documentModel = require('../models/document.js');
const { isAuthenticated } = require('./auth.js');
const { getAuthenticatedSettingsUsername } = require('../middleware/authGate');
const { issueSessionCookie } = require('../services/sessionCookie');
const passkeyService = require('../services/passkeyService');
const config = require('../config/config.js');

const router = express.Router();

// A WebAuthn response is a few kilobytes; nothing larger is read.
const JSON_BODY_OPTIONS = Object.freeze({ limit: '64kb' });
const jsonBody = express.json(JSON_BODY_OPTIONS);

// Same budget as the password form: both start a sign-in.
const passkeyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: parseInt(process.env.LOGIN_RATE_LIMIT_MAX || '10', 10) * 2,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({
      success: false,
      error: 'Too many sign-in attempts. Please wait a few minutes.',
    }),
});
// Named so the route table fixture shows which limiter guards a route.
Object.defineProperty(passkeyLimiter, 'name', { value: 'passkeyLimiter' });

/**
 * The signed-in account of a settings request, or null after answering.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
async function settingsUser(req, res) {
  const username = getAuthenticatedSettingsUsername(req);
  if (!username) {
    res.status(403).json({
      success: false,
      error: 'Passkeys can only be managed in a signed-in session.',
    });
    return null;
  }
  const user = await documentModel.getUser(username);
  if (!user) {
    res.status(404).json({ success: false, error: 'User not found.' });
    return null;
  }
  return user;
}

/**
 * @swagger
 * /auth/passkey/options:
 *   post:
 *     summary: Start signing in with a passkey
 *     description: |
 *       Returns WebAuthn request options (PublicKeyCredentialRequestOptionsJSON) for the
 *       browser and sets a short-lived cookie that ties the challenge to this browser.
 *       No credentials are listed: the browser offers the passkeys it holds for this host.
 *       Requires the CSRF token like every other POST.
 *     tags:
 *       - Authentication
 *     responses:
 *       200:
 *         description: Request options for navigator.credentials.get()
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   description: PublicKeyCredentialRequestOptionsJSON
 *       404:
 *         description: No passkey is registered
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *       429:
 *         description: Too many sign-in attempts
 *       500:
 *         description: Server error
 */
router.post('/auth/passkey/options', passkeyLimiter, async (req, res) => {
  try {
    if (!passkeyService.hasAnyPasskey()) {
      return res
        .status(404)
        .json({ success: false, error: 'No passkey is registered.' });
    }
    const options = await passkeyService.startLogin(req, res);
    return res.json({ success: true, data: options });
  } catch (error) {
    console.error('[ERROR] POST /auth/passkey/options:', error);
    return res
      .status(500)
      .json({ success: false, error: 'Could not start the passkey sign-in.' });
  }
});

/**
 * @swagger
 * /auth/passkey/verify:
 *   post:
 *     summary: Finish signing in with a passkey
 *     description: |
 *       Verifies the browser's assertion (AuthenticationResponseJSON) against the challenge
 *       from /auth/passkey/options and the stored public key. On success the session cookie
 *       is set; a passkey replaces both the password and the authenticator code.
 *     tags:
 *       - Authentication
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             description: AuthenticationResponseJSON from navigator.credentials.get()
 *     responses:
 *       200:
 *         description: Signed in; the session cookie is set
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     redirect:
 *                       type: string
 *                       example: /dashboard
 *       401:
 *         description: The passkey was refused or the request expired
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *       429:
 *         description: Too many sign-in attempts
 *       500:
 *         description: Server error
 */
router.post(
  '/auth/passkey/verify',
  passkeyLimiter,
  jsonBody,
  async (req, res) => {
    const jwtSecret = config.getJwtSecret();
    if (!jwtSecret) {
      return res.status(500).json({
        success: false,
        error: 'Server misconfiguration: JWT secret missing.',
      });
    }
    let user;
    try {
      user = await passkeyService.finishLogin(req, res, req.body);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Passkey sign-in failed.';
      console.warn('[FAILED LOGIN] Passkey sign-in refused:', message);
      return res.status(401).json({
        success: false,
        error: 'The passkey was not accepted. Please try again.',
      });
    }
    try {
      issueSessionCookie(req, res, user, jwtSecret);
      console.log('[LOGIN] Passkey sign-in for user:', user.username);
      return res.json({ success: true, data: { redirect: '/dashboard' } });
    } catch (error) {
      console.error('[ERROR] POST /auth/passkey/verify:', error);
      return res
        .status(500)
        .json({ success: false, error: 'Could not complete the login.' });
    }
  }
);

/**
 * @swagger
 * /api/settings/passkeys:
 *   get:
 *     summary: List the passkeys of the signed-in account
 *     tags:
 *       - Settings
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: The passkeys, without key material
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: integer
 *                       name:
 *                         type: string
 *                       createdAt:
 *                         type: string
 *                       lastUsedAt:
 *                         type: string
 *                         nullable: true
 *       403:
 *         description: Not a signed-in session (an API key cannot manage passkeys)
 *       500:
 *         description: Server error
 *   post:
 *     summary: Finish adding a passkey
 *     description: |
 *       Verifies the browser's RegistrationResponseJSON against the challenge from
 *       /api/settings/passkeys/options and stores the passkey under the given name.
 *     tags:
 *       - Settings
 *     security:
 *       - BearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - response
 *             properties:
 *               name:
 *                 type: string
 *                 description: Label shown in the list; at most 60 characters
 *                 example: MacBook
 *               response:
 *                 type: object
 *                 description: RegistrationResponseJSON from navigator.credentials.create()
 *     responses:
 *       200:
 *         description: Passkey added
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                 data:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: integer
 *                     name:
 *                       type: string
 *       400:
 *         description: The passkey could not be verified or the request expired
 *       403:
 *         description: Not a signed-in session
 *       500:
 *         description: Server error
 */
router.get('/api/settings/passkeys', isAuthenticated, async (req, res) => {
  try {
    const user = await settingsUser(req, res);
    if (!user) return undefined;
    return res.json({
      success: true,
      data: passkeyService.listForUser(Number(user.id)),
    });
  } catch (error) {
    console.error('[ERROR] GET /api/settings/passkeys:', error);
    return res
      .status(500)
      .json({ success: false, error: 'Could not load the passkeys.' });
  }
});

/**
 * @swagger
 * /api/settings/passkeys/options:
 *   post:
 *     summary: Start adding a passkey to the signed-in account
 *     description: |
 *       Checks the current password and returns WebAuthn creation options
 *       (PublicKeyCredentialCreationOptionsJSON). The challenge is tied to this browser
 *       by a short-lived cookie.
 *     tags:
 *       - Settings
 *     security:
 *       - BearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - currentPassword
 *             properties:
 *               currentPassword:
 *                 type: string
 *     responses:
 *       200:
 *         description: Creation options for navigator.credentials.create()
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   description: PublicKeyCredentialCreationOptionsJSON
 *       400:
 *         description: Current password missing
 *       401:
 *         description: Current password is invalid
 *       403:
 *         description: Not a signed-in session
 *       500:
 *         description: Server error
 */
router.post(
  '/api/settings/passkeys/options',
  isAuthenticated,
  express.json(),
  async (req, res) => {
    try {
      const user = await settingsUser(req, res);
      if (!user) return undefined;
      // See E42: adding a passkey asks for the current password.
      const currentPassword = String(req.body?.currentPassword || '');
      if (!currentPassword.trim()) {
        return res
          .status(400)
          .json({ success: false, error: 'Current password is required.' });
      }
      const valid =
        Boolean(user.password) &&
        (await bcrypt.compare(currentPassword, user.password));
      if (!valid) {
        return res
          .status(401)
          .json({ success: false, error: 'Current password is invalid.' });
      }
      const options = await passkeyService.startRegistration(req, res, user);
      return res.json({ success: true, data: options });
    } catch (error) {
      console.error('[ERROR] POST /api/settings/passkeys/options:', error);
      return res
        .status(500)
        .json({ success: false, error: 'Could not start adding a passkey.' });
    }
  }
);

router.post(
  '/api/settings/passkeys',
  isAuthenticated,
  jsonBody,
  async (req, res) => {
    let user;
    try {
      user = await settingsUser(req, res);
      if (!user) return undefined;
    } catch (error) {
      console.error('[ERROR] POST /api/settings/passkeys:', error);
      return res
        .status(500)
        .json({ success: false, error: 'Could not add the passkey.' });
    }
    try {
      const added = await passkeyService.finishRegistration(
        req,
        res,
        user,
        req.body?.response,
        req.body?.name
      );
      console.log('[INFO] Passkey added for user:', user.username);
      return res.json({
        success: true,
        message: `Passkey "${added.name}" added.`,
        data: added,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not add the passkey.';
      console.warn('[WARN] Passkey registration refused:', message);
      return res.status(400).json({ success: false, error: message });
    }
  }
);

/**
 * @swagger
 * /api/settings/passkeys/{id}:
 *   delete:
 *     summary: Remove a passkey of the signed-in account
 *     tags:
 *       - Settings
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Passkey removed
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *       400:
 *         description: Invalid ID
 *       403:
 *         description: Not a signed-in session
 *       404:
 *         description: No such passkey on this account
 *       500:
 *         description: Server error
 */
router.delete(
  '/api/settings/passkeys/:id',
  isAuthenticated,
  async (req, res) => {
    try {
      const user = await settingsUser(req, res);
      if (!user) return undefined;
      const id = Number.parseInt(String(req.params.id), 10);
      if (!Number.isInteger(id) || id <= 0) {
        return res
          .status(400)
          .json({ success: false, error: 'Invalid passkey ID.' });
      }
      if (!passkeyService.removeForUser(Number(user.id), id)) {
        return res
          .status(404)
          .json({ success: false, error: 'Passkey not found.' });
      }
      console.log('[INFO] Passkey removed for user:', user.username);
      return res.json({ success: true, message: 'Passkey removed.' });
    } catch (error) {
      console.error('[ERROR] DELETE /api/settings/passkeys/:id:', error);
      return res
        .status(500)
        .json({ success: false, error: 'Could not remove the passkey.' });
    }
  }
);

module.exports = router;
