'use strict';

/**
 * An AI provider that is not there is not a document that failed (issue
 * #451). After a host restart Zettelrobbe can be up before the provider
 * (Ollama in a VM that is still booting); every document analysed in that
 * window used to land on the failed list on its first try and stay there.
 *
 * Pins:
 *   1. which failures can mean "the provider is gone" (connect / transport /
 *      neither), and that only a transport failure asks the status endpoint
 *   2. the wait for the provider: looks again, resumes what waits, once
 *   3. the pipeline: no failure row, no attempt, processing mark cleared;
 *      a transport failure the provider answers for is still the document's
 *   4. the scan: stops at the first such document, reports ai_unavailable,
 *      resumes by itself unless automatic processing is off
 *   5. the webhook queue: keeps the entry and the ones behind it, resumes
 *   6. an OCR run: OCR provider gone -> back to pending; AI provider gone
 *      after OCR -> text kept, no failure row; the OCR drain stops
 *   7. migration 19 takes the old connection failures off the failed list
 *
 * Runs offline: collaborators are replaced through the require cache; the
 * pipeline, the scan, the queue and the availability module run for real.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const AVAILABILITY = require.resolve('../services/aiAvailability');
const MODEL_PATH = path.join(ROOT, 'models', 'document.js');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`  [FAIL] ${name}: ${error.message}`);
  }
}

function inject(modulePath, exports) {
  require.cache[modulePath] = {
    id: modulePath,
    filename: modulePath,
    loaded: true,
    exports,
  };
}

/** Runs fn with the console silenced; returns what it returned. */
async function quiet(fn) {
  const saved = {};
  for (const level of ['log', 'info', 'debug', 'warn', 'error']) {
    saved[level] = console[level];
    console[level] = () => {};
  }
  try {
    return await fn();
  } finally {
    Object.assign(console, saved);
  }
}

