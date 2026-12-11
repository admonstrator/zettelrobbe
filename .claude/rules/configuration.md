---
paths:
  - 'config/**'
  - 'services/settings*.js'
  - 'services/setupService.js'
  - 'services/environmentOverview.js'
  - 'services/bootstrapConfigSanitizer.js'
  - 'services/bootIdentity.js'
  - 'services/restartService.js'
  - 'public/js/settings.js'
  - 'routes/settings.js'
  - 'tests/test-env-export.js'
  - 'tests/fixtures/settings-golden.json'
  - 'tests/test-settings-catalog.js'
  - 'tests/test-settings-save-*.js'
  - 'tests/test-injected-env-priority.js'
  - 'tests/test-environment-*.js'
  - 'tests/test-removed-settings.js'
  - 'tests/test-runtime-first-setup-state.js'
---

# Configuration and settings

## Where values come from

- Read live: see E8 (the getter rule is in CLAUDE.md).
- **runtime-first** (default): a legacy `data/.env` is migrated once into
  `data/runtime-overrides.json` and renamed to `.env.migrated`. The overrides are applied onto
  `process.env` at load; `setupService.saveConfig()` writes both the file and `process.env`.
  `CONFIG_SOURCE_MODE=legacy` keeps using `data/.env` directly. Test both modes when you touch the
  load or save path.
- **Protected keys**: see E9. A key is protected when it was in `process.env` at startup
  (`isProtectedRuntimeEnvKey()` in `config/config.js`), except the Dockerfile-baked defaults in
  `DOCKERFILE_BAKED_KEYS` (`NODE_ENV`, `LOG_LEVEL`, `ANONYMIZED_TELEMETRY`,
  `PAPERLESS_AI_COMMIT_SHA`). A new value baked into the image goes into that set, or it locks its
  field for everyone.
- Settings writes go through `setupService` (see E9; `environmentCopies()` keeps the stored copies). The stored settings have a few other writers (the JWT secret
  in `server.js`, `startupMigrations.js`, the `.env` migration in `config/config.js`); check them
  when you change what a write keeps.
- How the page shows a pinned field: see E10. "Take over" (`POST /api/settings/environment/take-over`,
  `storeEnvironmentValues()`, see E11)
  and its undo `removeEnvironmentValues()` are the only writes of a protected key.
- `services/environmentOverview.js` lists what the environment decides: protected keys,
  set-but-removed keys (`REMOVED_SETTINGS` in the catalogue) and values a migration could not
  change (`BLOCKED_CHANGES`).

## The catalogue

- `services/settingsCatalog.js`: see E12. A new setting is one entry (with `field` and `parse` when
  the page saves it), its `fieldMappings` line in `public/js/settings.js`, and for an AI option its
  `AI_OPTIONS` entry in `services/aiProviderRules.js`. `tests/test-settings-catalog.js` checks that
  these lists agree.
- `settingsService.js` turns a form body into an update with the catalogue; `POST /settings` stays
  a thin route over it.
- `tests/test-settings-save-golden.js` pins the save for many form bodies. After a deliberate
  change re-record with `GOLDEN_RECORD=1 node tests/test-settings-save-golden.js` and read the diff.
- A removed setting goes into `REMOVED_SETTINGS`, so a value still set in the environment is shown
  as unused instead of silently ignored.

## Restarts

- Restart keys (see E8) are the catalogue entries with `restart: true`, read through `config/restartRequiredKeys.js`. Making a boot-time consumer read
  live means setting its entry to `restart: false` in the same change.
- `POST /settings` answers `{ restart, restartKeys }`; a restart goes through
  `restartService.requestRestart()`, never `process.exit()`. The page shows its restart note
  from the same list (`data-restart-keys` on `#setupForm`, `data-env-key` on each field).
- `GET /health` carries the per-process `bootId` (`services/bootIdentity.js`); the restart overlay
  reloads only when it sees a new one.

## Names

- Feature toggles are `activate*`, AI restrictions `restrictToExisting*`. The app version is
  `PAPERLESS_AI_VERSION` in `config/config.js`.
