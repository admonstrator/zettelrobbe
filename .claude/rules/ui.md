---
paths:
  - 'public/**'
  - 'views/**'
  - 'tests/framework-css.js'
  - 'tests/test-page-rhythm.js'
  - 'tests/test-settings-layout.js'
  - 'tests/test-settings-quick-start.js'
  - 'tests/test-settings-switch-row.js'
  - 'tests/test-settings-save-bar-browser.js'
---

# UI ("zr")

What you write under `public/` is what the browser gets (see E6).

## Stylesheets

- The layer order is declared once, at the top of `public/css/tokens.css` (see E21). A later layer
  beats an earlier one regardless of specificity, so a rule in the wrong file silently loses (or
  wins). Move the rule to the right file; never raise its specificity.
- `pages/*.css` beats the framework layers; the state utilities beat everything.
- Only two link positions in `views/partials/shell/head-start.ejs` are load-bearing: `tokens.css`
  first, `buttons.css` before `forms.css`. `tests/framework-css.js` mirrors the link order.
- Page rhythm: see E18. A page puts its content in one `.zr-stack`, which starts at `--zr-page-pad`;
  cards are spaced by `--zr-card-gap`, both in `tokens.css`.
  `tests/test-page-rhythm.js` fails on a margin or gap a view or page stylesheet sets itself.
- `.hidden` is `!important` on purpose and JS toggles it all over the app. Do not fight it with a
  more specific `display`.
- Before inventing a class, look at `/styleguide` (dev builds, signed in): it renders every
  component once.

## Behaviour

- `public/js/zr.js` is the kernel: theme, drawer, rail, active nav, toast, and the registry that
  imports `public/js/modules/<name>.js` for each `data-module="<name>"` (see E20).
- Classic scripts (`public/js/*.js`) cannot import ES modules. They reach the kernel through
  `window.__zrToast` / `window.zrDialog` (the adapter in `public/js/failed.js`) and never build a
  toast host of their own.
- Icons are `<svg class="zr-icon"><use href="/icons.svg#i-name"/></svg>` (see E19), so
  `querySelector('i')` finds nothing. A new icon is a `<symbol>` in `public/icons.svg`.

## Settings page

- Frame and sections: see E13, E14. `.zr-settings-scroll` is the one scroll region; the save bar
  (`.zr-actionbar`) is a layout row below it. Whether a control sits beside or below its label is
  decided by its type: the "Row forms" comment in `public/css/pages/settings.css`.
- A switch row is `views/partials/settings-switch.ejs` (see E15); its On/Off word is drawn in CSS.
- A field with several values is `views/partials/chip-list.ejs` with `public/js/chip-list.js`
  (`window.zrChipList`, shared with the wizard and Tidy up); it still posts one hidden input.
- Quick start (`views/partials/settings-quick-start.ejs`, `modules/settings-quick-start.js`): a
  control there carries no `name`, only `data-mirror="<id of the real field>"`, and fires the real
  field's events (see E16).
- The AI provider and Tidy up sections render from `AI_OPTIONS` (the `aiOptions` local); an option
  carries `data-providers` to follow the provider switch. Advanced options: see E17.
- A field pinned by the environment is locked by `lockEnvField()` in `public/js/settings.js`
  (see E10).
- Adding a setting: the steps are in `.claude/rules/configuration.md`.
- The groups of the topic list fold (`modules/settings-nav.js`, sessionStorage
  `zr.settings.groups`). "Find a setting" (`modules/settings-find.js`) searches the DOM that is
  there; a field that is not rendered cannot be found.

## Verifying UI work

- The app does not open without a database and a Paperless-ngx instance. Review UI changes with a
  throwaway Express server that renders the EJS views with mock locals and mock API endpoints
  (`tests/helpers/mount-router.js`, `tests/helpers/render-settings.js` show how).
- Review list pages with rows, never only empty: a migration bug once hid in tables only ever seen
  empty.
- `tests/test-settings-save-bar-browser.js` and the browser half of `tests/test-tidy-up-ui.js`
  need Chrome (`CHROME_PATH`) and skip without it.
