/**
 * The browser half of passkeys (see E42): turns the JSON options the server
 * sends into what navigator.credentials expects, and the credential the
 * browser returns into JSON for the server. Uses the browser's own
 * conversions where it has them and does the base64url work by hand where it
 * does not.
 */

/** @param {string} value base64url */
function toBuffer(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** @param {ArrayBuffer|null|undefined} buffer */
function toBase64url(buffer) {
  if (!buffer) return undefined;
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

const descriptor = (item) => ({ ...item, id: toBuffer(item.id) });

/** True when this browser can use passkeys on this page at all. */
export function passkeysSupported() {
  return (
    typeof window.PublicKeyCredential === 'function' &&
    window.isSecureContext &&
    Boolean(navigator.credentials)
  );
}

function credentialToJSON(credential) {
  if (typeof credential.toJSON === 'function') return credential.toJSON();
  const { response } = credential;
  const json = {
    id: credential.id,
    rawId: toBase64url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment || undefined,
    clientExtensionResults: credential.getClientExtensionResults?.() || {},
    response: { clientDataJSON: toBase64url(response.clientDataJSON) },
  };
  if (response.attestationObject) {
    json.response.attestationObject = toBase64url(response.attestationObject);
    json.response.transports = response.getTransports?.() || [];
  } else {
    json.response.authenticatorData = toBase64url(response.authenticatorData);
    json.response.signature = toBase64url(response.signature);
    json.response.userHandle = toBase64url(response.userHandle);
  }
  return json;
}

/**
 * Asks the browser for a passkey to sign in with.
 *
 * @param {object} options PublicKeyCredentialRequestOptionsJSON
 */
export async function getPasskey(options) {
  const publicKey =
    typeof PublicKeyCredential.parseRequestOptionsFromJSON === 'function'
      ? PublicKeyCredential.parseRequestOptionsFromJSON(options)
      : {
          ...options,
          challenge: toBuffer(options.challenge),
          allowCredentials: (options.allowCredentials || []).map(descriptor),
        };
  const credential = await navigator.credentials.get({ publicKey });
  return credentialToJSON(credential);
}

/**
 * Asks the browser to create a passkey.
 *
 * @param {object} options PublicKeyCredentialCreationOptionsJSON
 */
export async function createPasskey(options) {
  const publicKey =
    typeof PublicKeyCredential.parseCreationOptionsFromJSON === 'function'
      ? PublicKeyCredential.parseCreationOptionsFromJSON(options)
      : {
          ...options,
          challenge: toBuffer(options.challenge),
          user: { ...options.user, id: toBuffer(options.user.id) },
          excludeCredentials: (options.excludeCredentials || []).map(
            descriptor
          ),
        };
  const credential = await navigator.credentials.create({ publicKey });
  return credentialToJSON(credential);
}

/**
 * A sentence for a failed browser prompt. Cancelling is not an error worth
 * more than a short note.
 *
 * @param {unknown} error
 */
export function describeWebauthnError(error) {
  const name = error && typeof error === 'object' ? error.name : '';
  if (name === 'NotAllowedError' || name === 'AbortError') {
    return 'The passkey prompt was cancelled or timed out.';
  }
  if (name === 'InvalidStateError') {
    return 'This device already holds a passkey for this account.';
  }
  if (name === 'SecurityError') {
    return 'Passkeys need HTTPS (or localhost) and a host name that matches this page.';
  }
  return error instanceof Error && error.message
    ? error.message
    : 'The passkey prompt failed.';
}
