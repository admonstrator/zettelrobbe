#!/usr/bin/env node

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { URL } = require('url');

const COLORS = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
};

const STATUS_META = {
  PASSED: { color: COLORS.green, icon: '🟢' },
  SKIPPED: { color: COLORS.yellow, icon: '🟡' },
  FAILED: { color: COLORS.red, icon: '🔴' },
};

function colorize(text, color) {
  return `${color}${text}${COLORS.reset}`;
}

function formatStatus(status) {
  const meta = STATUS_META[status] || { color: COLORS.cyan, icon: '⚪' };
  return `${meta.icon} ${colorize(status, meta.color)}`;
}

const TESTS = {
  'cached-name-id-enum': 'test-cached-name-id-enum.js',
  'dashboard-stats-cache': 'test-dashboard-stats-cache.js',
  'document-type-restriction': 'test-document-type-restriction.js',
  'effective-document-count-cache': 'test-effective-document-count-cache.js',
  'tag-cache-page-size': 'test-tag-cache-page-size.js',
  'ai-processed-tag-without-tags': 'test-ai-processed-tag-without-tags.js',
  'ai-processed-tag-name': 'test-ai-processed-tag-name.js',
  'failed-reset-all': 'test-failed-reset-all.js',
  'ignore-tags-filter': 'test-ignore-tags-filter.js',
  'remove-tags-after-processing': 'test-remove-tags-after-processing.js',
  'settings-remove-tags': 'test-settings-remove-tags.js',
  'skip-rules': 'test-skip-rules.js',
  'injected-env-priority': 'test-injected-env-priority.js',
  'changelog-releases': 'test-changelog-releases.js',
  'welcome-changelog-modal': 'test-welcome-changelog-modal.js',
  'about-page': 'test-about-page.js',
  'date-format-config': 'test-date-format-config.js',
  'log-level-config': 'test-log-level-config.js',
  'log-level-logger': 'test-log-level-logger.js',
  'native-install-log-paths': 'test-native-install-log-paths.js',
  'update-check-service': 'test-update-check-service.js',
  'mobile-table-fallback': 'test-mobile-table-fallback.js',
  'form-control-styling': 'test-form-control-styling.js',
  'settings-tag-input-wiring': 'test-settings-tag-input-wiring.js',
  'chip-list': 'test-chip-list.js',
  'settings-list-fields': 'test-settings-list-fields.js',
  'settings-custom-fields-selector-sync':
    'test-settings-custom-fields-selector-sync.js',
  'icon-sizing': 'test-icon-sizing.js',
  'mobile-toolbar-grid': 'test-mobile-toolbar-grid.js',
  'login-mfa-flow': 'test-login-mfa-flow.js',
  'ocr-fallback-ai-errors': 'test-ocr-fallback-ai-errors.js',
  'ocr-startup-recovery': 'test-ocr-startup-recovery.js',
  'ocr-auto-process': 'test-ocr-auto-process.js',
  'ocr-auto-analyze-toggle': 'test-ocr-auto-analyze-toggle.js',
  'ocr-queue-completion': 'test-ocr-queue-completion.js',
  'ocr-timeout-default': 'test-ocr-timeout-default.js',
  'ocr-timeout-migration': 'test-ocr-timeout-migration.js',
  'search-documents-exact-id': 'test-search-documents-exact-id.js',
  'document-metadata-batching': 'test-document-metadata-batching.js',
  'pr772-fix': 'test-pr772-fix.js',
  'ollama-response-limit': 'test-ollama-response-limit.js',
  'ollama-upstream-error': 'test-ollama-upstream-error.js',
  'ollama-analysis-contract': 'test-ollama-analysis-contract.js',
  'timeout-classification': 'test-timeout-classification.js',
  'predefined-retrigger': 'test-predefined-retrigger.js',
  'response-truncation-detection': 'test-response-truncation-detection.js',
  'ollama-temperature-wiring': 'test-ollama-temperature-wiring.js',
  'generation-temperature-callers': 'test-generation-temperature-callers.js',
  'quickstart-model-classification': 'test-quickstart-model-classification.js',
  'quickstart-endpoint-protection': 'test-quickstart-endpoint-protection.js',
  'setup-wizard-quickstart': 'test-setup-wizard-quickstart.js',
  'settings-quickstart-persistence': 'test-settings-quickstart-persistence.js',
  'settings-tidy-up-section': 'test-settings-tidy-up-section.js',
  'settings-nav-active': 'test-settings-nav-active.js',
  'settings-quick-start': 'test-settings-quick-start.js',
  'settings-ai-options': 'test-settings-ai-options.js',
  'setup-preset-manual-reset': 'test-setup-preset-manual-reset.js',
  'rate-limiting': 'test-rate-limiting.js',
  'scan-stop-flow': 'test-scan-stop-flow.js',
  'scan-now-user-id-independence': 'test-scan-now-user-id-independence.js',
  'paperless-username': 'test-paperless-username.js',
  'scanner-startup-resilience': 'test-scanner-startup-resilience.js',
  'paperless-unreachable-banner': 'test-paperless-unreachable-banner.js',
  'scan-schedule': 'test-scan-schedule.js',
  'runner-status': 'test-runner-status.js',
  'setup-auth-endpoint-protection': 'test-setup-auth-endpoint-protection.js',
  'setup-auth-middleware-guards': 'test-setup-auth-middleware-guards.js',
  'setup-remote-guard': 'test-setup-remote-guard.js',
  'thumbnail-auth-guard': 'test-thumbnail-auth-guard.js',
  'thumbnail-startup-migration': 'test-thumbnail-startup-migration.js',
  'thumbnail-optional-analysis': 'test-thumbnail-optional-analysis.js',
  'restriction-service': 'test-restriction-service.js',
  'updated-service': 'test-updated-service.js',
  'prompt-existing-data-serialization':
    'test-prompt-existing-data-serialization.js',
  'restricted-document-types-placeholder':
    'test-restricted-document-types-placeholder.js',
  'ssrf-url-validation': 'test-ssrf-url-validation.js',
  'external-api-ssrf-block': 'test-external-api-ssrf-block.js',
  'external-api-data': 'test-external-api-data.js',
  'external-api-redirects': 'test-external-api-redirects.js',
  'ui-xss-hardening': 'test-ui-xss-hardening.js',
  'history-xss-hardening': 'test-history-xss-hardening.js',
  'ai-temperature-config': 'test-ai-temperature-config.js',
  'custom-field-monetary-normalization':
    'test-custom-field-monetary-normalization.js',
  'manual-analyze-route': 'test-manual-analyze-route.js',
  'custom-field-longtext': 'test-custom-field-longtext.js',
  'document-processing-service': 'test-document-processing-service.js',
  'settings-custom-field-type-conflict':
    'test-settings-custom-field-type-conflict.js',
  'mistral-ocr-no-processed-on-update-failure':
    'test-mistral-ocr-no-processed-on-update-failure.js',
  'ocr-provider-lmstudio-compatible':
    'test-ocr-provider-lmstudio-compatible.js',
  'ocr-max-tokens': 'test-ocr-max-tokens.js',
  'ocr-model-fetch-key': 'test-ocr-model-fetch-key.js',
  'mistral-ocr-image-payload': 'test-mistral-ocr-image-payload.js',
  'ocr-model-discovery-unfiltered': 'test-ocr-model-discovery-unfiltered.js',
  'ocr-provider-ollama': 'test-ocr-provider-ollama.js',
  'ocr-pdf-render-multipage': 'test-ocr-pdf-render-multipage.js',
  'ocr-pdf-render-fallback': 'test-ocr-pdf-render-fallback.js',
  'ocr-pdf-render-page-failure': 'test-ocr-pdf-render-page-failure.js',
  'poppler-render-real': 'test-poppler-render-real.js',
  'pdf-password-service': 'test-pdf-password-service.js',
  'pdf-password-real': 'test-pdf-password-real.js',
  'pdf-passwords-delete-route': 'test-pdf-passwords-delete-route.js',
  'pdf-unlock-service': 'test-pdf-unlock-service.js',
  'unlock-follow-up': 'test-unlock-follow-up.js',
  'manual-page-routes': 'test-manual-page-routes.js',
  'ocr-password-protected': 'test-ocr-password-protected.js',
  'ocr-queue-password-flag': 'test-ocr-queue-password-flag.js',
  'ollama-token-metrics': 'test-ollama-token-metrics.js',
  'reconciliation-service': 'test-reconciliation-service.js',
  'reset-local-overrides-password-guard':
    'test-reset-local-overrides-password-guard.js',
  'runtime-first-setup-state': 'test-runtime-first-setup-state.js',
  'settings-paperless-url-fallback': 'test-settings-paperless-url-fallback.js',
  'dashboard-layout-validation': 'test-dashboard-layout-validation.js',
  'env-export': 'test-env-export.js',
  'setup-bootstrap-security': 'test-setup-bootstrap-security.js',
  'setup-ocr-disabled-skip': 'test-setup-ocr-disabled-skip.js',
  'setup-route-security': 'test-setup-route-security.js',
  'setup-wizard-tag-default': 'test-setup-wizard-tag-default.js',
  'setup-wizard-remove-inbox': 'test-setup-wizard-remove-inbox.js',
  'setupservice-ocr-validation': 'test-setupservice-ocr-validation.js',
  'csrf-token-refresh': 'test-csrf-token-refresh.js',
  'redirect-guard': 'test-redirect-guard.js',
  'thumbnail-cache-path-sanitization':
    'test-thumbnail-cache-path-sanitization.js',
  'url-base-validation': 'test-url-base-validation.js',
  'token-limit-config': 'test-token-limit-config.js',
  'truncate-returns-string': 'test-truncate-returns-string.js',
  'session-token-type': 'test-session-token-type.js',
  'health-disclosure': 'test-health-disclosure.js',
  'totp-replay': 'test-totp-replay.js',
  'login-username-timing': 'test-login-username-timing.js',
  'oidc-sso': 'test-oidc-sso.js',
  'settings-oidc': 'test-settings-oidc.js',
  'setup-complete-guard': 'test-setup-complete-guard.js',
  'rescan-fetch-before-delete': 'test-rescan-fetch-before-delete.js',
  'ocr-empty-result-guard': 'test-ocr-empty-result-guard.js',
  'log-secret-redaction': 'test-log-secret-redaction.js',
  'ocr-queue-requeue-guard': 'test-ocr-queue-requeue-guard.js',
  'ocr-queue-add-endpoint': 'test-ocr-queue-add-endpoint.js',
  'ocr-before-ai': 'test-ocr-before-ai.js',
  'ocr-before-ai-once': 'test-ocr-before-ai-once.js',
  'ocr-run-right-away': 'test-ocr-run-right-away.js',
  'entity-merge-model': 'test-entity-merge-model.js',
  'entity-name-matcher': 'test-entity-name-matcher.js',
  'duplicate-merge-service': 'test-duplicate-merge-service.js',
  'duplicates-endpoints': 'test-duplicates-endpoints.js',
  'entity-match-ai-service': 'test-entity-match-ai-service.js',
  'duplicate-review-job': 'test-duplicate-review-job.js',
  'ai-provider-streaming': 'test-ai-provider-streaming.js',
  'entity-creation-guard': 'test-entity-creation-guard.js',
  'simplify-model': 'test-simplify-model.js',
  'tag-simplify-service': 'test-tag-simplify-service.js',
  'simplify-endpoints': 'test-simplify-endpoints.js',
  'simplify-groups': 'test-simplify-groups.js',
  'ai-run-estimate': 'test-ai-run-estimate.js',
  'ai-run-cost': 'test-ai-run-cost.js',
  'anthropic-support': 'test-anthropic-support.js',
  'anthropic-provider': 'test-anthropic-provider.js',
  'anthropic-settings': 'test-anthropic-settings.js',
  'ai-provider-rules': 'test-ai-provider-rules.js',
  'ai-provider-choices': 'test-ai-provider-choices.js',
  'tidy-up-contract': 'test-tidy-up-contract.js',
  'tidy-up-ui': 'test-tidy-up-ui.js',
  'tidy-up-run': 'test-tidy-up-run.js',
  'tidy-up-endpoints': 'test-tidy-up-endpoints.js',
  'model-failure': 'test-model-failure.js',
  'tidy-up-wording': 'test-tidy-up-wording.js',
  'openai-compatible-service': 'test-openai-compatible-service.js',
  'ocr-provider-anthropic': 'test-ocr-provider-anthropic.js',
  'settings-save-session-secret': 'test-settings-save-session-secret.js',
  'settings-save-restart': 'test-settings-save-restart.js',
  'session-guard': 'test-session-guard.js',
  'harness-session': 'test-harness-session.js',
  'route-guard-coverage': 'test-route-guard-coverage.js',
  'route-table': 'test-route-table.js',
  'auth-gate-public-paths': 'test-auth-gate-public-paths.js',
  'mfa-service': 'test-mfa-service.js',
  'session-cookie': 'test-session-cookie.js',
  'scan-control': 'test-scan-control.js',
  'settings-save-golden': 'test-settings-save-golden.js',
  'settings-catalog': 'test-settings-catalog.js',
  'removed-settings': 'test-removed-settings.js',
  'document-pipeline-callers': 'test-document-pipeline-callers.js',
  'route-shadowing': 'test-route-shadowing.js',
  'auth-guard-characterization': 'test-auth-guard-characterization.js',
  'caller-resolver': 'test-caller-resolver.js',
  'scan-service': 'test-scan-service.js',
  'typecheck-config': 'test-typecheck-config.js',
  'rescan-waiting-for-ocr': 'test-rescan-waiting-for-ocr.js',
  'tag-cache-ttl': 'test-tag-cache-ttl.js',
  'manual-unlock-check': 'test-manual-unlock-check.js',
  'settings-post-spec': 'test-settings-post-spec.js',
  'ocr-url-detection-env': 'test-ocr-url-detection-env.js',
  'settings-ocr-key-lock': 'test-settings-ocr-key-lock.js',
  'settings-switch-row': 'test-settings-switch-row.js',
  'settings-find': 'test-settings-find.js',
  'settings-layout': 'test-settings-layout.js',
  'page-rhythm': 'test-page-rhythm.js',
  'settings-topics': 'test-settings-topics.js',
  'settings-order': 'test-settings-order.js',
  'settings-wording': 'test-settings-wording.js',
  'settings-save-bar': 'test-settings-save-bar.js',
  'settings-save-bar-browser': 'test-settings-save-bar-browser.js',
  'environment-overview': 'test-environment-overview.js',
  'environment-take-over': 'test-environment-take-over.js',
  'settings-sso-copy': 'test-settings-sso-copy.js',
};

