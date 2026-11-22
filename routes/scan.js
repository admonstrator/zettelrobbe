'use strict';

/**
 * Scan control: start and stop a scan, the processing status, and the
 * Paperless-ngx webhook that queues a document.
 *
 * Moved verbatim from routes/setup.js; routes/index.js mounts this router at
 * / behind remoteSetupGuard and authGate, and every route keeps its own
 * guard.
 *
 *   POST  /api/scan/now            Trigger immediate document scan
 *   POST  /api/scan/stop           Request graceful stop for active scan
 *   POST  /api/webhook/document    Webhook for document updates
 *   GET   /api/processing-status   Get document processing status
 */

const express = require('express');
const setupService = require('../services/setupService.js');
const paperlessService = require('../services/paperlessService.js');
const documentModel = require('../models/document.js');
const { isAuthenticated } = require('./auth.js');
const scanControl = require('../services/scanControl');
const webhookQueueService = require('../services/webhookQueueService');
const {
  buildScannerHealthSnapshot,
} = require('../services/scannerHealthSnapshot');
const activityService = require('../services/activityService');
const mistralOcrService = require('../services/mistralOcrService');
const ocrAutoProcessService = require('../services/ocrAutoProcessService');
const router = express.Router();

/** How many waiting documents a lane names; the rest is a count. */
const WAITING_LIMIT = 8;

/**
 * What the analysis lane and the OCR lane are doing: what waits, what is in
 * progress and what just finished, plus when the OCR cron reads the queue
 * next. The Task runner reads its status line from it. Built for
 * GET /api/processing-status only.
 */
async function buildActivity() {
  const snapshot = activityService.snapshot();
  const ocrEnabled = mistralOcrService.isEnabled();
  const pending = ocrEnabled
    ? await documentModel.getOcrQueue('pending', { oldestFirst: true })
    : [];
  return {
    analysis: {
      active: snapshot.analysis.active,
      ready: snapshot.analysis.ready,
      waiting: webhookQueueService.getQueuedDocuments(WAITING_LIMIT),
      waitingCount: webhookQueueService.getQueueLength(),
      scan: snapshot.scan,
    },
    ocr: {
      enabled: ocrEnabled,
      active: snapshot.ocr.active,
      ready: snapshot.ocr.ready,
      waiting: pending.slice(0, WAITING_LIMIT).map((item) => ({
        documentId: Number(item.document_id),
        title: String(item.title || `Document ${item.document_id}`),
      })),
      waitingCount: pending.length,
      running: Boolean(ocrAutoProcessService.running),
      // A run queued documents and the queue is read once the scan is over.
      waitingForScan: Boolean(
        ocrAutoProcessService.waitingTrigger && scanControl.isRunning()
      ),
      rightAway: ocrAutoProcessService.isRightAwayEnabled(),
      nextRunAt: ocrAutoProcessService.getNextRunAt(),
    },
  };
}

/**
 * @swagger
 * /api/scan/now:
 *   post:
 *     summary: Trigger immediate document scan
 *     description: |
 *       Initiates an immediate scan of documents in Paperless-ngx that haven't been processed yet.
 *       This endpoint can be used to manually trigger processing without waiting for the scheduled interval.
 *
 *       The scan will:
 *       - Connect to Paperless-ngx API
 *       - Fetch all unprocessed documents
 *       - Process each document with the configured AI service
 *       - Update documents in Paperless-ngx with generated metadata
 *
 *       The process respects the function limitations set in the configuration.
 *     tags:
 *       - Documents
 *       - API
 *     security:
 *       - BearerAuth: []
 *       - ApiKeyAuth: []
 *     responses:
 *       200:
 *         description: Scan trigger processed successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 started:
 *                   type: boolean
 *                 running:
 *                   type: boolean
 *                 stopRequested:
 *                   type: boolean
 *                 message:
 *                   type: string
 *       400:
 *         description: Setup has not been completed yet
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: false
 *                 error:
 *                   type: string
 *                   example: "Setup not completed"
 *       401:
 *         description: Unauthorized - authentication required
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                   example: "Authentication required"
 *       500:
 *         description: Server error
 *       503:
 *         description: Scan control not ready
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                   example: "Error during document scan"
 */
