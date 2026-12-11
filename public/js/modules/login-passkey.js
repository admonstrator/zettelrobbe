/**
 * Login page: signing in with a passkey (see E42).
 */

import {
  passkeysSupported,
  getPasskey,
  describeWebauthnError,
} from './webauthn.js';

async function postJson(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.success) {
    throw new Error(payload.error || `Request failed (${response.status}).`);
  }
  return payload.data;
}

export default function loginPasskey(root, { toast }) {
  const button = root.querySelector('[data-passkey-button]');
  const label = root.querySelector('[data-passkey-label]');
  if (!button) return;

  if (!passkeysSupported()) {
    button.disabled = true;
    button.title = 'This browser or connection cannot use passkeys.';
    return;
  }

  const idleText = label?.textContent || '';

  button.addEventListener('click', async () => {
    button.disabled = true;
    if (label) label.textContent = 'Waiting for your passkey…';
    try {
      const options = await postJson('/auth/passkey/options');
      let assertion;
      try {
        assertion = await getPasskey(options);
      } catch (error) {
        throw new Error(describeWebauthnError(error), { cause: error });
      }
      const result = await postJson('/auth/passkey/verify', assertion);
      window.location.assign(result?.redirect || '/dashboard');
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), {
        tone: 'danger',
      });
      button.disabled = false;
      if (label) label.textContent = idleText;
    }
  });
}
