---
paths:
  - 'server.js'
  - 'routes/**'
  - 'middleware/**'
  - 'schemas.js'
  - 'tests/test-route-*.js'
  - 'tests/test-caller-resolver.js'
  - 'tests/test-auth-*.js'
---

# Routes, guards and the API

## Mounting

- One router per feature, flat in `routes/`: swagger-jsdoc reads `./routes/*.js`, not subfolders.
- `server.js` mounts `routes/oidc.js`, `routes/tidyUp.js`, then `routes/index.js`. `routes/index.js`
  runs the two router-wide guards from `middleware/authGate.js` once (`remoteSetupGuard`, see E36;
  `authGate`, see E37) and then mounts the feature routers at `/` in a fixed order. A new router goes
  into that list; its position matters when paths overlap.
- Mount at `/` and write full paths in the router. A mount path strips `req.path` and breaks
  `isPublicPath()`.
- No pathless `router.use` in a feature router: it would run for every request that reaches the
  router, including other features' routes.
- A helper used by one feature lives at the top of its router file; a helper shared by several goes
  to `services/`.

## Guards and the caller

- Every non-public route carries its own guard in its handler stack, `isAuthenticated`
  (`routes/auth.js`) or `protectApiRoute` (`middleware/authGate.js`), see E4. The router-wide guard
  is not enough: `tests/test-route-guard-coverage.js` compares guards by identity, so a local function
  that only carries the name fails.
- Who is calling comes only from `resolveCaller()` in `middleware/caller.js` (see E4). A new guard,
  limiter key or CSRF hook is built from it with a declared policy (`POLICIES` in `authGate.js`);
  never read the token or compare the API key anywhere else — `tests/test-caller-resolver.js` scans
  `routes/`, `middleware/` and `server.js` for that.
- A new public path goes into `PUBLIC_ROUTES` (see E37) and needs a reason; the guard coverage test
  has its own commented `ALLOWLIST`.

## Pinned route layer

- `tests/test-route-table.js` pins every route with its guard chain;
  `tests/test-route-shadowing.js` pins the cross-router order. After a deliberate route change:
  `node tests/test-route-table.js --update`, and read the fixture diff before committing it.
- Moving handlers between files is a refactor: prove it with `scripts/route-proof.js`
  (snapshot / compare / openapi, workflow in its header).
- Changing an endpoint or its response: update its `@swagger` block and run
  `node scripts/regen-openapi.js` in the same change (see E2). Shared schemas live in `schemas.js`.

## Responses

- JSON API responses: see E38. Wrap async handlers in try/catch and answer with a meaningful status.
- SSE: set `X-Accel-Buffering: no` and call `res.flush()` after every `res.write(...)`, or a reverse
  proxy holds the events back.
- DataTables endpoints answer `{ data, recordsTotal, recordsFiltered }`.
