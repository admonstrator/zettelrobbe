const path = require('path');
const fs = require('fs');
const { stripTrailingSlashes } = require('../services/serviceUtils');
const { normalizeOcrBeforeAiMode } = require('../services/ocrBeforeAi');
const currentDir = decodeURIComponent(process.cwd());
const envPath = path.join(currentDir, 'data', '.env');
const migratedEnvPath = path.join(currentDir, 'data', '.env.migrated');
const runtimeOverridesPath = path.join(
  currentDir,
  'data',
  'runtime-overrides.json'
);
const CONFIG_SOURCE_MODE = String(
  process.env.CONFIG_SOURCE_MODE || 'runtime-first'
)
  .trim()
  .toLowerCase();
const LEGACY_CONFIG_SOURCE_MODE = 'legacy';
// Keys baked into the Dockerfile image via ENV — these are image defaults,
// not operator-injected values, so they must never be treated as locked.
const DOCKERFILE_BAKED_KEYS = new Set([
  'NODE_ENV',
  'LOG_LEVEL',
  'ANONYMIZED_TELEMETRY',
  'PAPERLESS_AI_COMMIT_SHA',
]);
const LOG_LEVEL_WEIGHTS = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};
const VALID_LOG_LEVELS = Object.keys(LOG_LEVEL_WEIGHTS);

/* The date formats the interface offers. A locale's own idea of the order is
   deliberately not among them: the dates sit in dense table cells without a
   label, and an unadorned 08/09 has to mean one thing whoever is reading. Both
   formats pad the month and day to two digits for the same reason — a column of
   15.08.2026 and 3.9.2026 does not scan. */
const VALID_DATE_FORMATS = ['DD.MM.YYYY', 'YYYY-MM-DD'];
const DEFAULT_DATE_FORMAT = 'DD.MM.YYYY';

const normalizeDateFormat = (value) => {
  if (!value) {
    return DEFAULT_DATE_FORMAT;
  }

  const normalized = String(value).trim().toUpperCase();
  return VALID_DATE_FORMATS.includes(normalized)
    ? normalized
    : DEFAULT_DATE_FORMAT;
};

const normalizeLogLevel = (value) => {
  if (!value) {
    return 'info';
  }

  const normalized = String(value).trim().toLowerCase();
  return VALID_LOG_LEVELS.includes(normalized) ? normalized : 'info';
};

const shouldLogAtStartup = (currentLevel, messageLevel) => {
  const currentWeight =
    LOG_LEVEL_WEIGHTS[currentLevel] || LOG_LEVEL_WEIGHTS.info;
  const messageWeight =
    LOG_LEVEL_WEIGHTS[messageLevel] || LOG_LEVEL_WEIGHTS.info;
  return messageWeight >= currentWeight;
};

const startupLog = (currentLevel, level, ...args) => {
  if (!shouldLogAtStartup(currentLevel, level)) {
    return;
  }

  if (level === 'error') {
    console.error(...args);
    return;
  }

  if (level === 'warn') {
    console.warn(...args);
    return;
  }

  if (level === 'debug') {
    console.debug(...args);
    return;
  }

  console.info(...args);
};

// A key is "protected" (operator-injected via docker-compose environment:)
// when it was present in process.env at startup AND is not a Dockerfile image
// default; see E9.
const isProtectedRuntimeEnvKey = (key) => {
  const k = String(key || '').trim();
  if (DOCKERFILE_BAKED_KEYS.has(k)) return false;
  const snapshot = global.__PAPERLESS_AI_INJECTED_ENV_SNAPSHOT__ || {};
  return Object.prototype.hasOwnProperty.call(snapshot, k);
};

if (!global.__PAPERLESS_AI_INJECTED_ENV_SNAPSHOT__) {
  global.__PAPERLESS_AI_INJECTED_ENV_SNAPSHOT__ = { ...process.env };
}

// A copy of the environment the process started with, as taken above: every
// variable present at startup, the Dockerfile's own defaults included. The
// settings page lists from it what the environment decides.
const getStartupEnvironment = () => ({
  ...(global.__PAPERLESS_AI_INJECTED_ENV_SNAPSHOT__ || {}),
});

