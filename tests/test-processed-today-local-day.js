/**
 * Test: "processed today" counts the server's local day
 *
 * processed_at is written by CURRENT_TIMESTAMP and therefore UTC. The count
 * compared its UTC date with the local date, so around midnight documents of
 * the current local day were missing and some of the day before were counted.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// A zone whose local date differs from the UTC date right now, whatever the
// time of the run. Set before SQLite is loaded: it reads the process zone.
process.env.TZ =
  new Date().getUTCHours() >= 11 ? 'Pacific/Kiritimati' : 'Etc/GMT+12';

const originalCwd = process.cwd();
const modelPath = path.resolve(__dirname, '..', 'models', 'document.js');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'processed-today-'));

async function run() {
  // The model opens data/documents.db below the working directory.
  process.chdir(tempDir);
  const documentModel = require(modelPath);
  const Database = require('better-sqlite3');
  const db = new Database(path.join(tempDir, 'data', 'documents.db'));

  try {
    const { utcDay, localDay } = db
      .prepare(
        "SELECT date('now') AS utcDay, date('now', 'localtime') AS localDay"
      )
      .get();
    assert.notStrictEqual(utcDay, localDay, 'the zone must shift the date');

    const insert = db.prepare(
      `INSERT INTO processed_documents (document_id, title, processed_at)
       VALUES (?, ?, datetime('now', 'localtime', 'start of day', ?, 'utc'))`
    );
    insert.run(1, 'first second of today', '+0 seconds');
    insert.run(2, 'last second of today', '+86399 seconds');
    insert.run(3, 'last second of yesterday', '-1 seconds');
    insert.run(4, 'first second of tomorrow', '+86400 seconds');
    db.prepare(
      'INSERT INTO processed_documents (document_id, title) VALUES (?, ?)'
    ).run(5, 'processed right now');

    const status = await documentModel.getCurrentProcessingStatus();
    assert.strictEqual(status.processedToday, 3);
  } finally {
    db.close();
    await documentModel.closeDatabase?.();
  }
}

run()
  .then(() => console.log('✅  processed today counts the local day'))
  .catch((error) => {
    console.error('❌  processed today counts the local day');
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
