/**
 * Test: the tag cache lifetime follows TAG_CACHE_TTL_SECONDS without a restart
 *
 * paperlessService.CACHE_LIFETIME read TAG_CACHE_TTL_SECONDS on its first use
 * and kept that value for the life of the process, although the setting's
 * catalogue entry has no restart flag and config/config.js reads every value
 * on every access. Only a save on the settings page reset it; any other change
 * of the variable was ignored until the next start.
 *
 * Covers:
 * 1. CACHE_LIFETIME follows the variable on every read, the default when it
 *    is unset
 * 2. ensureTagCache() refreshes a cache of a given age or keeps it, by the
 *    lifetime in effect at the time of the call
 * 3. the catalogue entry needs no restart
 */

'use strict';

const assert = require('assert');
const paperlessService = require('../services/paperlessService');
const settingsCatalog = require('../services/settingsCatalog');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`✅  ${name}`);
    passed++;
  } catch (error) {
    console.error(`❌  ${name}`);
    console.error(`    ${error.message}`);
    failed++;
  }
}

const KEY = 'TAG_CACHE_TTL_SECONDS';
const saved = process.env[KEY];

function setTtl(value) {
  if (value === undefined) delete process.env[KEY];
  else process.env[KEY] = value;
}

/**
 * ensureTagCache() on a filled cache of `ageSeconds`; whether it refreshed.
 * The tags live in a CachedNameIdEnum (services/CachedNameIdEnum.js), which
 * asks paperlessService.CACHE_LIFETIME for its lifetime on every check.
 */
async function refreshesAtAge(ageSeconds) {
  const refreshes = [];
  const tags = paperlessService.tags;
  const realFlush = tags.flush_cache;
  const realClient = paperlessService.client;
  const realLog = console.log;
  const realDebug = console.debug;
  tags.flush_cache = async () => {
    refreshes.push(Date.now());
  };
  // ensureTagCache() returns early without a client; the stub never uses it.
  paperlessService.client = /** @type {any} */ ({});
  console.log = () => {};
  console.debug = () => {};
  try {
    tags._add_all([{ id: 1, name: 'Inbox' }]);
    tags.cache_last_fetch_time = Date.now() - ageSeconds * 1000;
    await paperlessService.ensureTagCache();
    return refreshes.length > 0;
  } finally {
    tags.flush_cache = realFlush;
    paperlessService.client = realClient;
    console.log = realLog;
    console.debug = realDebug;
    tags.invalidate();
    tags.cache_last_fetch_time = 0;
  }
}

(async () => {
  try {
    await test('CACHE_LIFETIME follows the variable on every read', () => {
      setTtl(undefined);
      assert.strictEqual(paperlessService.CACHE_LIFETIME, 300 * 1000);
      setTtl('60');
      assert.strictEqual(paperlessService.CACHE_LIFETIME, 60 * 1000);
      setTtl('900');
      assert.strictEqual(paperlessService.CACHE_LIFETIME, 900 * 1000);
      setTtl('');
      assert.strictEqual(paperlessService.CACHE_LIFETIME, 300 * 1000);
    });

    await test('the cache refreshes by the lifetime in effect at the call', async () => {
      setTtl('300');
      assert.strictEqual(
        await refreshesAtAge(120),
        false,
        'two minutes old, five minutes lifetime: kept'
      );
      setTtl('60');
      assert.strictEqual(
        await refreshesAtAge(120),
        true,
        'two minutes old, one minute lifetime: refreshed'
      );
      setTtl('600');
      assert.strictEqual(
        await refreshesAtAge(400),
        false,
        'six minutes old, ten minutes lifetime: kept'
      );
    });

    await test('the catalogue entry needs no restart', () => {
      const entry = settingsCatalog.getEntry(KEY);
      assert.ok(entry, 'catalogued');
      assert.ok(!entry.restart, 'restart: false');
    });
  } finally {
    setTtl(saved);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