const migrateLegacyEnvFileToRuntimeOverrides = (currentLevel) => {
  try {
    if (!fs.existsSync(envPath)) {
      return;
    }

    const rawEnvContent = fs.readFileSync(envPath, 'utf8');
    const parsedLegacyEnv = require('dotenv').parse(rawEnvContent);
    if (!parsedLegacyEnv || typeof parsedLegacyEnv !== 'object') {
      return;
    }

    let existingOverrides = {};
    if (fs.existsSync(runtimeOverridesPath)) {
      try {
        const rawOverrides = fs.readFileSync(runtimeOverridesPath, 'utf8');
        const parsedOverrides = JSON.parse(rawOverrides);
        if (parsedOverrides && typeof parsedOverrides === 'object') {
          existingOverrides = parsedOverrides;
        }
      } catch (error) {
        startupLog(
          currentLevel,
          'warn',
          '[WARN] Failed to parse existing runtime overrides before migration:',
          error.message
        );
      }
    }

    let hasChanges = false;
    const mergedOverrides = { ...existingOverrides };
    Object.entries(parsedLegacyEnv).forEach(([key, value]) => {
      if (isProtectedRuntimeEnvKey(key)) {
        return;
      }

      if (Object.prototype.hasOwnProperty.call(mergedOverrides, key)) {
        return;
      }

      const normalizedValue = value == null ? '' : String(value);
      if (!normalizedValue.trim()) {
        return;
      }

      mergedOverrides[key] = normalizedValue;
      hasChanges = true;
    });

    if (hasChanges) {
      fs.mkdirSync(path.dirname(runtimeOverridesPath), { recursive: true });
      fs.writeFileSync(
        runtimeOverridesPath,
        JSON.stringify(mergedOverrides, null, 2)
      );
      startupLog(
        currentLevel,
        'info',
        '[INFO] Migrated legacy data/.env values to runtime overrides.'
      );
    }

    fs.renameSync(envPath, migratedEnvPath);
    startupLog(
      currentLevel,
      'warn',
      '[WARN] data/.env has been migrated and renamed to data/.env.migrated.'
    );
  } catch (error) {
    startupLog(
      currentLevel,
      'warn',
      '[WARN] Failed to migrate legacy data/.env:',
      error.message
    );
  }
};

if (CONFIG_SOURCE_MODE === LEGACY_CONFIG_SOURCE_MODE) {
  require('dotenv').config({ path: envPath });
} else {
  migrateLegacyEnvFileToRuntimeOverrides('info');
}

const applyRuntimeOverrides = () => {
  try {
    if (!fs.existsSync(runtimeOverridesPath)) {
      return;
    }

    const content = fs.readFileSync(runtimeOverridesPath, 'utf8');
    const overrides = JSON.parse(content);

    if (!overrides || typeof overrides !== 'object') {
      return;
    }

    Object.entries(overrides).forEach(([key, value]) => {
      if (isProtectedRuntimeEnvKey(key)) return;
      const normalizedValue = value == null ? '' : String(value);
      if (!normalizedValue.trim()) return;
      process.env[key] = normalizedValue;
    });
  } catch (error) {
    console.error('Failed to apply runtime overrides:', error.message);
  }
};

applyRuntimeOverrides();

const requestedLogLevel = process.env.LOG_LEVEL;
const logLevel = normalizeLogLevel(requestedLogLevel);
if (
  requestedLogLevel &&
  String(requestedLogLevel).trim().toLowerCase() !== logLevel
) {
  console.warn(
    `[WARN] Invalid LOG_LEVEL "${requestedLogLevel}". Falling back to "info".`
  );
}
process.env.LOG_LEVEL = logLevel;

/* Written back onto the environment so the settings view and the .env export,
   which both read process.env directly, show the value the app actually renders
   with rather than the typo an operator left behind. */
const requestedDateFormat = process.env.DATE_FORMAT;
const dateFormat = normalizeDateFormat(requestedDateFormat);
if (
  requestedDateFormat &&
  String(requestedDateFormat).trim().toUpperCase() !== dateFormat
) {
  startupLog(
    logLevel,
    'warn',
    `[WARN] Invalid DATE_FORMAT "${requestedDateFormat}". Falling back to "${dateFormat}".`
  );
}
process.env.DATE_FORMAT = dateFormat;

if (CONFIG_SOURCE_MODE === LEGACY_CONFIG_SOURCE_MODE) {
  startupLog(logLevel, 'debug', 'Loading legacy .env from:', envPath);
} else {
  startupLog(logLevel, 'debug', 'Running in runtime-first config mode.');
}
startupLog(logLevel, 'debug', 'Runtime overrides path:', runtimeOverridesPath);

/* The values below are read through getters, so a parser runs on every
   access. A bad value is reported once per key and value rather than every
   time something reads it; a new bad value is reported again. */
const reportedInvalidValues = new Set();
const warnOnce = (message) => {
  if (reportedInvalidValues.has(message)) {
    return;
  }
  reportedInvalidValues.add(message);
  startupLog(logLevel, 'warn', message);
};

// Helper function to parse boolean-like env vars
const parseEnvBoolean = (value, defaultValue = 'yes') => {
  if (!value) return defaultValue;
  return value.toLowerCase() === 'true' ||
    value === '1' ||
    value.toLowerCase() === 'yes'
    ? 'yes'
    : 'no';
};

const parseTemperature = (value, defaultValue, envKey) => {
  const normalizedValue = String(value ?? '').trim();
  if (!normalizedValue) {
    return defaultValue;
  }

  const parsed = Number.parseFloat(normalizedValue);
  if (!Number.isFinite(parsed)) {
    warnOnce(
      `[WARN] Invalid ${envKey} value "${normalizedValue}". Falling back to ${defaultValue}.`
    );
    return defaultValue;
  }

  if (parsed < 0 || parsed > 2) {
    warnOnce(
      `[WARN] Out-of-range ${envKey} value "${normalizedValue}". Falling back to ${defaultValue}.`
    );
    return defaultValue;
  }

  return parsed;
};