router.post('/api/scan/now', isAuthenticated, async (req, res) => {
  try {
    const isConfigured = await setupService.isConfigured();
    if (!isConfigured) {
      return res.status(400).json({
        success: false,
        error: 'Setup not completed',
      });
    }

    // No user-ID probe here on purpose: the scan runs with the configured API
    // token and never needs the numeric user ID. The guard that used to sit
    // here failed a scan with an unlogged 500 whenever the configured user
    // name did not match a name in /api/users/ (issue #305).
    if (!scanControl.canTriggerScan()) {
      return res.status(503).json({
        success: false,
        error:
          'Scan control is not available yet. Please try again in a moment.',
      });
    }

    const result = await scanControl.triggerScanNow('api-manual');
    return res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error('[ERROR] /api/scan/now:', error);
    return res.status(500).json({
      success: false,
      error: 'Error during document scan trigger',
    });
  }
});

/**
 * @swagger
 * /api/scan/stop:
 *   post:
 *     summary: Request graceful stop for active scan
 *     description: |
 *       Requests a graceful stop of the currently running scan.
 *       The current document is allowed to finish processing before the scan exits.
 *     tags:
 *       - Documents
 *       - API
 *     security:
 *       - BearerAuth: []
 *       - ApiKeyAuth: []
 *     responses:
 *       200:
 *         description: Stop request processed
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 running:
 *                   type: boolean
 *                 stopRequested:
 *                   type: boolean
 *                 message:
 *                   type: string
 *       401:
 *         description: Unauthorized - authentication required
 */
router.post('/api/scan/stop', isAuthenticated, async (req, res) => {
  try {
    if (!scanControl.canRequestStop()) {
      return res.status(503).json({
        success: false,
        error:
          'Scan control is not available yet. Please try again in a moment.',
      });
    }

    const requested = scanControl.requestScanStop();
    const scanState = scanControl.getState();
    return res.json({
      success: true,
      running: Boolean(scanState.running),
      stopRequested: Boolean(scanState.stopRequested),
      message: requested
        ? 'Stop requested. The current document will finish before scan stops.'
        : 'No active scan to stop.',
    });
  } catch (error) {
    console.error('[ERROR] /api/scan/stop:', error);
    return res.status(500).json({
      success: false,
      error: 'Error while requesting scan stop',
    });
  }
});

/**
 * @swagger
 * /api/webhook/document:
 *   post:
 *     summary: Webhook for document updates
 *     description: |
 *       Called by a Paperless-ngx workflow when a document was added or
 *       changed. The request carries the document URL, not an event. The
 *       document ID is read from the part `/documents/<id>/` of that URL, the
 *       document is fetched from Paperless-ngx and put into the analysis queue
 *       with the skip rules applied.
 *
 *       The request is answered only after the queue has been processed, so
 *       the call can take as long as the analysis. An optional `prompt`
 *       replaces the configured system prompt for this run.
 *
 *       Failures to read the URL or to fetch the document are answered with
 *       status 200 and a plain-text message, not with an error status.
 *     tags:
 *       - Documents
 *       - API
 *       - System
 *     security:
 *       - BearerAuth: []
 *       - ApiKeyAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - url
 *             properties:
 *               url:
 *                 type: string
 *                 description: URL of the document in Paperless-ngx. It must contain `/documents/<id>/`.
 *                 example: "https://paperless.example.com/documents/123/"
 *               prompt:
 *                 type: string
 *                 description: Optional system prompt used instead of the configured one for this run
 *     responses:
 *       202:
 *         description: The document was accepted and the queue was processed
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                   example: "Document accepted for processing"
 *                 documentId:
 *                   type: integer
 *                   description: Document ID taken from the URL
 *                   example: 123
 *                 queuePosition:
 *                   type: integer
 *                   description: Number of documents left in the queue after processing
 *                   example: 0
 *       200:
 *         description: |
 *           The call failed. The body is plain text, either `Invalid document URL format` (no `/documents/<id>/` in
 *           the URL, or the document could not be fetched) or
 *           `Internal server error`.
 *         content:
 *           text/plain:
 *             schema:
 *               type: string
 *               example: "Invalid document URL format"
 *       400:
 *         description: The body has no `url`
 *         content:
 *           text/plain:
 *             schema:
 *               type: string
 *               example: "Missing document URL"
 *       404:
 *         description: Paperless-ngx has no document with the ID taken from the URL
 *         content:
 *           text/plain:
 *             schema:
 *               type: string
 *               example: "Document with ID 123 not found"
 *       302:
 *         description: Neither a valid API key nor a valid session was sent; redirects to `/login`
 */
