# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Paperless-AI **next** — a community fork of clusterzx/paperless-ai. A Node.js/Express
app that uses LLMs (OpenAI, Ollama, Azure, Anthropic, or any OpenAI-compatible "custom" endpoint) plus
optional OCR to auto-tag, title, classify, and extract metadata for documents in a Paperless-ngx
instance. Server-rendered EJS UI, no frontend framework. Single SQLite database (better-sqlite3, WAL mode).

## Guardrails

- **E1** English only, everywhere in the repository: code, comments, commits, PRs, UI strings, docs. Answer the user in their own language.
- **E2** A change to an API endpoint or response updates its OpenAPI annotation and the regenerated spec in the same change; the spec is never out of sync.
- **E3** The commit body is the only record of a fix (Background / Changes / Testing / Impact / Upstream Status). No changelog or fix Markdown files.
- **E4** Every route that is not public carries its own guard, and who is calling is decided in exactly one place. Why: a second copy of the caller logic is where an auth bypass hides.

## Knowledge

Decisions live in `docs/decisions.md`, one line each, and only there; guardrails live in this file
under "Guardrails". The skill `projektwissen` keeps them:

- Before any change to behaviour, visible text, data or structure: run the skill and check whether a
  decision stands against it. If one does, do not build; ask.
- When the user settles something: record it with the skill. Code says only "see <number>".
- Before reporting work as done: `wissen.py pruefen` from the skill.

## Commands

> ⚠️ **`npm test` / `npm run test` does NOT run tests** — it starts the dev server via nodemon
> (`nodemon server.js`). This is a deliberate quirk of `package.json`.

```bash
# Run the dev server (auto-reload)
npm run test                       # = nodemon server.js
node server.js                     # plain run

# Tests (custom runner — plain node scripts, no jest/mocha)
npm run test:all                   # all tests          (node scripts/run-tests.js --all)
npm run test:list                  # list areas + tests
npm run test:area:security         # an area (auth|security|processing|routes|settings|tooling|…; --list shows all)
node scripts/run-tests.js --test ssrf-url-validation   # single test by name

# Lint / format
npx eslint .                       # flat config: eslint.config.mjs
npx prettier --check .             # .prettierrc.json + .prettierignore
npm run lint:css                   # stylelint over public/css/**/*.css
npm run typecheck                  # tsc --noEmit over the files listed in tsconfig.json

# Production (what Docker runs)
pm2-runtime ecosystem.config.js    # via start-services.sh

# Maintenance
npm run mfa:reset                  # reset MFA for a user
node scripts/regen-openapi.js      # regenerate OPENAPI/openapi.json from @swagger JSDoc
node scripts/route-proof.js snapshot|compare|openapi   # prove a route move changed nothing (see its header)
node tests/test-route-table.js --update                # regenerate the route table fixture after a deliberate route change
```

**Test gotcha:** several tests self-skip unless a server is reachable at `BASE_URL`
(default `http://localhost:3000`) and certain env vars are set — e.g. `rate-limiting`,
`thumbnail-auth-guard`, `scan-stop-flow` (needs `JWT_TOKEN` or `API_KEY`), `login-mfa-flow`
(needs `LOGIN_TEST_USERNAME`/`LOGIN_TEST_PASSWORD`). A "SKIPPED" result is not a failure. To run
the full server-dependent suite, start the server first, then run the tests against it.

## Where things are

Rules files live in `.claude/rules/` and load on their own when you work in their paths.

- `server.js` — Express app, global middleware, CSRF, cron wiring of the scan, SSE progress streams. Rules: `routes.md`.
- `routes/`, `middleware/`, `schemas.js` — one router per feature; guards, limiters, caller resolution; shared swagger schemas. Rules: `routes.md`.
- `services/` — singletons with state (`module.exports = new Foo()`; import them, never `new` them); small stateless helpers export plain functions.
- `services/ai*`, `openaiCompatibleService.js`, `anthropic*`, `analysisPrompt.js`, `serviceUtils.js`, and OCR in `mistralOcrService.js`, `ocr*`, `pdf*`, `unlock*` — AI providers, prompts, tokens, OCR, protected PDFs. Rules: `ai-providers.md`.
- `services/scanService.js`, `documentPipeline.js`, `webhookQueueService.js`, `skipRuleService.js`, `ocrBeforeAi.js`, `ocrAutoProcessService.js` — the document processing flow. Rules: `processing.md`.
- `services/tidyUp*`, `duplicate*`, `entity*`, `tagSimplifyService.js`, `modelFailure.js` — Tidy up. Rules: `tidy-up.md`.
- `config/`, `services/settings*`, `setupService.js`, `environmentOverview.js` — configuration and the settings catalogue. Rules: `configuration.md`.
- `public/`, `views/` — the UI ("zr"): CSS layers, ES modules, EJS views, the settings page. Rules: `ui.md`.
- `models/document.js`, `services/startupMigrations.js` — SQLite at `data/documents.db`, prepared statements, migrations at startup. Key tables: `processed_documents`, `history_documents` (paginated in SQL with `LIMIT/OFFSET`, never in memory), `openai_metrics`, `original_documents`, `users`.
- `services/paperlessService.js` — Paperless-ngx I/O; tags cached for `TAG_CACHE_TTL_SECONDS`. `services/reconciliationService.js` cleans up records of documents deleted in Paperless-ngx (`RECONCILIATION_INTERVAL`).

## Configuration in one paragraph

Config is centralized in `config/config.js` and read entirely from environment variables — there is
no config object you set in code. Its exported values are getters that read `process.env` on every
access (see E8). **Do not cache a config value in a module constant or a service constructor.**
Booleans use `parseEnvBoolean()` (`yes/no`, `true/false`, `1/0`). Details: `.claude/rules/configuration.md`.

## Type checking

No build step and no `.ts` sources: types are JSDoc, checked by `tsc --noEmit` (`npm run typecheck`).
A file is checked only when it starts with `// @ts-check` **and** is listed in `tsconfig.json` `files`
(strict mode); new modules join that way, legacy files stay out until someone types them. The same list
drives an `eslint-plugin-jsdoc` block, so malformed JSDoc in a typed file fails lint.

## CI

Every PR runs `.github/workflows/ci.yml`: ESLint, Prettier and stylelint on the **files changed in
the PR** (the legacy codebase is not fully clean yet — anything you touch must pass), the type check,
the offline test suite (`node scripts/run-tests.js --all`), and an OpenAPI drift check
(`regen-openapi.js` + `git diff`). PRs touching Docker/dependency manifests additionally trigger
`docker-check.yml` (build-only). `security-audit.yml` runs `npm audit` weekly.

## Working conventions

- **Branches:** `{type}-{number}-{short-description}` (e.g. `next-123-improve-history-modal`).
- **Stylelint guards the stylesheets:** duplicate selectors, duplicate properties and unquoted font
  names fail the build. Keep one `@layer` block per file. `no-descending-specificity` is off.

## Docs

In-repo docs are intentionally minimal. Full architecture/config/API reference lives in the separate
docs repo (Astro + Starlight): https://github.com/admonstrator/paperless-ai-next-docs →
https://zettelrob.be/
