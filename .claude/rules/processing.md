---
paths:
  - 'services/scanService.js'
  - 'services/scanControl.js'
  - 'services/documentPipeline.js'
  - 'services/documentProcessingService.js'
  - 'services/webhookQueueService.js'
  - 'services/skipRuleService.js'
  - 'services/ocrBeforeAi.js'
  - 'services/ocrAutoProcessService.js'
  - 'tests/test-document-pipeline-callers.js'
  - 'tests/test-scan-*.js'
  - 'tests/test-skip-rules.js'
  - 'tests/test-ocr-before-ai*.js'
  - 'tests/test-ocr-run-right-away.js'
  - 'tests/test-ocr-auto-process.js'
  - 'tests/test-rescan-*.js'
  - 'tests/test-document-processing-service.js'
  - 'tests/test-ocr-queue-*.js'
---

# Document processing

## One pipeline, four callers

- Scan (`scanService.js`, on `node-cron` at `config.scanInterval`), webhook, manual rescan
  (`webhookQueueService.js`) and the unlock follow-up all go through `processDocument()` in
  `documentPipeline.js`. Do not give a caller its own copy of a check: see E27.
- A behaviour that should differ between callers is a switch in `CALLER_PROFILES`, with a sentence
  saying why. Never branch on `source` inside the pipeline.
- `claim()` before the first check, `release()` in the `finally` after the write-back and the status.
  A caller that cannot claim leaves the document alone; the next scan finds it again.
- Writing the result back stays with the callers (`documentProcessingService.js`, then
  `paperlessService.updateDocument()`), see E27.
- The external API is asked once per run: pass `getExternalApiData` from `externalApiDataForRun()`
  rather than fetching per document.
- An unreachable AI provider records nothing (`aiAvailability.isUnavailableError`): the caller stops
  its run and leaves the documents as they are.

## Order inside `processDocument()`

Processed? → waiting for OCR (`isWaitingForOcr()`, a queue row counts only while OCR is on) →
ignored list (per profile) → failed list → editable? → fetch → skip rules (see E29) → OCR before AI
(see E30) → `MIN_CONTENT_LENGTH` → retry limit (see E28) → analysis. The order is load-bearing: each
step exists so the later, paid steps never run. Keep a new step where it is cheapest.

- Skip rules (`skipRuleService.js`): `MAX_PAGE_COUNT`, `IGNORE_TITLE_PATTERNS` and the text
  fingerprint of ignored documents.
- `OCR_BEFORE_AI` is `off` | `tagged` | `all` (`ocrBeforeAi.js`); `applyOcrBeforeAi` in
  `CALLER_PROFILES` decides which callers use it.
- `retryTracker` is process-wide and counts only for profiles with `trackRetries`; the limit records
  the document on the failed list, so the next run does not start a fresh count.
- `ocrBeforeAiStep()` reads `ocr_queue_history` (`wasEverQueuedForOcr()`), not the queue: a queue
  row disappears when its work is done.
- `PROCESS_PREDEFINED_DOCUMENTS=yes` limits the candidates to documents carrying the `TAGS`; the
  filter sits in `paperlessService.js`, where the scan fetches them.

## OCR queue draining

- The queue drains on its own cron (`OCR_AUTO_PROCESS_*`) or, with `OCR_RUN_RIGHT_AWAY=yes`, through
  `ocrAutoProcessService.afterRun()` at the end of the run that queued a document (counted by
  `documentPipeline.queuedForOcr`). `afterRun()` never throws; call it from a `finally`.
- A trigger during a drain or a scan is held (`waitingTrigger`) and starts one more drain: see E31.
  The scan, the OCR cron in `server.js` and `startWaitingDrain()` each check the other side; a new
  path into the queue needs the same check.
- `DISABLE_AUTOMATIC_PROCESSING=yes`: see E32. `server.js` arms neither cron, and
  `isRightAwayEnabled()` reads the switch live.
- `scanControl.js` holds the scan state and the start/stop levers routes use mid-scan; read it,
  do not keep a second flag.