/* Token counts arrive as unvalidated environment strings and used to be read
   with a bare Number() at each of the nine call sites. That was harmless while
   the value only ever entered an addition — a NaN reservation just made the
   context window NaN, which Ollama ignores. It stopped being harmless once the
   value became a generation limit: "num_predict": null is a typo away. */
const parseTokenCount = (value, defaultValue, envKey) => {
  const normalizedValue = String(value ?? '').trim();
  if (!normalizedValue) {
    return defaultValue;
  }

  const parsed = Number.parseInt(normalizedValue, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    warnOnce(
      `[WARN] Invalid ${envKey} value "${normalizedValue}". Falling back to ${defaultValue}.`
    );
    return defaultValue;
  }

  return parsed;
};

/* parseTokenCount() hands anything Number.parseInt() can start reading to the
   caller, so "128k" — a plausible shorthand for 128000 — parses as 128. For a
   response budget that only shortens the answer, but for the context window it
   silently shrinks the whole budget to 128 tokens and every document fails
   with "Token limit exceeded". Reject trailing garbage before delegating. */
const parseStrictTokenCount = (value, defaultValue, envKey) => {
  const normalizedValue = String(value ?? '').trim();

  if (normalizedValue && !/^[+-]?\d+$/.test(normalizedValue)) {
    warnOnce(
      `[WARN] Invalid ${envKey} value "${normalizedValue}". Falling back to ${defaultValue}.`
    );
    return defaultValue;
  }

  return parseTokenCount(normalizedValue, defaultValue, envKey);
};

const getApiKey = () =>
  process.env.API_KEY || process.env.PAPERLESS_AI_API_KEY || '';
const getJwtSecret = () => process.env.JWT_SECRET || '';

const getTrustProxy = () => {
  const trustProxy = process.env.TRUST_PROXY;

  if (typeof trustProxy === 'undefined' || trustProxy === '') {
    return false;
  }

  const normalized = trustProxy.toLowerCase();
  if (normalized === 'true' || normalized === 'yes' || normalized === 'on') {
    return true;
  }
  if (normalized === 'false' || normalized === 'no' || normalized === 'off') {
    return false;
  }

  if (/^\d+$/.test(trustProxy)) {
    return parseInt(trustProxy, 10);
  }

  return trustProxy;
};

const getCookieSecureMode = () => {
  const mode = String(process.env.COOKIE_SECURE_MODE || 'auto')
    .trim()
    .toLowerCase();
  if (mode === 'always' || mode === 'never' || mode === 'auto') {
    return mode;
  }

  return 'auto';
};

/* Single sign-on through OpenID Connect. Read on every call rather than
   snapshotted at load, like the other auth getters above, so a runtime
   override or a test can change it without reloading the module. Off unless
   OIDC_ENABLED is set; password login keeps working either way. */
const getOidcConfig = () => ({
  enabled: parseEnvBoolean(process.env.OIDC_ENABLED, 'no') === 'yes',
  issuerUrl: String(process.env.OIDC_ISSUER_URL || '').trim(),
  clientId: String(process.env.OIDC_CLIENT_ID || '').trim(),
  clientSecret: String(process.env.OIDC_CLIENT_SECRET || ''),
  // Required: the identity whose e-mail matches signs in as the admin.
  adminEmail: String(process.env.OIDC_ADMIN_EMAIL || '').trim(),
  redirectUri: String(process.env.OIDC_REDIRECT_URI || '').trim(),
  scopes: String(process.env.OIDC_SCOPES || 'openid profile email').trim(),
  emailClaim: String(process.env.OIDC_EMAIL_CLAIM || 'email').trim() || 'email',
  // An address the provider marks unverified is refused unless this is set.
  allowUnverifiedEmail:
    parseEnvBoolean(process.env.OIDC_ALLOW_UNVERIFIED_EMAIL, 'no') === 'yes',
  // client_secret_basic | client_secret_post | none; empty = automatic.
  tokenAuthMethod: String(process.env.OIDC_TOKEN_AUTH_METHOD || '').trim(),
  // Login button appearance.
  buttonText: String(process.env.OIDC_BUTTON_TEXT || '').trim(),
  buttonIcon: String(process.env.OIDC_BUTTON_ICON || '').trim(),
  buttonColor: String(process.env.OIDC_BUTTON_COLOR || '').trim(),
  buttonTextColor: String(process.env.OIDC_BUTTON_TEXT_COLOR || '').trim(),
});

/* Sign-in through Cloudflare Access (see E43). Read on every call like the
   other auth getters. Off unless CF_ACCESS_ENABLED is set; the normal sign-in
   keeps working either way. */