const AREAS = {
  auth: [
    'login-mfa-flow',
    'rate-limiting',
    'thumbnail-auth-guard',
    'settings-save-session-secret',
    'session-guard',
    'oidc-sso',
    'settings-oidc',
    'mfa-service',
    'session-cookie',
  ],
  ocr: [
    'ocr-fallback-ai-errors',
    'ocr-startup-recovery',
    'ocr-auto-process',
    'ocr-auto-analyze-toggle',
    'ocr-queue-completion',
    'ocr-timeout-default',
    'ocr-timeout-migration',
    'search-documents-exact-id',
    'document-metadata-batching',
    'mistral-ocr-no-processed-on-update-failure',
    'ocr-provider-lmstudio-compatible',
    'ocr-max-tokens',
    'ocr-model-fetch-key',
    'ocr-model-discovery-unfiltered',
    'mistral-ocr-image-payload',
    'ocr-provider-ollama',
    'ocr-pdf-render-multipage',
    'ocr-pdf-render-fallback',
    'ocr-pdf-render-page-failure',
    'poppler-render-real',
    'pdf-password-service',
    'pdf-password-real',
    'pdf-passwords-delete-route',
    'pdf-unlock-service',
    'unlock-follow-up',
    'ocr-password-protected',
    'ocr-queue-password-flag',
    'setup-ocr-disabled-skip',
    'setupservice-ocr-validation',
    'ocr-empty-result-guard',
    'ocr-queue-requeue-guard',
    'ocr-queue-add-endpoint',
    'ocr-before-ai',
    'ocr-before-ai-once',
    'ocr-run-right-away',
    'tag-cache-ttl',
    'manual-unlock-check',
    'settings-post-spec',
    'ocr-url-detection-env',
  ],
  observability: [
    'changelog-releases',
    'welcome-changelog-modal',
    'about-page',
    'date-format-config',
    'log-level-config',
    'log-level-logger',
    'native-install-log-paths',
    'update-check-service',
    'mobile-table-fallback',
    'form-control-styling',
    'settings-tag-input-wiring',
    'chip-list',
    'settings-list-fields',
    'settings-custom-fields-selector-sync',
    'icon-sizing',
    'mobile-toolbar-grid',
    'page-rhythm',
    'log-secret-redaction',
    'settings-tidy-up-section',
  ],
  processing: [
    'dashboard-stats-cache',
    'document-type-restriction',
    'ignore-tags-filter',
    'remove-tags-after-processing',
    'settings-remove-tags',
    'skip-rules',
    'effective-document-count-cache',
    'tag-cache-page-size',
    'ai-processed-tag-without-tags',
    'ai-processed-tag-name',
    'failed-reset-all',
    'injected-env-priority',
    'ollama-response-limit',
    'response-truncation-detection',
    'ollama-temperature-wiring',
    'generation-temperature-callers',
    'pr772-fix',
    'scan-stop-flow',
    'scan-now-user-id-independence',
    'paperless-username',
    'scanner-startup-resilience',
    'paperless-unreachable-banner',
    'scan-schedule',
    'runner-status',
    'thumbnail-startup-migration',
    'thumbnail-optional-analysis',
    'ai-temperature-config',
    'custom-field-monetary-normalization',
    'custom-field-longtext',
    'document-processing-service',
    'settings-custom-field-type-conflict',
    'ollama-token-metrics',
    'reconciliation-service',
    'settings-paperless-url-fallback',
    'llm-analysis-result-contract',
    'llm-document-analyzer',
    'llm-ocr-fallback-phrases',
    'llm-response-parser',
    'llm-transport-request-mapping',
    'llm-azure-temperature-wiring',
    'llm-provider-parity',
    'manual-analyze-route',
    'rescan-fetch-before-delete',
    'scan-control',
    'document-pipeline-callers',
    'scan-service',
    'rescan-waiting-for-ocr',
  ],
  prompts: [
    'restriction-service',
    'updated-service',
    'prompt-existing-data-serialization',
    'external-api-data',
    'restricted-document-types-placeholder',
    'llm-prompt-builder',
    'llm-token-budget',
    'token-limit-config',
    'truncate-returns-string',
  ],
  quickstart: [
    'quickstart-model-classification',
    'setup-wizard-quickstart',
    'quickstart-endpoint-protection',
    'settings-quickstart-persistence',
    'runtime-first-setup-state',
    'setup-wizard-tag-default',
    'setup-wizard-remove-inbox',
    'setup-preset-manual-reset',
  ],
  security: [
    'setup-remote-guard',
    'setup-auth-middleware-guards',
    'setup-auth-endpoint-protection',
    'quickstart-endpoint-protection',
    'ssrf-url-validation',
    'external-api-ssrf-block',
    'external-api-redirects',
    'csrf-token-refresh',
    'redirect-guard',
    'ui-xss-hardening',
    'history-xss-hardening',
    'reset-local-overrides-password-guard',
    'setup-bootstrap-security',
    'setup-route-security',
    'dashboard-layout-validation',
    'env-export',
    'thumbnail-cache-path-sanitization',
    'url-base-validation',
    'session-token-type',
    'health-disclosure',
    'settings-save-restart',
    'totp-replay',
    'login-username-timing',
    'oidc-sso',
    'setup-complete-guard',
    'harness-session',
    'route-guard-coverage',
    'auth-gate-public-paths',
    'auth-guard-characterization',
    'caller-resolver',
  ],
  duplicates: [
    'entity-merge-model',
    'entity-name-matcher',
    'duplicate-merge-service',
    'duplicates-endpoints',
    'entity-match-ai-service',
    'duplicate-review-job',
    'ai-provider-streaming',
    'entity-creation-guard',
    'ai-run-estimate',
    'ai-run-cost',
  ],
  simplify: [
    'simplify-model',
    'tag-simplify-service',
    'simplify-endpoints',
    'simplify-groups',
  ],
  'settings-ai': ['settings-ai-options'],
  'ai-rules': ['ai-provider-rules', 'ai-provider-choices'],
  'tidy-up': ['tidy-up-contract', 'tidy-up-run', 'tidy-up-endpoints'],
  'tidy-up-ui': ['tidy-up-ui'],
  'tidy-up-failures': ['model-failure', 'tidy-up-wording'],
  providers: [
    'openai-compatible-service',
    'ollama-analysis-contract',
    'timeout-classification',
  ],
  anthropic: [
    'anthropic-support',
    'anthropic-provider',
    'anthropic-settings',
    'ocr-provider-anthropic',
  ],
  routes: ['route-table', 'route-shadowing', 'manual-page-routes'],
  tooling: ['typecheck-config'],
  settings: [
    'settings-save-golden',
    'settings-catalog',
    'removed-settings',
    'settings-ocr-key-lock',
    'settings-nav-active',
    'settings-switch-row',
    'settings-find',
    'settings-layout',
    'settings-quick-start',
    'settings-topics',
    'settings-order',
    'settings-wording',
    'settings-save-bar',
    'settings-save-bar-browser',
    'environment-overview',
    'environment-take-over',
    'settings-sso-copy',
  ],
};

