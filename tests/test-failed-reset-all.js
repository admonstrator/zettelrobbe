const assert = require('assert');
const fs = require('fs').promises;
const path = require('path');
const os = require('os');

async function run() {
  const originalCwd = process.cwd();
  const tempRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'paperless-failed-reset-all-')
  );

  try {
    process.chdir(tempRoot);

    const documentModel = require('../models/document');

    await documentModel.addFailedDocument(101, 'Doc A', 'ocr_failed', 'ocr');
    await documentModel.addFailedDocument(
      202,
      'Doc B',
      'ai_failed_after_ocr',
      'ai'
    );
    await documentModel.addFailedDocument(
      303,
      'Doc C',
      'insufficient_content_lt_10',
      'ai'
    );

    await documentModel.setProcessingStatus(101, 'Doc A', 'failed');
    await documentModel.setProcessingStatus(202, 'Doc B', 'failed');
    await documentModel.setProcessingStatus(999, 'Unrelated', 'failed');

    // OCR queue rows: a failed one goes back to pending on reset, a
    // password-protected one (see E33) and one of OCR before AI (see E30)
    // stay failed, one of a document not on the failed list is left alone.
    await documentModel.addToOcrQueue(101, 'Doc A', 'short_content');
    await documentModel.updateOcrQueueStatus(101, 'failed');
    await documentModel.addToOcrQueue(202, 'Doc B', 'short_content');
    await documentModel.markOcrQueuePasswordProtected(202);
    await documentModel.addFailedDocument(505, 'Doc E', 'ocr_failed', 'ocr');
    await documentModel.addToOcrQueue(505, 'Doc E', 'ocr_before_ai');
    await documentModel.updateOcrQueueStatus(505, 'failed');
    await documentModel.addToOcrQueue(999, 'Unrelated', 'short_content');
    await documentModel.updateOcrQueueStatus(999, 'failed');

    // A single reset requeues the document's failed OCR row.
    await documentModel.addFailedDocument(404, 'Doc D', 'ocr_failed', 'ocr');
    await documentModel.addToOcrQueue(404, 'Doc D', 'short_content');
    await documentModel.updateOcrQueueStatus(404, 'failed');
    assert.strictEqual(await documentModel.resetFailedDocument(404), true);
    const ocr404 = await documentModel.getOcrQueueItem(404);
    assert.strictEqual(
      ocr404.status,
      'pending',
      'single reset should requeue the failed OCR row'
    );
    assert.strictEqual(ocr404.processed_at, null);

    const firstCount = await documentModel.resetAllFailedDocuments();
    assert.strictEqual(
      firstCount,
      4,
      'should reset all entries currently in failed queue'
    );

    const afterFirstReset = await documentModel.getFailedDocumentsPaginated({
      search: '',
      limit: 25,
      offset: 0,
    });
    assert.strictEqual(
      afterFirstReset.total,
      0,
      'failed queue should be empty after reset all'
    );

    const processing101 =
      await documentModel.getProcessingStatusByDocumentId(101);
    const processing202 =
      await documentModel.getProcessingStatusByDocumentId(202);
    const processing999 =
      await documentModel.getProcessingStatusByDocumentId(999);

    assert.strictEqual(
      processing101,
      null,
      'processing status for reset documents should be cleared'
    );
    assert.strictEqual(
      processing202,
      null,
      'processing status for reset documents should be cleared'
    );
    assert.ok(
      processing999,
      'unrelated processing status should remain untouched'
    );

    assert.strictEqual(
      (await documentModel.getOcrQueueItem(101)).status,
      'pending',
      'reset all should requeue failed OCR rows'
    );
    assert.strictEqual(
      (await documentModel.getOcrQueueItem(202)).status,
      'failed',
      'a password-protected OCR row stays failed'
    );
    assert.strictEqual(
      (await documentModel.getOcrQueueItem(505)).status,
      'failed',
      'an OCR before AI row stays failed (see E30)'
    );
    assert.strictEqual(
      (await documentModel.getOcrQueueItem(999)).status,
      'failed',
      'an OCR row of a document not on the failed list is left alone'
    );

    const secondCount = await documentModel.resetAllFailedDocuments();
    assert.strictEqual(
      secondCount,
      0,
      'second reset should be idempotent when queue is already empty'
    );

    console.log('PASS test-failed-reset-all');
  } finally {
    process.chdir(originalCwd);

    try {
      const documentModel = require('../models/document');
      await documentModel.closeDatabase();
    } catch {
      // Ignore close failures from partially initialized test state.
    }

    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

run().catch((error) => {
  console.error('FAIL test-failed-reset-all');
  console.error(error);
  process.exit(1);
});