const getCloudflareAccessConfig = () => ({
  enabled: parseEnvBoolean(process.env.CF_ACCESS_ENABLED, 'no') === 'yes',
  // The team domain, e.g. myteam.cloudflareaccess.com (or just "myteam").
  teamDomain: String(process.env.CF_ACCESS_TEAM_DOMAIN || '').trim(),
  // The Application Audience (AUD) tag of the Access application.
  audience: String(process.env.CF_ACCESS_AUD || '').trim(),
});

/* Skip rules: documents that never reach OCR or AI. Read on every call so a
   change on the settings page applies to the next scan without a restart. */
const getSkipRulesConfig = () => {
  const maxPages = parseInt(process.env.MAX_PAGE_COUNT || '0', 10);
  return {
    // 0 or empty: no page limit.
    maxPageCount: Number.isInteger(maxPages) && maxPages > 0 ? maxPages : 0,
    // Comma-separated, matched case-insensitively anywhere in the title or the
    // original file name.
    titlePatterns: String(process.env.IGNORE_TITLE_PATTERNS || '')
      .split(',')
      .map((pattern) => pattern.trim())
      .filter(Boolean),
    // A document whose text equals that of an ignored document is ignored too.
    ignoreRepeatedContent:
      parseEnvBoolean(process.env.IGNORE_REPEATED_CONTENT, 'yes') === 'yes',
  };
};

/* Live values.

   Every value below is read from process.env when it is accessed, not when
   this module loads. The settings page writes a save onto process.env, so the
   next read sees the new value and the save takes effect without a restart.
   The few keys whose consumer still reads them once at boot (the port, the
   cron schedules, ...) are listed in config/restartRequiredKeys.js.

   A property can still be assigned, as the tests and a few services do
   (`config.anthropic.model = 'x'`). The assigned value holds while the
   environment it was assigned against is unchanged; once the value read from
   process.env differs from what it was at the time of the assignment — a
   settings save changed it — the environment wins again. */
const defineLive = (target, readers) => {
  Object.entries(readers).forEach(([name, read]) => {
    let pinned = null;
    Object.defineProperty(target, name, {
      enumerable: true,
      configurable: true,
      get() {
        const live = read();
        if (pinned && Object.is(pinned.base, live)) {
          return pinned.value;
        }
        pinned = null;
        return live;
      },
      set(value) {
        pinned = { value, base: read() };
      },
    });
  });
  return target;
};

// A group of live values that keeps its identity, so a caller holding
// `config.ollama` sees later changes too.
const liveBlock = (readers) => defineLive({}, readers);

const env = (key, fallback = '') => process.env[key] || fallback;
const envInt = (key, fallback) => parseInt(process.env[key] || fallback, 10);
const envBool = (key, fallback) => parseEnvBoolean(process.env[key], fallback);

const limitFunctions = liveBlock({
  activateTagging: () => envBool('ACTIVATE_TAGGING', 'yes'),
  activateCorrespondents: () => envBool('ACTIVATE_CORRESPONDENTS', 'yes'),
  activateDocumentType: () => envBool('ACTIVATE_DOCUMENT_TYPE', 'yes'),
  activateTitle: () => envBool('ACTIVATE_TITLE', 'yes'),
  activateCustomFields: () => envBool('ACTIVATE_CUSTOM_FIELDS', 'yes'),
});

const externalApiConfig = liveBlock({
  enabled: () => envBool('EXTERNAL_API_ENABLED', 'no'),
  url: () => env('EXTERNAL_API_URL'),
  method: () => env('EXTERNAL_API_METHOD', 'GET'),
  headers: () => env('EXTERNAL_API_HEADERS', '{}'),
  body: () => env('EXTERNAL_API_BODY', '{}'),
  timeout: () => envInt('EXTERNAL_API_TIMEOUT', '5000'),
  transformationTemplate: () => env('EXTERNAL_API_TRANSFORM'),
});

const paperless = liveBlock({
  apiUrl: () =>
    stripTrailingSlashes(env('PAPERLESS_API_URL')).replace(/\/api$/i, ''),
  apiToken: () => process.env.PAPERLESS_API_TOKEN,
  // Deadline for every single Paperless-ngx request. Axios ships with no
  // timeout at all, so a host that accepts the connection and then goes
  // quiet — a Paperless-ngx container that is still booting, which is
  // exactly what a restart looks like — left the request pending for the
  // lifetime of the process. Set to 0 to restore the unlimited behaviour.
  requestTimeoutSeconds: () =>
    envInt('PAPERLESS_REQUEST_TIMEOUT_SECONDS', '30'),
});

const openai = liveBlock({
  apiKey: () => process.env.OPENAI_API_KEY,
});

const ollama = liveBlock({
  apiUrl: () => env('OLLAMA_API_URL', 'http://localhost:11434'),
  apiKey: () => env('OLLAMA_API_KEY'),
  model: () => env('OLLAMA_MODEL', 'llama3.2'),
  // Strict opt-in: only literal "true" enables thinking mode.
  think: () => env('OLLAMA_THINK').trim().toLowerCase() === 'true',
});