// Tests intentionally excluded from the auto-discovery drift check below.
// Keep empty unless a tests/test-*.js file exists that must NOT be run by the
// runner (e.g. a shared helper). Prefer registering real tests in TESTS.
const INTENTIONALLY_UNREGISTERED = new Set([]);

// Guard against registry drift: every tests/test-*.js must be registered in
// TESTS (or explicitly excluded above). Without this, a newly added test file
// silently never runs in CI. Returns the list of unregistered file names.
function findUnregisteredTests() {
  const testsDir = path.join(__dirname, '..', 'tests');
  let entries;
  try {
    entries = fs.readdirSync(testsDir);
  } catch {
    return [];
  }

  const registered = new Set(Object.values(TESTS));
  return entries
    .filter((name) => /^test-.*\.js$/.test(name))
    .filter(
      (name) => !registered.has(name) && !INTENTIONALLY_UNREGISTERED.has(name)
    )
    .sort();
}

function hasLoginCredentials() {
  return Boolean(
    process.env.LOGIN_TEST_USERNAME && process.env.LOGIN_TEST_PASSWORD
  );
}

function checkPdftoppmAvailability() {
  // Only a missing/inaccessible binary counts as unavailable; poppler's `-v`
  // exit code is not reliable across versions.
  const result = spawnSync('pdftoppm', ['-v'], { timeout: 5000 });
  return !result.error;
}

