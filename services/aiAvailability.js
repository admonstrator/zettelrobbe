// @ts-check
'use strict';

/**
 * Whether the AI provider can be reached at all, and what happens while it
 * cannot (issue #451).
 *
 * A document whose analysis failed because the provider did not answer has
 * nothing wrong with it. Such a failure used to be recorded like any other:
 * the document went to the failed list on its first try and stayed there
 * until someone reset it by hand. A provider that comes up a few minutes
 * after Zettelrobbe, as after a host restart, left every document of that
 * scan behind.
 *
 * Two kinds of failure can mean "the provider is not there":
 *
 * - connect: the connection was refused, or the host could not be found or
 *   reached. The request never got to the provider, so it cannot be about
 *   the document, and nothing else is asked.
 * - transport: a timeout, a dropped connection, a 502/503/504, an SDK's
 *   "Connection error.". One document can cause these too (a large one that
 *   runs into the timeout, a model that crashes on it), so the provider's
 *   status endpoint is asked as well. Only when that fails the same way is
 *   the provider counted as gone; when it answers, the failure belongs to
 *   the document and is recorded as before.
 *
 * While the provider is gone, the scan, the webhook queue and the OCR run
 * stop and leave their documents as they are. whenAvailable() asks the
 * status endpoint with growing pauses and runs what was registered once it
 * answers. Nothing here counts against a document's attempts.
 */

const { classifyFailure, FAILURE_KINDS } = require('./modelFailure');

/**
 * Codes of a request that never reached the provider: refused, no such
 * host, no route, or no connection within the connect timeout. Before issue
 * #451 the services' errorCode ended up as failed_reason; migration 19 in
 * models/document.js took those rows off the failed list.
 */