const custom = liveBlock({
  apiUrl: () => env('CUSTOM_BASE_URL'),
  apiKey: () => env('CUSTOM_API_KEY'),
  model: () => env('CUSTOM_MODEL'),
});

const azure = liveBlock({
  apiKey: () => env('AZURE_API_KEY'),
  endpoint: () => env('AZURE_ENDPOINT'),
  deploymentName: () => env('AZURE_DEPLOYMENT_NAME'),
  apiVersion: () => env('AZURE_API_VERSION', '2023-05-15'),
});

// The Claude API speaks its own Messages dialect, so it is a provider of its
// own rather than a preset of `custom`. Request rules per model live in
// services/anthropicSupport.js.
const anthropic = liveBlock({
  apiKey: () => env('ANTHROPIC_API_KEY'),
  // Empty means api.anthropic.com; set only for a proxy in front of it.
  apiUrl: () => env('ANTHROPIC_API_URL'),
  model: () => env('ANTHROPIC_MODEL', 'claude-haiku-5-5'),
  // low | medium | high | xhigh | max; empty leaves the model's default.
  effort: () => env('ANTHROPIC_EFFORT').trim().toLowerCase(),
  // Completion cap per request. Thinking counts toward it, which is why it
  // is separate from RESPONSE_TOKENS.
  maxTokens: () =>
    parseTokenCount(
      process.env.ANTHROPIC_MAX_TOKENS,
      16000,
      'ANTHROPIC_MAX_TOKENS'
    ),
  // Constrain the analysis answer to a JSON schema (output_config.format).
  structuredOutput: () => envBool('ANTHROPIC_STRUCTURED_OUTPUT', 'yes'),
  // Mark the system prompt cacheable; it repeats for every document of a scan.
  promptCaching: () => envBool('ANTHROPIC_PROMPT_CACHING', 'yes'),
});

const mistralOcr = liveBlock({
  enabled: () => envBool('MISTRAL_OCR_ENABLED', 'no'),
  provider: () =>
    String(
      process.env.OCR_PROVIDER || process.env.MISTRAL_OCR_PROVIDER || 'mistral'
    )
      .trim()
      .toLowerCase(),
  apiUrl: () =>
    (process.env.OCR_API_URL || process.env.MISTRAL_OCR_API_URL || '').trim(),
  apiKey: () => process.env.OCR_API_KEY || process.env.MISTRAL_API_KEY || '',
  model: () => env('MISTRAL_OCR_MODEL', 'mistral-ocr-latest'),
  // PDF page rendering for local vision OCR (poppler pdftoppm); the Mistral
  // provider handles PDFs natively and ignores these settings.
  pdfRenderEnabled: () => envBool('OCR_PDF_RENDER_ENABLED', 'yes'),
  pdfRenderMaxPages: () => envInt('OCR_PDF_RENDER_MAX_PAGES', '10'),
  pdfRenderDpi: () => envInt('OCR_PDF_RENDER_DPI', '150'),
  // Automatic draining of the OCR queue. Without it the queue is only
  // emptied by hand via "Process All Pending" on the /ocr page.
  autoProcessEnabled: () => envBool('OCR_AUTO_PROCESS_ENABLED', 'no'),
  autoProcessInterval: () => env('OCR_AUTO_PROCESS_INTERVAL', '*/15 * * * *'),
  autoProcessBatchSize: () => envInt('OCR_AUTO_PROCESS_BATCH_SIZE', '10'),
  // Read the queue as soon as the scan or webhook run that queued a document
  // has ended (services/ocrAutoProcessService.js afterRun), next to the cron
  // above. Does nothing while OCR is switched off.
  runRightAway: () => envBool('OCR_RUN_RIGHT_AWAY', 'no'),
  // Run AI analysis right after OCR. Defaults to yes because a failed
  // content write-back leaves the OCR text local-only, where a regular
  // scan would never pick it up.
  autoAnalyze: () => envBool('OCR_AUTO_ANALYZE', 'yes'),
  // OCR before the first AI analysis (services/ocrBeforeAi.js): off (OCR
  // only as a fallback), tagged (documents carrying ocrBeforeAiTag) or all.
  // Anything else reads as off. Does nothing while OCR is switched off.
  ocrBeforeAi: () => normalizeOcrBeforeAiMode(env('OCR_BEFORE_AI', 'off')),
  ocrBeforeAiTag: () => env('OCR_BEFORE_AI_TAG', 'needs-ocr').trim(),
  // Passwords tried on PDFs that cannot be opened without one, stored as a
  // JSON array; services/pdfPasswordService.js reads it into a list.
  pdfPasswords: () => process.env.PDF_PASSWORDS || '',
});

// Startup behaviour when Paperless-ngx is not reachable yet (e.g. both
// containers starting at the same time). The scan scheduler is armed
// regardless; this only controls how long the initial scan keeps retrying.
const startup = liveBlock({
  paperlessRetryMinutes: () => envInt('STARTUP_PAPERLESS_RETRY_MINUTES', '30'),
});