function checkPdfinfoAvailability() {
  const result = spawnSync('pdfinfo', ['-v'], { timeout: 5000 });
  return !result.error;
}

function checkHttpAvailability(baseUrl, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(baseUrl);
    } catch {
      resolve(false);
      return;
    }

    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: '/health',
        method: 'GET',
        timeout: timeoutMs,
      },
      () => {
        resolve(true);
      }
    );

    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.end();
  });
}

async function getSkipReason(testName) {
  if (testName === 'login-mfa-flow' && !hasLoginCredentials()) {
    return 'missing LOGIN_TEST_USERNAME/LOGIN_TEST_PASSWORD';
  }

  if (testName === 'poppler-render-real' && !checkPdftoppmAvailability()) {
    return 'pdftoppm not installed';
  }

  if (
    testName === 'settings-save-bar-browser' &&
    !require('../tests/helpers/cdp').findChrome()
  ) {
    return 'Chrome not found (set CHROME_PATH)';
  }

  if (testName === 'pdf-password-real' && !checkPdfinfoAvailability()) {
    return 'pdfinfo not installed';
  }

  if (testName === 'rate-limiting') {
    const baseUrl = process.env.BASE_URL || 'http://localhost:3000';
    const reachable = await checkHttpAvailability(baseUrl);
    if (!reachable) {
      return `server not reachable at ${baseUrl}`;
    }
  }

  if (testName === 'thumbnail-auth-guard') {
    const baseUrl = process.env.BASE_URL || 'http://localhost:3000';
    const reachable = await checkHttpAvailability(baseUrl);
    if (!reachable) {
      return `server not reachable at ${baseUrl}`;
    }
  }

  if (testName === 'scan-stop-flow') {
    const baseUrl = process.env.BASE_URL || 'http://localhost:3000';
    const reachable = await checkHttpAvailability(baseUrl);
    if (!reachable) {
      return `server not reachable at ${baseUrl}`;
    }

    const hasToken = Boolean(process.env.JWT_TOKEN);
    const hasApiKey = Boolean(
      process.env.API_KEY || process.env.PAPERLESS_AI_API_KEY
    );
    if (!hasToken && !hasApiKey) {
      return 'missing JWT_TOKEN or API_KEY/PAPERLESS_AI_API_KEY';
    }
  }

  if (
    testName === 'setup-auth-endpoint-protection' ||
    testName === 'quickstart-endpoint-protection'
  ) {
    const baseUrl = process.env.BASE_URL || 'http://localhost:3000';
    const reachable = await checkHttpAvailability(baseUrl);
    if (!reachable) {
      return `server not reachable at ${baseUrl}`;
    }
  }

  return null;
}