/** Lets detached callbacks run. */
async function settle() {
  for (let i = 0; i < 20; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

const REFUSED = {
  document: { tags: [], correspondent: null },
  metrics: null,
  error: 'connect ECONNREFUSED 192.168.1.20:11434',
  errorCode: 'ECONNREFUSED',
};
const TIMED_OUT = {
  document: { tags: [], correspondent: null },
  metrics: null,
  error:
    'AI response timeout reached. Please check provider availability and timeout settings.',
  errorCode: 'ECONNABORTED',
};
const ANALYSIS = { document: { title: 'Phone bill' } };
const TEXT = 'Invoice for the phone line, September. '.repeat(4);
const DOC = { id: 7, title: 'Scan 0007' };
const DOC_8 = { id: 8, title: 'Scan 0008' };

/** A fresh availability module whose status endpoint answers `status`. */
function freshAvailability(status = { status: 'ok' }) {
  delete require.cache[AVAILABILITY];
  const aiAvailability = require(AVAILABILITY);
  aiAvailability.reset();
  const probes = [];
  aiAvailability.serviceProvider = () => ({
    checkStatus: async () => {
      probes.push(1);
      if (status instanceof Error) throw status;
      return typeof status === 'function' ? status() : status;
    },
  });
  return { aiAvailability, probes };
}

/* ── 3-5: the pipeline, the scan and the webhook queue over fakes ──────── */

const modulePaths = {
  config: require.resolve('../config/config'),
  documentModel: require.resolve('../models/document'),
  paperlessService: require.resolve('../services/paperlessService'),
  aiServiceFactory: require.resolve('../services/aiServiceFactory'),
  mistralOcrService: require.resolve('../services/mistralOcrService'),
  skipRuleService: require.resolve('../services/skipRuleService'),
  documentProcessingService:
    require.resolve('../services/documentProcessingService'),
  externalApiService: require.resolve('../services/externalApiService'),
  ocrAutoProcessService: require.resolve('../services/ocrAutoProcessService'),
  duplicateReviewJobService:
    require.resolve('../services/duplicateReviewJobService'),
  duplicateMergeService: require.resolve('../services/duplicateMergeService'),
  scanHealthService: require.resolve('../services/scanHealthService'),
  dashboardStatsService: require.resolve('../services/dashboardStatsService'),
  setupService: require.resolve('../services/setupService'),
  thumbnailCache: require.resolve('../services/thumbnailCache'),
};
const underTest = [
  path.join(ROOT, 'services', 'documentPipeline.js'),
  path.join(ROOT, 'services', 'scanService.js'),
  path.join(ROOT, 'services', 'webhookQueueService.js'),
];

/**
 * Fresh fakes. `analyses` is what the AI service answers, in order; the last
 * one repeats.
 */
function makeWorld({
  analyses = [ANALYSIS],
  documents = [DOC],
  ocrEnabled = false,
  status = { status: 'ok' },
  automaticProcessing = true,
} = {}) {
  const calls = {
    analyzed: [],
    failedRows: [],
    statuses: [],
    cleared: [],
    saved: [],
    health: [],
  };
  let index = 0;
  const fakes = {
    config: {
      minContentLength: 10,
      scanInterval: '*/30 * * * *',
      restrictToExistingTags: 'no',
      restrictToExistingCorrespondents: 'yes',
      externalApiConfig: { enabled: 'no' },
      disableAutomaticProcessing: automaticProcessing ? 'no' : 'yes',
    },
    documentModel: {
      isDocumentProcessed: async () => false,
      isDocumentIgnored: async () => false,
      isDocumentFailed: async () => false,
      setProcessingStatus: async (id, title, value) =>
        calls.statuses.push([id, value]),
      clearProcessingStatusByDocumentId: async (id) => calls.cleared.push(id),
      addFailedDocument: async (id, title, reason) =>
        calls.failedRows.push([id, reason]),
      getOcrQueueItem: async () => null,
      addToOcrQueue: async () => true,
      wasEverQueuedForOcr: async () => false,
      deleteDocumentsIdList: async () => true,
    },
    paperlessService: {
      checkConnection: async () => ({
        reachable: true,
        authorized: true,
        error: null,
      }),
      getAllDocuments: async () => documents,
      getPermissionOfDocument: async () => true,
      getDocumentContent: async () => TEXT,
      getDocument: async (id) => ({ id, title: `Doc ${id}`, page_count: 1 }),
      getTags: async () => [],
      listCorrespondentsNames: async () => [],
      listDocumentTypesNames: async () => [],
    },
    aiServiceFactory: {
      getService: () => ({
        analyzeDocument: async (content, tags, corr, types, id) => {
          calls.analyzed.push(id);
          const next = analyses[Math.min(index, analyses.length - 1)];
          index += 1;
          return next;
        },
        checkStatus: async () => status,
      }),
    },
    mistralOcrService: {
      isEnabled: () => ocrEnabled,
      isDocumentActivelyProcessing: () => false,
    },
    skipRuleService: { apply: async () => false },
    documentProcessingService: {
      buildUpdateData: async () => ({ title: 'Phone bill' }),
      saveDocumentChanges: async (id) => calls.saved.push(id),
    },
    externalApiService: { fetchData: async () => null },
    ocrAutoProcessService: { running: false, afterRun: () => null },
    duplicateReviewJobService: { isRunning: () => false },
    duplicateMergeService: { isWriting: () => false },
    scanHealthService: {
      RUN_STATUS: {
        OK: 'ok',
        PAPERLESS_UNREACHABLE: 'paperless_unreachable',
        AI_UNAVAILABLE: 'ai_unavailable',
        ERROR: 'error',
      },
      recordRunStart: () => {},
      recordConnectivity: () => {},
      recordRunResult: (result) => calls.health.push(result),
    },
    dashboardStatsService: { invalidate: () => {}, refresh: async () => {} },
    setupService: { isConfigured: async () => true },
    thumbnailCache: { removeThumbnailCacheForDocumentIds: async () => {} },
  };
  for (const key of Object.keys(modulePaths)) {
    delete require.cache[modulePaths[key]];
    inject(modulePaths[key], fakes[key]);
  }
  for (const modulePath of underTest) delete require.cache[modulePath];

  const { aiAvailability } = freshAvailability();
  // The provider's own status endpoint, as the factory hands it out.
  aiAvailability.serviceProvider = () => fakes.aiServiceFactory.getService();
  require('../services/scanControl').reset();
  return {
    calls,
    aiAvailability,
    pipeline: require(underTest[0]),
    loadScan: () => require(underTest[1]),
    loadQueue: () => require(underTest[2]),
  };
}

async function main() {
  console.log('AI provider unavailable (issue #451)');

  /* ── 1. which failures can mean the provider is gone ────────────────── */

  await test('a refused or unresolvable connection is a connect failure', () => {
    const { aiAvailability } = freshAvailability();
    assert.strictEqual(aiAvailability.failureClass(REFUSED), 'connect');
    for (const code of [
      'ENOTFOUND',
      'EAI_AGAIN',
      'EHOSTUNREACH',
      'ENETUNREACH',
    ]) {
      assert.strictEqual(
        aiAvailability.failureClass({ error: `x ${code}`, errorCode: code }),
        'connect',
        code
      );
    }
    // An Error that carries the code on its cause, as the OCR run wraps it.
    const wrapped = new Error('Ollama failed: connect ECONNREFUSED', {
      cause: Object.assign(new Error('connect ECONNREFUSED'), {
        code: 'ECONNREFUSED',
      }),
    });
    assert.strictEqual(aiAvailability.failureClass(wrapped), 'connect');
  });

  await test('timeouts, 5xx and SDK connection errors are transport failures', () => {
    const { aiAvailability } = freshAvailability();
    assert.strictEqual(aiAvailability.failureClass(TIMED_OUT), 'transport');
    assert.strictEqual(
      aiAvailability.failureClass({ error: 'Connection error.' }),
      'transport'
    );
    assert.strictEqual(
      aiAvailability.failureClass({
        error: 'Request failed with status code 503',
      }),
      'transport'
    );
  });

  await test('an answer the provider gave is neither', () => {
    const { aiAvailability } = freshAvailability();
    for (const failure of [
      { error: 'Invalid JSON response from API' },
      { error: 'Incorrect API key provided', errorCode: 'invalid_api_key' },
      { error: 'Request failed with status code 404' },
      { error: '' },
      null,
    ]) {
      assert.strictEqual(
        aiAvailability.failureClass(failure),
        null,
        JSON.stringify(failure)
      );
    }
  });

  await test('a connect failure counts without asking the status endpoint', async () => {
    const { aiAvailability, probes } = freshAvailability({ status: 'ok' });
    assert.strictEqual(await aiAvailability.isUnavailable(REFUSED), true);
    assert.strictEqual(probes.length, 0);
  });

  await test('a transport failure counts only when the status endpoint is gone too', async () => {
    const down = freshAvailability({
      status: 'error',
      error: 'connect ECONNREFUSED 192.168.1.20:11434',
      errorCode: 'ECONNREFUSED',
    });
    assert.strictEqual(
      await down.aiAvailability.isUnavailable(TIMED_OUT),
      true
    );
    assert.strictEqual(down.probes.length, 1);

    const up = freshAvailability({ status: 'ok', model: 'llama3' });
    assert.strictEqual(await up.aiAvailability.isUnavailable(TIMED_OUT), false);

    // Answered with an error: the provider is there.
    const answered = freshAvailability({
      status: 'error',
      error: 'Request failed with status code 404',
    });
    assert.strictEqual(
      await answered.aiAvailability.isUnavailable(TIMED_OUT),
      false
    );

    // No detail at all: never pause on a guess.
    const silent = freshAvailability({ status: 'error' });
    assert.strictEqual(
      await silent.aiAvailability.isUnavailable(TIMED_OUT),
      false
    );

    const thrown = freshAvailability(
      Object.assign(new Error('getaddrinfo ENOTFOUND ollama'), {
        code: 'ENOTFOUND',
      })
    );
    assert.strictEqual(
      await thrown.aiAvailability.isUnavailable(TIMED_OUT),
      true
    );
  });

  /* ── 2. waiting for the provider ─────────────────────────────────────── */

  await test('the wait looks again until the provider answers, then resumes once', async () => {
    let answers = false;
    const { aiAvailability, probes } = freshAvailability(() =>
      answers
        ? { status: 'ok' }
        : {
            status: 'error',
            error: 'connect ECONNREFUSED',
            errorCode: 'ECONNREFUSED',
          }
    );
    const resumed = [];
    await quiet(async () => {
      aiAvailability.markUnavailable('connect ECONNREFUSED');
      aiAvailability.whenAvailable('scan', () => resumed.push('scan'));
      aiAvailability.whenAvailable('scan', () => resumed.push('scan again'));
      assert.ok(aiAvailability.timer, 'a look is scheduled');

      clearTimeout(aiAvailability.timer);
      aiAvailability.timer = null;
      await aiAvailability.recheck();
      assert.deepStrictEqual(resumed, []);
      assert.ok(aiAvailability.timer, 'the next look is scheduled');
      assert.ok(aiAvailability.unavailableSince);

      answers = true;
      clearTimeout(aiAvailability.timer);
      aiAvailability.timer = null;
      await aiAvailability.recheck();
      await settle();
    });
    assert.deepStrictEqual(
      resumed,
      ['scan again'],
      'one callback per key, once'
    );
    assert.strictEqual(probes.length, 2);
    assert.strictEqual(aiAvailability.timer, null, 'no more looks');
    assert.strictEqual(aiAvailability.unavailableSince, null);
    assert.strictEqual(aiAvailability.waiting.size, 0);
    aiAvailability.reset();
  });

  await test('the pauses between looks grow and then repeat', () => {
    const { aiAvailability } = freshAvailability();
    assert.deepStrictEqual(
      [...aiAvailability.RECHECK_DELAYS_MS],
      [30000, 60000, 120000, 300000]
    );
  });

  await test('an analysis that works resumes what waits without another look', async () => {
    const { aiAvailability, probes } = freshAvailability();
    const resumed = [];
    await quiet(async () => {
      aiAvailability.markUnavailable('connect ECONNREFUSED');
      aiAvailability.whenAvailable('webhook-queue', () =>
        resumed.push('queue')
      );
      aiAvailability.markAvailable();
      await settle();
    });
    assert.deepStrictEqual(resumed, ['queue']);
    assert.strictEqual(probes.length, 0);
    assert.strictEqual(aiAvailability.timer, null);
  });

  /* ── 3. the pipeline ─────────────────────────────────────────────────── */

  for (const ocrEnabled of [false, true]) {
    await test(`pipeline, OCR ${ocrEnabled ? 'on' : 'off'}: a refused connection records nothing`, async () => {
      const world = makeWorld({ analyses: [REFUSED], ocrEnabled });
      const error = await quiet(() =>
        world.pipeline
          .processDocument(DOC, [], [], [], { source: 'scan' })
          .then(
            () => null,
            (thrown) => thrown
          )
      );
      assert.ok(world.aiAvailability.isUnavailableError(error), String(error));
      assert.deepStrictEqual(world.calls.failedRows, []);
      assert.deepStrictEqual(world.calls.cleared, [7]);
      assert.strictEqual(world.pipeline.retryTracker.get(7), undefined);
      assert.ok(world.aiAvailability.unavailableSince);
      world.aiAvailability.reset();
    });
  }

  await test('pipeline: an outage never uses up the attempts of a document', async () => {
    const world = makeWorld({ analyses: [REFUSED] });
    await quiet(async () => {
      for (let run = 0; run < 5; run += 1) {
        await world.pipeline
          .processDocument(DOC, [], [], [], { source: 'scan' })
          .catch(() => {});
      }
    });
    assert.deepStrictEqual(world.calls.analyzed, [7, 7, 7, 7, 7]);
    assert.deepStrictEqual(world.calls.failedRows, []);
    world.aiAvailability.reset();
  });

  await test("pipeline: a timeout the provider answers for stays the document's failure", async () => {
    const world = makeWorld({
      analyses: [TIMED_OUT],
      status: { status: 'ok', model: 'llama3' },
    });
    const error = await quiet(() =>
      world.pipeline.processDocument(DOC, [], [], [], { source: 'scan' }).then(
        () => null,
        (thrown) => thrown
      )
    );
    assert.ok(error && !world.aiAvailability.isUnavailableError(error));
    assert.deepStrictEqual(world.calls.failedRows, [[7, 'ECONNABORTED']]);
    assert.strictEqual(world.aiAvailability.unavailableSince, null);
  });

  /* ── 4. the scan ─────────────────────────────────────────────────────── */

  await test('scan: stops at the first document, reports ai_unavailable, waits to resume', async () => {
    const world = makeWorld({ analyses: [REFUSED], documents: [DOC, DOC_8] });
    const scan = world.loadScan();
    await quiet(() => scan.scanDocuments('scheduler'));
    assert.deepStrictEqual(
      world.calls.analyzed,
      [7],
      'document 8 is not tried'
    );
    assert.deepStrictEqual(world.calls.failedRows, []);
    assert.deepStrictEqual(world.calls.statuses, [[7, 'processing']]);
    assert.deepStrictEqual(world.calls.health, [
      {
        status: 'ai_unavailable',
        error:
          'The AI provider is not reachable: connect ECONNREFUSED 192.168.1.20:11434',
      },
    ]);
    assert.ok(world.aiAvailability.waiting.has('scan'));
    world.aiAvailability.reset();
  });

  await test('scan: once the provider answers the scan starts again by itself', async () => {
    const world = makeWorld({
      analyses: [REFUSED, ANALYSIS],
      documents: [DOC, DOC_8],
    });
    const scan = world.loadScan();
    await quiet(async () => {
      await scan.scanDocuments('scheduler');
      world.aiAvailability.markAvailable();
      await settle();
      for (let i = 0; i < 50 && scan.scanControl.running; i += 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    });
    assert.deepStrictEqual(world.calls.analyzed, [7, 7, 8]);
    assert.deepStrictEqual(world.calls.saved, [7, 8]);
    assert.strictEqual(world.calls.health[1].status, 'ok');
    world.aiAvailability.reset();
  });

  await test('scan: without automatic processing nothing starts by itself', async () => {
    const world = makeWorld({
      analyses: [REFUSED],
      automaticProcessing: false,
    });
    const scan = world.loadScan();
    await quiet(() => scan.scanDocuments('api-manual'));
    assert.strictEqual(world.aiAvailability.waiting.size, 0);
    assert.strictEqual(world.calls.health[0].status, 'ai_unavailable');
    world.aiAvailability.reset();
  });

  /* ── 5. the webhook queue ────────────────────────────────────────────── */

  await test('webhook queue: keeps the entry and the ones behind it, then resumes', async () => {
    const world = makeWorld({ analyses: [REFUSED] });
    const queue = world.loadQueue();
    queue.enqueue(DOC, { applySkipRules: true });
    queue.enqueue(DOC_8, { applySkipRules: true });
    await quiet(() => queue.processQueue());

    assert.deepStrictEqual(world.calls.analyzed, [7]);
    assert.deepStrictEqual(
      queue.getQueuedDocuments().map((entry) => entry.documentId),
      [7, 8]
    );
    assert.strictEqual(queue.waitingForAi, true);
    assert.deepStrictEqual(world.calls.failedRows, []);
    assert.ok(
      !world.calls.statuses.some(([, value]) => value === 'failed'),
      'no failed mark'
    );

    // A delivery meanwhile waits as well.
    await quiet(() => queue.processQueue());
    assert.deepStrictEqual(world.calls.analyzed, [7]);

    // The provider answers: the queue goes on by itself.
    world.calls.analyzed.length = 0;
    const factory = require(modulePaths.aiServiceFactory);
    const service = factory.getService();
    factory.getService = () => ({
      ...service,
      analyzeDocument: async (content, tags, corr, types, id) => {
        world.calls.analyzed.push(id);
        return ANALYSIS;
      },
    });
    await quiet(async () => {
      world.aiAvailability.markAvailable();
      await settle();
    });
    assert.deepStrictEqual(world.calls.analyzed, [7, 8]);
    assert.strictEqual(queue.getQueueLength(), 0);
    assert.strictEqual(queue.waitingForAi, false);
    world.aiAvailability.reset();
  });

  /* ── 6. OCR ──────────────────────────────────────────────────────────── */

  const ocrPaths = {
    paperlessService: require.resolve('../services/paperlessService'),
    documentModel: require.resolve('../models/document'),
    aiServiceFactory: require.resolve('../services/aiServiceFactory'),
    mistralOcrService: require.resolve('../services/mistralOcrService'),
  };

  async function runOcr({ performOcr, runAiAnalysis }) {
    for (const modulePath of Object.values(ocrPaths)) {
      delete require.cache[modulePath];
    }
    const { aiAvailability } = freshAvailability();
    const calls = { statuses: [], failedRows: [] };
    inject(ocrPaths.paperlessService, {});
    inject(ocrPaths.aiServiceFactory, { getService: () => ({}) });
    inject(ocrPaths.documentModel, {
      getOcrQueueItem: async () => ({ document_id: 7, title: 'Invoice' }),
      updateOcrQueueStatus: async (id, status) => {
        calls.statuses.push(status);
        return true;
      },
      removeFromOcrQueue: async () => true,
      resetFailedDocument: async () => true,
      addFailedDocument: async (id, title, reason) => {
        calls.failedRows.push(reason);
        return true;
      },
    });
    const ocr = require(ocrPaths.mistralOcrService);
    ocr.downloadDocumentAsBase64 = async () => ({
      base64: 'ZmFrZQ==',
      mimeType: 'image/png',
    });
    ocr.performOcr = performOcr;
    ocr.writeBackContent = async () => true;
    ocr._runAiAnalysis = runAiAnalysis;
    const error = await quiet(() =>
      ocr.processQueueItem(7, { autoAnalyze: true }).then(
        () => null,
        (thrown) => thrown
      )
    );
    return { calls, error, aiAvailability };
  }

  await test('OCR: an OCR provider that refuses the connection sends the item back to pending', async () => {
    const { calls, error, aiAvailability } = await runOcr({
      performOcr: async () => {
        throw Object.assign(
          new Error('connect ECONNREFUSED 192.168.1.20:11434'),
          {
            code: 'ECONNREFUSED',
          }
        );
      },
      runAiAnalysis: async () => ({ title: 'x' }),
    });
    assert.strictEqual(error.code, aiAvailability.OCR_UNAVAILABLE_CODE);
    assert.ok(aiAvailability.isProviderGoneError(error));
    assert.deepStrictEqual(calls.statuses, ['processing', 'pending']);
    assert.deepStrictEqual(calls.failedRows, []);
  });

  await test('OCR: an OCR timeout stays a failure of the document', async () => {
    const { calls, error, aiAvailability } = await runOcr({
      performOcr: async () => {
        throw Object.assign(new Error('timeout of 120000ms exceeded'), {
          code: 'ECONNABORTED',
        });
      },
      runAiAnalysis: async () => ({ title: 'x' }),
    });
    assert.ok(!aiAvailability.isProviderGoneError(error));
    assert.deepStrictEqual(calls.statuses, ['processing', 'failed']);
    assert.deepStrictEqual(calls.failedRows, ['ocr_failed']);
  });

  await test('OCR: an AI provider gone after OCR keeps the text and records nothing', async () => {
    const { calls, error, aiAvailability } = await runOcr({
      performOcr: async () => 'Recovered text',
      runAiAnalysis: async () => {
        throw require(AVAILABILITY).unavailableError('connect ECONNREFUSED');
      },
    });
    assert.ok(aiAvailability.isUnavailableError(error));
    assert.deepStrictEqual(calls.statuses, ['processing', 'done']);
    assert.deepStrictEqual(calls.failedRows, []);
  });

  await test('OCR drain: stops at the first item a provider did not answer for', async () => {
    const drainPaths = {
      config: require.resolve('../config/config'),
      paperlessService: require.resolve('../services/paperlessService'),
      mistralOcrService: require.resolve('../services/mistralOcrService'),
      documentModel: require.resolve('../models/document'),
      service: require.resolve('../services/ocrAutoProcessService'),
    };
    for (const modulePath of Object.values(drainPaths)) {
      delete require.cache[modulePath];
    }
    const { aiAvailability } = freshAvailability();
    const tried = [];
    inject(drainPaths.config, {
      mistralOcr: {
        enabled: 'yes',
        autoProcessEnabled: 'yes',
        autoProcessInterval: '*/15 * * * *',
        autoProcessBatchSize: 10,
        autoAnalyze: 'yes',
      },
    });
    inject(drainPaths.paperlessService, {
      checkConnection: async () => ({ reachable: true, authorized: true }),
    });
    inject(drainPaths.mistralOcrService, {
      isEnabled: () => true,
      processQueueItem: async (id) => {
        tried.push(id);
        throw Object.assign(new Error('Ollama failed: connect ECONNREFUSED'), {
          code: aiAvailability.OCR_UNAVAILABLE_CODE,
        });
      },
    });
    inject(drainPaths.documentModel, {
      getOcrQueue: async () =>
        [1, 2, 3].map((id) => ({ document_id: id, status: 'pending' })),
    });
    const service = require(drainPaths.service);
    const logs = [];
    const logger = {
      debug: () => {},
      info: (line) => logs.push(line),
      warn: (line) => logs.push(line),
      error: (line) => logs.push(line),
    };
    const result = await service.drainQueue(logger);
    assert.deepStrictEqual(tried, [1]);
    assert.strictEqual(result.failed, 0);
    assert.ok(
      logs.some((line) => line.includes('Auto-processing stopped')),
      logs.join('\n')
    );
    for (const modulePath of Object.values(drainPaths)) {
      delete require.cache[modulePath];
    }
  });

  /* ── 7. migration 19 ─────────────────────────────────────────────────── */

  await test('migration 19 takes the old connection failures off the failed list', () => {
    const dir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'zr-ai-unavailable-mig-')
    );
    fs.mkdirSync(path.join(dir, 'data'));
    const run = (code) => {
      const result = spawnSync(process.execPath, ['-e', code], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, LOG_LEVEL: 'error' },
      });
      if (result.status !== 0) {
        throw new Error(`child failed: ${result.stderr || result.stdout}`);
      }
      return result.stdout;
    };
    const sqlite = JSON.stringify(require.resolve('better-sqlite3'));
    try {
      run(`require(${JSON.stringify(MODEL_PATH)});`);
      run(`
        const Database = require(${sqlite});
        const db = new Database('data/documents.db');
        db.pragma('user_version = 18');
        const add = db.prepare('INSERT INTO failed_documents (document_id, title, failed_reason, source) VALUES (?, ?, ?, ?)');
        add.run(1, 'refused', 'ECONNREFUSED', 'ai');
        add.run(2, 'no host', 'EHOSTUNREACH', 'ai');
        add.run(3, 'timed out', 'ETIMEDOUT', 'ai');
        add.run(4, 'generic', 'ai_failed_ocr_disabled', 'ai');
        add.run(5, 'ocr', 'ECONNREFUSED', 'ocr');
        const mark = db.prepare("INSERT INTO processing_status (document_id, title, status) VALUES (?, ?, 'failed')");
        for (const id of [1, 2, 3]) mark.run(id, 'x');
        db.close();
      `);
      const out = run(`
        require(${JSON.stringify(MODEL_PATH)});
        const Database = require(${sqlite});
        const db = new Database('data/documents.db', { readonly: true });
        const failedIds = db.prepare('SELECT document_id FROM failed_documents ORDER BY document_id').all().map((r) => r.document_id);
        const marked = db.prepare('SELECT document_id FROM processing_status ORDER BY document_id').all().map((r) => r.document_id);
        const version = db.pragma('user_version', { simple: true });
        process.stdout.write('RESULT' + JSON.stringify({ failedIds, marked, version }));
      `);
      const result = JSON.parse(out.slice(out.indexOf('RESULT') + 6));
      assert.ok(result.version >= 19, `version ${result.version}`);
      assert.deepStrictEqual(result.failedIds, [3, 4, 5]);
      assert.deepStrictEqual(result.marked, [3]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