router.post('/api/webhook/document', isAuthenticated, async (req, res) => {
  try {
    const { url, prompt } = req.body;
    if (!url) {
      return res.status(400).send('Missing document URL');
    }

    try {
      const documentId = webhookQueueService.extractDocumentId(url);
      const document = await paperlessService.getDocument(documentId);

      if (!document) {
        return res.status(404).send(`Document with ID ${documentId} not found`);
      }

      webhookQueueService.enqueue(document, { applySkipRules: true });
      if (prompt) {
        console.log('[DEBUG] Using custom prompt:', prompt);
        await webhookQueueService.processQueue(prompt);
      } else {
        await webhookQueueService.processQueue();
      }

      res.status(202).send({
        message: 'Document accepted for processing',
        documentId: documentId,
        queuePosition: webhookQueueService.getQueueLength(),
      });
    } catch (error) {
      console.error(
        '[ERROR] Failed to extract document ID or fetch document:',
        error
      );
      return res.status(200).send('Invalid document URL format');
    }
  } catch (error) {
    console.error('[ERROR] Error in webhook endpoint:', error);
    res.status(200).send('Internal server error');
  }
});

/**
 * @swagger
 * /api/processing-status:
 *   get:
 *     summary: Get document processing status
 *     description: |
 *       Returns the current status of document processing operations.
 *       This endpoint provides information about documents in the processing queue
 *       and the current processing state (active/idle).
 *
 *       The status information can be used by UIs to display progress indicators
 *       and provide real-time feedback about background processing operations.
 *
 *       `scanner` also tells when the automatic scan runs: `scanInterval` is
 *       the cron expression, `lastRunFinishedAt` the end of the last run and
 *       `nextRunAt` the next time the armed scheduler fires (null when
 *       automatic processing is off or the scheduler is not armed). The
 *       dashboard counts down to it between two polls.
 *
 *       `activity` says what the analysis lane and the OCR lane are doing:
 *       the documents that wait, the ones in progress with their
 *       step, and the last ones finished (kept in memory, empty after a
 *       restart). `activity.ocr.nextRunAt` is when the OCR cron reads the
 *       queue next.
 *     tags:
 *       - Documents
 *       - System
 *       - API
 *     security:
 *       - BearerAuth: []
 *       - ApiKeyAuth: []
 *     responses:
 *       200:
 *         description: Processing status retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 isProcessing:
 *                   type: boolean
 *                   description: Whether documents are currently being processed
 *                   example: true
 *                 isScanning:
 *                   type: boolean
 *                   description: Whether a scan loop is currently running
 *                   example: true
 *                 stopRequested:
 *                   type: boolean
 *                   description: Whether a graceful stop has been requested
 *                   example: false
 *                 scanner:
 *                   $ref: '#/components/schemas/ScannerHealth'
 *                 paperless:
 *                   $ref: '#/components/schemas/PaperlessHealth'
 *                 activity:
 *                   $ref: '#/components/schemas/TaskRunnerActivity'
 *                 currentlyProcessing:
 *                   type: object
 *                   description: Details about the document currently being processed (if any)
 *                   properties:
 *                     documentId:
 *                       type: integer
 *                       description: Document ID
 *                       example: 123
 *                     title:
 *                       type: string
 *                       description: Document title
 *                       example: "Invoice #12345"
 *                     status:
 *                       type: string
 *                       description: Current processing status
 *                       example: "processing"
 *       401:
 *         description: Unauthorized - authentication required
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                   example: "Authentication required"
 *       500:
 *         description: Server error
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                   example: "Failed to fetch processing status"
 */
router.get('/api/processing-status', isAuthenticated, async (req, res) => {
  try {
    const status = await documentModel.getCurrentProcessingStatus();
    const scanState = scanControl.getState();
    res.json({
      ...status,
      isScanning: Boolean(scanState.running),
      stopRequested: Boolean(scanState.stopRequested),
      ...buildScannerHealthSnapshot(),
      activity: await buildActivity(),
    });
  } catch {
    res.status(500).json({ error: 'Failed to fetch processing status' });
  }
});

module.exports = router;