function printUsage() {
  console.log(
    'Usage: node scripts/run-tests.js [--all] [--area <name>] [--test <name>] [--list]'
  );
  console.log('');
  console.log('Examples:');
  console.log('  node scripts/run-tests.js --all');
  console.log('  node scripts/run-tests.js --area security');
  console.log('  node scripts/run-tests.js --test document-type-restriction');
  console.log('');
  console.log('Areas:', Object.keys(AREAS).join(', '));
  console.log('Tests:', Object.keys(TESTS).join(', '));
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const parsed = {
    list: false,
    all: false,
    area: null,
    test: null,
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];

    if (arg === '--list') {
      parsed.list = true;
      continue;
    }

    if (arg === '--all') {
      parsed.all = true;
      continue;
    }

    if (arg === '--area') {
      parsed.area = args[i + 1] || null;
      i += 1;
      continue;
    }

    if (arg === '--test') {
      parsed.test = args[i + 1] || null;
      i += 1;
      continue;
    }

    if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    }

    console.error(`Unknown argument: ${arg}`);
    printUsage();
    process.exit(1);
  }

  return parsed;
}

function resolveSelection(parsed) {
  if (parsed.list) {
    console.log('Areas:');
    Object.entries(AREAS).forEach(([area, tests]) => {
      console.log(`- ${area}: ${tests.join(', ')}`);
    });
    console.log('');
    console.log('Tests:');
    Object.keys(TESTS).forEach((testName) => {
      console.log(`- ${testName}`);
    });
    process.exit(0);
  }

  if (parsed.test) {
    if (!TESTS[parsed.test]) {
      console.error(`Unknown test: ${parsed.test}`);
      printUsage();
      process.exit(1);
    }
    return [parsed.test];
  }

  if (parsed.area) {
    if (!AREAS[parsed.area]) {
      console.error(`Unknown area: ${parsed.area}`);
      printUsage();
      process.exit(1);
    }
    return [...AREAS[parsed.area]];
  }

  if (parsed.all) {
    return Object.keys(TESTS);
  }

  printUsage();
  process.exit(1);
}

