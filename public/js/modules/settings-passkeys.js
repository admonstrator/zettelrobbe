/**
 * Settings › Account: the passkeys of the signed-in account (see E42). Lists
 * them, adds one after the current password, removes one. Nothing here is
 * part of the settings form or its save.
 */

import {
  passkeysSupported,
  createPasskey,
  describeWebauthnError,
} from './webauthn.js';
import { formatDateTime } from './date-format.js';

const API = '/api/settings/passkeys';

async function request(url, { method = 'GET', body } = {}) {
  const response = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body
      ? { 'Content-Type': 'application/json', Accept: 'application/json' }
      : { Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.success) {
    throw new Error(payload.error || `Request failed (${response.status}).`);
  }
  return payload;
}

export default function settingsPasskeys(root, { toast, confirmDialog }) {
  const list = root.querySelector('[data-passkey-list]');
  const empty = root.querySelector('[data-passkey-empty]');
  const addButton = root.querySelector('[data-passkey-add]');
  const nameInput = root.querySelector('#passkeyName');
  const passwordInput = root.querySelector('#passkeyCurrentPassword');
  if (!list || !addButton) return;

  const describeUse = (passkey) =>
    passkey.lastUsedAt
      ? `Last used ${formatDateTime(passkey.lastUsedAt, { fallback: passkey.lastUsedAt })}`
      : `Added ${formatDateTime(passkey.createdAt, { fallback: passkey.createdAt })}, not used yet`;

  function render(passkeys) {
    list.replaceChildren();
    for (const passkey of passkeys) {
      const item = document.createElement('li');
      item.className = 'zr-row zr-row--between zr-row--wrap';

      const text = document.createElement('div');
      const name = document.createElement('p');
      name.className = 'zr-field__name';
      name.textContent = passkey.name;
      const hint = document.createElement('p');
      hint.className = 'zr-field__hint';
      hint.textContent = describeUse(passkey);
      text.append(name, hint);

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'zr-btn zr-btn--ghost zr-btn--sm';
      remove.innerHTML =
        '<svg class="zr-icon zr-icon--sm" aria-hidden="true"><use href="/icons.svg#i-trash"/></svg><span>Remove</span>';
      remove.setAttribute('aria-label', `Remove passkey ${passkey.name}`);
      remove.addEventListener('click', () => removePasskey(passkey));

      item.append(text, remove);
      list.append(item);
    }
    if (empty) empty.classList.toggle('hidden', passkeys.length > 0);
  }

  async function load() {
    try {
      const payload = await request(API);
      render(payload.data || []);
    } catch (error) {
      toast(error.message, { tone: 'danger' });
    }
  }

  async function removePasskey(passkey) {
    const confirmed = await confirmDialog({
      title: 'Remove this passkey?',
      body: `"${passkey.name}" can no longer sign in to Zettelrobbe. The passkey itself stays on the device until you delete it there.`,
      confirmLabel: 'Remove',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      const payload = await request(`${API}/${passkey.id}`, {
        method: 'DELETE',
      });
      toast(payload.message || 'Passkey removed.', { tone: 'ok' });
      await load();
    } catch (error) {
      toast(error.message, { tone: 'danger' });
    }
  }

  if (!passkeysSupported()) {
    addButton.disabled = true;
    addButton.title =
      'This browser or connection cannot create passkeys (HTTPS or localhost is needed).';
  }

  addButton.addEventListener('click', async () => {
    addButton.disabled = true;
    try {
      const { data: options } = await request(`${API}/options`, {
        method: 'POST',
        body: { currentPassword: passwordInput?.value || '' },
      });
      let response;
      try {
        response = await createPasskey(options);
      } catch (error) {
        throw new Error(describeWebauthnError(error), { cause: error });
      }
      const payload = await request(API, {
        method: 'POST',
        body: { name: nameInput?.value || '', response },
      });
      toast(payload.message || 'Passkey added.', { tone: 'ok' });
      if (nameInput) nameInput.value = '';
      if (passwordInput) passwordInput.value = '';
      await load();
    } catch (error) {
      toast(error.message, { tone: 'danger' });
    } finally {
      addButton.disabled = !passkeysSupported();
    }
  });

  load();
}