// Health reporting: /health reflects scanner health, not just the database.
// strict=yes makes /health answer 503 while the scanner is degraded so the
// Docker healthcheck and monitoring can detect a stalled scan loop.
const health = liveBlock({
  strict: () => envBool('HEALTHCHECK_STRICT', 'yes'),
  scanFailureThreshold: () => envInt('HEALTH_SCAN_FAILURE_THRESHOLD', '3'),
  // Standalone Paperless-ngx connectivity probe, independent of the scan
  // loop. Without it the dashboard could only learn about an outage on the
  // next scan tick — up to a full SCAN_INTERVAL late, or never when
  // DISABLE_AUTOMATIC_PROCESSING=yes. Set to 0 to switch the probe off.
  paperlessProbeIntervalSeconds: () =>
    envInt('PAPERLESS_PROBE_INTERVAL_SECONDS', '60'),
});

startupLog(logLevel, 'debug', 'Loaded restriction settings:', {
  RESTRICT_TO_EXISTING_TAGS: envBool('RESTRICT_TO_EXISTING_TAGS', 'no'),
  RESTRICT_TO_EXISTING_CORRESPONDENTS: envBool(
    'RESTRICT_TO_EXISTING_CORRESPONDENTS',
    'no'
  ),
  RESTRICT_TO_EXISTING_DOCUMENT_TYPES: envBool(
    'RESTRICT_TO_EXISTING_DOCUMENT_TYPES',
    'no'
  ),
});

startupLog(logLevel, 'info', 'Configuration loaded:', {
  LOG_LEVEL: logLevel,
  AI_PROVIDER: process.env.AI_PROVIDER || 'openai',
  SCAN_INTERVAL: process.env.SCAN_INTERVAL || '*/30 * * * *',
  PAPERLESS_API_URL: process.env.PAPERLESS_API_URL,
  PAPERLESS_API_TOKEN: '******',
  LIMIT_FUNCTIONS: { ...limitFunctions },
  EXTERNAL_API: externalApiConfig.enabled === 'yes' ? 'enabled' : 'disabled',
});

const MUST_HAVE_PROMPT = `  Return the result EXCLUSIVELY as a JSON object. The Tags, Title and Document_Type MUST be in the language that is used in the document.:
  IMPORTANT: The custom_fields are optional and can be left out if not needed, only try to fill out the values if you find a matching information in the document.
  Do not change the value of field_name, only fill out the values. If the field is about money only add the number without currency and always use a . for decimal places.
  {
    "title": "xxxxx",
    "correspondent": "<name of the sender, without address>",
    "tags": ["Tag1", "Tag2", "Tag3", "Tag4"],
    "document_type": "<document type in the language of the document>",
    "document_date": "YYYY-MM-DD",
    "language": "en/de/es/...",
    %CUSTOMFIELDS%
  }`;

module.exports = {
  PAPERLESS_AI_VERSION: 'v2026.12.01',
  CONFIGURED: false,
  configSourceMode: CONFIG_SOURCE_MODE,
  getApiKey,
  getJwtSecret,
  getTrustProxy,
  getCookieSecureMode,
  getOidcConfig,
  getCloudflareAccessConfig,
  getSkipRulesConfig,
  isProtectedRuntimeEnvKey,
  getStartupEnvironment,
  dockerfileBakedKeys: [...DOCKERFILE_BAKED_KEYS],
  get apiKey() {
    return getApiKey();
  },
  get jwtSecret() {
    return getJwtSecret();
  },
  get trustProxy() {
    return getTrustProxy();
  },
  get cookieSecureMode() {
    return getCookieSecureMode();
  },
  // The logger is configured once when it loads, so this stays the value the
  // process started with (LOG_LEVEL is a restart key).
  logLevel,
  validDateFormats: VALID_DATE_FORMATS,
  mustHavePrompt: MUST_HAVE_PROMPT,
};