async function runTest(testName) {
  const fileName = TESTS[testName];
  const filePath = path.join(__dirname, '..', 'tests', fileName);

  const skipReason = await getSkipReason(testName);
  if (skipReason) {
    console.log(`\n[SKIP] ${testName} -> ${fileName} (${skipReason})`);
    return {
      testName,
      fileName,
      code: 0,
      skipped: true,
      skipReason,
    };
  }

  console.log(`\n[TEST] ${testName} -> ${fileName}`);
  const result = spawnSync(process.execPath, [filePath], {
    stdio: 'inherit',
    env: process.env,
  });

  return {
    testName,
    fileName,
    code: typeof result.status === 'number' ? result.status : 1,
    skipped: false,
    skipReason: null,
  };
}

async function main() {
  const parsed = parseArgs(process.argv);

  // On the full-suite run (the CI path) fail loudly if any test file is not
  // registered, so new tests can never silently drop out of CI coverage.
  if (parsed.all) {
    const unregistered = findUnregisteredTests();
    if (unregistered.length > 0) {
      console.error(
        `[REGISTRY] ${unregistered.length} test file(s) are not registered in TESTS ` +
          `(add them, or list in INTENTIONALLY_UNREGISTERED):`
      );
      unregistered.forEach((name) => console.error(`- ${name}`));
      process.exit(1);
    }
  }

  const selectedTests = resolveSelection(parsed);
  const failures = [];
  const skipped = [];
  const passed = [];
  const statusRows = [];

  for (const testName of selectedTests) {
    const runResult = await runTest(testName);
    if (runResult.skipped) {
      skipped.push(runResult);
      statusRows.push({
        testName: runResult.testName,
        status: 'SKIPPED',
        detail: runResult.skipReason,
      });
      continue;
    }

    if (runResult.code !== 0) {
      failures.push(runResult);
      statusRows.push({
        testName: runResult.testName,
        status: 'FAILED',
        detail: `exit=${runResult.code}`,
      });
      continue;
    }

    passed.push(runResult);
    statusRows.push({
      testName: runResult.testName,
      status: 'PASSED',
      detail: 'passed',
    });
  }

  console.log('\n========================================');
  console.log(colorize('[STATUS] Test summary:', COLORS.cyan));
  statusRows.forEach((row) => {
    console.log(
      `- [${formatStatus(row.status)}] ${row.testName} (${row.detail})`
    );
  });

  console.log('');
  console.log(
    `[COUNT] ${formatStatus('PASSED')}=${passed.length} ${formatStatus('SKIPPED')}=${skipped.length} ${formatStatus('FAILED')}=${failures.length}`
  );

  if (skipped.length > 0) {
    console.log(`[SKIPPED] ${skipped.length} test(s):`);
    skipped.forEach((entry) => {
      console.log(`- ${entry.testName} (${entry.skipReason})`);
    });
  }

  if (failures.length === 0) {
    console.log(
      `[RESULT] All runnable tests passed (${selectedTests.length - skipped.length}/${selectedTests.length}).`
    );
    process.exit(0);
  }

  console.log(
    `[RESULT] ${failures.length} of ${selectedTests.length} test(s) failed:`
  );
  failures.forEach((failure) => {
    console.log(
      `- ${failure.testName} (${failure.fileName}) exit=${failure.code}`
    );
  });
  process.exit(1);
}

main().catch((error) => {
  console.error('[FATAL] test runner failed:', error.message);
  process.exit(1);
});
