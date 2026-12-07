---
paths:
  - 'services/tidyUp*'
  - 'services/duplicate*'
  - 'services/entity*'
  - 'services/tagSimplifyService.js'
  - 'services/modelFailure.js'
  - 'routes/tidyUp*.js'
  - 'views/tidy-up.ejs'
  - 'public/js/modules/tidy-up*'
  - 'public/css/pages/tidy-up.css'
  - 'tests/test-tidy-up*'
  - 'tests/test-duplicate*'
  - 'tests/test-entity-*'
  - 'tests/test-simplify-*'
  - 'tests/test-tag-simplify-service.js'
  - 'tests/test-model-failure.js'
  - 'tests/test-settings-tidy-up-section.js'
  - 'tests/helpers/fake-tidy-up-api.js'
  - 'tests/helpers/tidy-up-archive.js'
---

# Tidy up (tags and correspondents)

One page, `/tidy-up`, with suggestions (see E22, E26). `/duplicates` and `/simplify` redirect to it.

## Where things go

- `services/tidyUpRunService.js` runs one job (task `tidy-up` in `duplicateReviewJobService`) over
  the existing machinery: `entityNameMatcher` (spelling tiers), `entityMatchAiService.reviewScan()`
  (the model judges pairs spelling cannot settle, with document titles as evidence),
  `tagSimplifyService` (split proposals), `duplicateMergeService` (merge, delete, dismiss, undo, the
  merge log). Never re-implement a merge, undo or dismissal in the run service: call those services,
  so the merge log, History and the undo chain stay one thing.
- `services/tidyUpSuggestions.js` is the one suggestion shape, a pure module (no I/O, no model
  calls). Certainty is decided in `certaintyFor()` (see E23); `tests/test-tidy-up-contract.js` pins
  every case.
- Every sentence the page says lives in `services/tidyUpWording.js`: not in the view, the route or
  a front-end module. `public/js/modules/tidy-up-cards.js` shows the API's sentences as given and
  only dresses the names in them as chips, found from the suggestion's fields, never by parsing.
- Rule names and percentages: see E24. `tests/test-tidy-up-ui.js` scans the page text outside
  Details for machinery words.
- Model failures: classify them where they happen into a kind of `services/modelFailure.js` (set
  `error.failureKind` where the code knows it); the notice comes from `failureNotice()` in the
  wording module (see E25). `tests/test-model-failure.js` checks that every message pattern still
  occurs in the source that throws it, so rewording such a message fails that test on purpose.
- The page calls `/api/tidy-up/*` (`routes/tidyUp.js`) and the few `/api/duplicates/*` and
  `/api/simplify/*` endpoints it still needs (vocabulary, dismissals, AI review memory, undo) in
  `routes/tidyUpSupport.js`. The rest of that legacy API is gone; do not bring it back.

## What bites

- One writer at a time: a second decide or undo while one writes gets a 409 that names the running
  activity. Keep that when adding an action.
- `tests/test-tidy-up-wording.js` reads every sentence like a person: no "undefined", "NaN", "0
  pairs" or technical words; body sentences end with a full stop, titles do not.
- `test-tidy-up-run` and `test-tidy-up-endpoints` drive the real services against a fake
  Paperless-ngx and a fake model (`tests/helpers/tidy-up-archive.js`); `test-tidy-up-ui` renders the
  page against `tests/helpers/fake-tidy-up-api.js` and needs Chrome for its browser half
  (`TIDY_UP_SHOTS=<dir>` writes screenshots). They listen on 127.0.0.1, so a sandbox without local
  port binding fails them with EPERM.