const CONNECT_CODES = Object.freeze([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/** Pauses between two looks at a provider that is gone; the last repeats. */
const RECHECK_DELAYS_MS = Object.freeze([30000, 60000, 120000, 300000]);

/** The code of the error the pipeline throws while the provider is gone. */
const UNAVAILABLE_CODE = 'AI_PROVIDER_UNAVAILABLE';
/**
 * The code an OCR run puts on its error when the OCR provider could not be
 * reached at all. The run leaves the queue row pending, without a failure
 * row; services/mistralOcrService.js sets it, the OCR drain reads it.
 */
const OCR_UNAVAILABLE_CODE = 'OCR_PROVIDER_UNAVAILABLE';

/**
 * An analysis result ({ error, errorCode }), an Error, or a message.
 *
 * @typedef {string | Record<string, any> | null | undefined} FailureLike
 */

/**
 * The code a failure carries, upper case, '' when it carries none.
 *
 * @param {FailureLike} failure
 * @returns {string}
 */
function codeOf(failure) {
  if (!failure || typeof failure !== 'object') return '';
  return String(
    failure.errorCode ?? failure.code ?? failure.cause?.code ?? ''
  ).toUpperCase();
}

/**
 * @param {FailureLike} failure
 * @returns {string}
 */
function messageOf(failure) {
  if (typeof failure === 'string') return failure;
  if (!failure || typeof failure !== 'object') return '';
  return String(failure.error ?? failure.message ?? '');
}

/**
 * Whether a failure can mean the provider is gone: 'connect' when the
 * request never reached it, 'transport' when it may have, null when the
 * provider answered (a refusal, an unreadable answer, a bad key).
 *
 * @param {FailureLike} failure
 * @returns {'connect'|'transport'|null}
 */
function failureClass(failure) {
  const code = codeOf(failure);
  if (CONNECT_CODES.includes(code)) return 'connect';
  const message = messageOf(failure);
  if (!message && !code) return null;
  const subject =
    failure && typeof failure === 'object'
      ? {
          message,
          code: code || undefined,
          name: failure.name,
          status: failure.status,
          statusCode: failure.statusCode,
          response: failure.response,
          failureKind: failure.failureKind,
        }
      : message;
  return classifyFailure(subject).kind === FAILURE_KINDS.UNREACHABLE
    ? 'transport'
    : null;
}

class AiAvailability {
  constructor() {
    /** @type {string|null} when the provider was found gone, null while it answers */
    this.unavailableSince = null;
    /** @type {string|null} the failure that said so */
    this.lastError = null;
    /** @type {Map<string, () => unknown>} what runs once the provider answers */
    this.waiting = new Map();
    /** @type {ReturnType<typeof setTimeout>|null} */
    this.timer = null;
    /** looks at the provider since it was found gone */
    this.rechecks = 0;
    /**
     * The service whose status endpoint is asked. A function so the factory
     * is read per call (the provider follows the settings); tests replace it.
     *
     * @type {() => { checkStatus: () => Promise<any> }}
     */
    this.serviceProvider = () => require('./aiServiceFactory').getService();
    this.CONNECT_CODES = CONNECT_CODES;
    this.RECHECK_DELAYS_MS = RECHECK_DELAYS_MS;
    this.OCR_UNAVAILABLE_CODE = OCR_UNAVAILABLE_CODE;
  }

  /**
   * @param {FailureLike} failure
   * @returns {'connect'|'transport'|null}
   */
  failureClass(failure) {
    return failureClass(failure);
  }

  /**
   * Whether a failed request means the provider is gone. Asks the status
   * endpoint only for a failure that may also come from the document.
   *
   * @param {FailureLike} failure
   * @returns {Promise<boolean>}
   */
  async isUnavailable(failure) {
    const kind = failureClass(failure);
    if (kind === 'connect') return true;
    if (kind === 'transport') return !(await this.probe());
    return false;
  }

  /**
   * Whether the provider answers its status endpoint. An endpoint that
   * answers with an error (unknown model, rejected key, no model list on
   * this server) counts as answering: the provider is there, and pausing
   * would wait for something that never changes.
   *
   * @returns {Promise<boolean>}
   */
  async probe() {
    try {
      const status = await this.serviceProvider().checkStatus();
      if (status && status.status === 'ok') return true;
      return (
        failureClass({ error: status?.error, errorCode: status?.errorCode }) ===
        null
      );
    } catch (error) {
      return failureClass(/** @type {any} */ (error)) === null;
    }
  }

  /**
   * Records that the provider is gone. Logs once per outage.
   *
   * @param {string} reason - the failure, as the log and the scan health show it
   * @returns {void}
   */
  markUnavailable(reason) {
    if (!this.unavailableSince) {
      this.unavailableSince = new Date().toISOString();
      console.warn(
        `[AI] The AI provider is not reachable (${reason}). Documents are left as they are and processed once it answers again.`
      );
    }
    this.lastError = reason;
  }

  /**
   * Records that the provider answered, and resumes whatever waits for it:
   * an analysis that worked is as good an answer as the status endpoint.
   *
   * @returns {void}
   */
  markAvailable() {
    if (this.unavailableSince) {
      console.info(
        `[AI] The AI provider answers again (not reachable since ${this.unavailableSince}).`
      );
    }
    this.unavailableSince = null;
    this.lastError = null;
    this.rechecks = 0;
    if (this.waiting.size > 0) this.resumeWaiting();
  }

  /**
   * Runs `callback` once the provider answers its status endpoint again.
   * One callback per key: a second registration replaces the first.
   *
   * @param {string} key - who is waiting ('scan', 'webhook-queue', ...)
   * @param {() => unknown} callback
   * @returns {void}
   */
  whenAvailable(key, callback) {
    this.waiting.set(key, callback);
    if (!this.timer) this.scheduleRecheck();
  }

  /** @returns {void} */
  scheduleRecheck() {
    const delays = RECHECK_DELAYS_MS;
    const delay = delays[Math.min(this.rechecks, delays.length - 1)];
    this.rechecks += 1;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.recheck().catch((/** @type {Error} */ error) => {
        console.error(`[AI] Checking the AI provider failed: ${error.message}`);
      });
    }, delay);
    // Waiting for the provider never keeps the process alive on its own.
    this.timer.unref?.();
  }

  /**
   * One look at the provider: runs the waiting callbacks when it answers,
   * otherwise schedules the next look.
   *
   * @returns {Promise<void>}
   */
  async recheck() {
    if (await this.probe()) {
      this.markAvailable();
    } else if (this.waiting.size > 0 && !this.timer) {
      this.scheduleRecheck();
    }
  }

  /**
   * Runs and forgets the waiting callbacks, and stops looking.
   *
   * @returns {void}
   */
  resumeWaiting() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.rechecks = 0;
    const callbacks = [...this.waiting.entries()];
    this.waiting.clear();
    for (const [key, callback] of callbacks) {
      // Detached: a scan that starts here must not hold up the queue.
      Promise.resolve()
        .then(callback)
        .catch((/** @type {Error} */ error) => {
          console.error(
            `[AI] Resuming ${key} after the AI provider came back failed: ${error.message}`
          );
        });
    }
  }

  /**
   * The error the pipeline throws while the provider is gone. Callers tell
   * it apart with isUnavailableError() and leave the document as it is.
   *
   * @param {string} reason
   * @returns {Error & { code: string }}
   */
  unavailableError(reason) {
    const error = /** @type {Error & { code: string }} */ (
      new Error(`The AI provider is not reachable: ${reason}`)
    );
    error.name = 'AiProviderUnavailableError';
    error.code = UNAVAILABLE_CODE;
    return error;
  }

  /**
   * @param {unknown} error
   * @returns {boolean}
   */
  isUnavailableError(error) {
    return (
      typeof error === 'object' &&
      error !== null &&
      /** @type {{ code?: unknown }} */ (error).code === UNAVAILABLE_CODE
    );
  }

  /**
   * Whether an OCR or analysis run stopped because a provider did not
   * answer, rather than because of the document.
   *
   * @param {unknown} error
   * @returns {boolean}
   */
  isProviderGoneError(error) {
    return (
      this.isUnavailableError(error) ||
      (typeof error === 'object' &&
        error !== null &&
        /** @type {{ code?: unknown }} */ (error).code === OCR_UNAVAILABLE_CODE)
    );
  }

  /** Back to the state at start. Test helper. */
  reset() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.unavailableSince = null;
    this.lastError = null;
    this.waiting.clear();
    this.rechecks = 0;
    this.serviceProvider = () => require('./aiServiceFactory').getService();
  }
}

module.exports = new AiAvailability();