defineLive(module.exports, {
  // How every date in the interface is rendered. The browser gets it through
  // a <meta> tag in the shell, so one setting covers server-rendered pages and
  // the tables the page scripts build alike.
  dateFormat: () => normalizeDateFormat(process.env.DATE_FORMAT),
  disableAutomaticProcessing: () => env('DISABLE_AUTOMATIC_PROCESSING', 'no'),
  exposeApiDocs: () => envBool('EXPOSE_API_DOCS', 'no'),
  // Contacts api.github.com once a day to compare release tags. Set to `no` in
  // air-gapped installations or wherever the outbound call is unwanted.
  updateCheckEnabled: () => envBool('UPDATE_CHECK_ENABLED', 'yes'),
  globalRateLimitWindowMs: () =>
    envInt('GLOBAL_RATE_LIMIT_WINDOW_MS', '900000'),
  globalRateLimitMax: () => envInt('GLOBAL_RATE_LIMIT_MAX', '1000'),
  predefinedMode: () => process.env.PROCESS_PREDEFINED_DOCUMENTS,
  ignoreTags: () => env('IGNORE_TAGS'),
  // The context window the provider is told to respect. Read through the
  // strict parser: a NaN here used to travel all the way into
  // truncateToTokenLimit(), which then sent the model an empty document.
  tokenLimit: () =>
    parseStrictTokenCount(process.env.TOKEN_LIMIT, 128000, 'TOKEN_LIMIT'),
  // How many tokens a provider may spend on its answer. Reserved in the
  // context window and, where the provider offers a knob for it, sent as the
  // generation limit — num_predict for Ollama, max_tokens for the rest.
  responseTokens: () =>
    parseTokenCount(process.env.RESPONSE_TOKENS, 1000, 'RESPONSE_TOKENS'),
  // Minimum extracted-text length before a document is sent to AI analysis.
  // Documents below this are skipped or routed to OCR fallback. Default 10.
  // see E34
  minContentLength: () => envInt('MIN_CONTENT_LENGTH', '10'),
  aiTemperatureAnalysis: () =>
    parseTemperature(
      process.env.AI_TEMPERATURE_ANALYSIS,
      0.3,
      'AI_TEMPERATURE_ANALYSIS'
    ),
  // reasoning_effort for the OpenAI-compatible providers: low | medium |
  // high; empty sends none. Which models get it: services/aiProviderRules.js.
  aiReasoningEffort: () => env('AI_REASONING_EFFORT').trim().toLowerCase(),
  addAIProcessedTag: () => env('ADD_AI_PROCESSED_TAG', 'no'),
  // Unset is the default name; an empty value is no name, and no tag.
  addAIProcessedTags: () => process.env.AI_PROCESSED_TAG_NAME ?? 'ai-processed',
  // Tags taken off a document when its analysis is written back, so a
  // document the analysis filed is done. The switch covers every tag
  // Paperless-ngx marks as inbox tag; the list names further tags, matched
  // case-insensitively.
  removeInboxTagsAfterProcessing: () =>
    envBool('REMOVE_INBOX_TAGS_AFTER_PROCESSING', 'no'),
  removeTagsAfterProcessing: () =>
    String(process.env.REMOVE_TAGS_AFTER_PROCESSING || '')
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
  // Duplicates page: the configured AI provider may judge candidate pairs on
  // request (Find duplicates, Ask the model). `no` keeps the model off the
  // page, which then scans only; nothing runs on its own either way. The
  // batch size is pairs per model request; the floor is the lowest matcher
  // score a pair needs to be shown to the model at all.
  duplicatesAiReview: () => envBool('DUPLICATES_AI_REVIEW', 'yes'),
  duplicatesAiReviewBatchSize: () =>
    envInt('DUPLICATES_AI_REVIEW_BATCH_SIZE', '25'),
  duplicatesAiCandidateFloor: () =>
    parseFloat(process.env.DUPLICATES_AI_CANDIDATE_FLOOR || '0.6'),
  // Evidence for the judge beyond names and titles: a short excerpt of the
  // content of a couple of documents per entity, only for pairs the matcher
  // linked by spelling alone (typo-like distance, prefix, word order). That
  // is where a name pair such as "Kontoauszug" / "Kontoumzug" reads like a
  // typo but means two different things.
  duplicatesAiExcerpts: () => envBool('DUPLICATES_AI_EXCERPTS', 'yes'),
  duplicatesAiExcerptChars: () => envInt('DUPLICATES_AI_EXCERPT_CHARS', '300'),
  duplicatesAiExcerptDocuments: () =>
    envInt('DUPLICATES_AI_EXCERPT_DOCUMENTS', '2'),
  // Optional: a stronger model of the configured provider for the judge
  // only. Empty means the provider's configured model.
  duplicatesAiModel: () => env('DUPLICATES_AI_MODEL').trim(),
  // The two brakes of a running review. The token budget is the most one
  // review may spend across all its requests before it stops itself (0 = no
  // limit); the idle stop ends a review nobody has been watching for that
  // many seconds (0 = never), so a closed tab cannot leave the model running.
  duplicatesAiTokenBudget: () => envInt('DUPLICATES_AI_TOKEN_BUDGET', '200000'),
  duplicatesAiIdleStopSeconds: () =>
    envInt('DUPLICATES_AI_IDLE_STOP_SECONDS', '60'),
  // How the judge talks to the model. Thinking (the reasoning a model such
  // as Qwen3 or DeepSeek-R1 writes before its answer) is off by default: it
  // spends the whole answer budget before the first verdict and the judge
  // gets evidence instead. The request seconds are the length one model
  // request should take; the judge measures the model on a small first
  // request and sizes every later one to fit.
  duplicatesAiThinking: () => envBool('DUPLICATES_AI_THINKING', 'no'),
  // The custom provider also sends Tidy up's thinking choice as
  // chat_template_kwargs for models other than Qwen, which always get it.
  duplicatesAiTemplateSwitch: () =>
    envBool('DUPLICATES_AI_TEMPLATE_SWITCH', 'no'),
  duplicatesAiRequestSeconds: () =>
    envInt('DUPLICATES_AI_REQUEST_SECONDS', '30'),
  // Drift is prevented where it starts: when document analysis proposes a
  // tag or correspondent whose name is a hard match of an existing one
  // (case, umlauts, legal form, plural, word order), the existing one is
  // used and the mapping is recorded for the Duplicates page. A typo-like
  // match is only logged; the name is still created.
  duplicatesGuardNewNames: () => envBool('DUPLICATES_GUARD_NEW_NAMES', 'yes'),
  // The semantic sweep shows the model the names of one kind, this many per
  // request, and asks for groups the string matcher cannot see (synonyms,
  // translations). Off unless the page asks for it.
  duplicatesAiSweepNames: () => envInt('DUPLICATES_AI_SWEEP_NAMES', '300'),
  // Model requests the AI judge keeps in flight at once. 0 means automatic:
  // one for Ollama (a local model answers one request at a time anyway),
  // three for every hosted endpoint. Wall time divides by it, tokens do not.
  duplicatesAiConcurrency: () => envInt('DUPLICATES_AI_CONCURRENCY', '0'),
  // How long the judge remembers a verdict about a pair of names, so the
  // next review does not ask the model again while both names are unchanged.
  // 0 switches the memory off.
  duplicatesAiVerdictMemoryDays: () =>
    envInt('DUPLICATES_AI_VERDICT_MEMORY_DAYS', '90'),
  // "Simplify tags": how many tag names one model request decomposes into a
  // document type and topic tags, and how many entries the proposed
  // vocabulary should aim at.
  simplifyTagsPerRequest: () => envInt('SIMPLIFY_TAGS_PER_REQUEST', '50'),
  simplifyVocabularySize: () => envInt('SIMPLIFY_VOCABULARY_SIZE', '25'),
  // AI restrictions config
  restrictToExistingTags: () => envBool('RESTRICT_TO_EXISTING_TAGS', 'no'),
  restrictToExistingCorrespondents: () =>
    envBool('RESTRICT_TO_EXISTING_CORRESPONDENTS', 'no'),
  restrictToExistingDocumentTypes: () =>
    envBool('RESTRICT_TO_EXISTING_DOCUMENT_TYPES', 'no'),
  externalApiConfig: () => externalApiConfig,
  paperless: () => paperless,
  openai: () => openai,
  ollama: () => ollama,
  custom: () => custom,
  azure: () => azure,
  anthropic: () => anthropic,
  mistralOcr: () => mistralOcr,
  customFields: () => env('CUSTOM_FIELDS'),
  aiProvider: () => env('AI_PROVIDER', 'openai'),
  // Read when the scheduler is armed at boot; SCAN_INTERVAL is a restart key.
  // The default interval: see E41.
  scanInterval: () => env('SCAN_INTERVAL', '*/30 * * * *'),
  // Reconciliation: periodic cleanup of stale documents deleted in Paperless-ngx
  reconciliationInterval: () => env('RECONCILIATION_INTERVAL', '0 * * * *'),
  reconciliationEnabled: () => envBool('RECONCILIATION_ENABLED', 'yes'),
  useExistingData: () => env('USE_EXISTING_DATA', 'no'),
  startup: () => startup,
  health: () => health,
  // Cache configuration (in seconds)
  // Recommended: 300 (5 min) for balanced performance, 60-900 (1-15 min) for custom needs
  tagCacheTTL: () => envInt('TAG_CACHE_TTL_SECONDS', '300'),
  // How long the assembled dashboard statistics payload stays valid. The
  // dashboard polls its stats endpoint, so without this every poll of every
  // open tab paid for two Paperless-ngx round trips and a dozen queries. The
  // scan loop invalidates the cache as it processes documents, so a low value
  // buys little beyond faster reaction to changes made outside this app.
  statsCacheTTL: () => envInt('STATS_CACHE_TTL_SECONDS', '60'),
  limitFunctions: () => limitFunctions,
  specialPromptPreDefinedTags:
    () => `You are a document analysis AI. You will analyze the document. 
  You take the main information to associate tags with the document. 
  You will also find the correspondent of the document (Sender not receiver). Also you find a meaningful and short title for the document.
  You are given a list of tags: ${process.env.PROMPT_TAGS}
  Only use the tags from the list and try to find the best fitting tags.
  You do not ask for additional information, you only use the information given in the document.
  
  Return the result EXCLUSIVELY as a JSON object. The Tags and Title MUST be in the language that is used in the document.:
  {
    "title": "xxxxx",
    "correspondent": "<name of the sender, without address>",
    "tags": ["Tag1", "Tag2", "Tag3", "Tag4"],
    "document_date": "YYYY-MM-DD",
    "language": "en/de/es/..."
  }`,
});

/* Read the parsed values once now, so a bad value is reported when the
   process starts, as it always was, and not only on first use. */
const validateAtStartup = () => [
  module.exports.tokenLimit,
  module.exports.responseTokens,
  module.exports.aiTemperatureAnalysis,
  anthropic.maxTokens,
];
validateAtStartup();
