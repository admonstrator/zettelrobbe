# Decisions

One line per decision: what holds, and a sentence "Why:" where the reason is not obvious. No dates
and no history; a superseded decision is rewritten or deleted, the past lives in Git. Code points
here with "see" and the number. Every fact has exactly this one home. Guardrails live in CLAUDE.md.

<!-- zaehler: E43 -->

## project

- **E5** A fix arrives with a test that fails without it. Why: most code here is written with AI assistance, so the regression test and the review are where the quality comes from.
- **E6** There is no frontend framework and no build step: the browser gets the files under public/ exactly as they are written.
- **E7** The app has exactly one account, the administrator the setup wizard creates. Single sign-on adds no users; it is a second way to sign in to that one account.

## configuration

- **E8** Every setting is an environment variable, read live: a value saved on the settings page applies to the next call without a restart. Only keys that something reads once at boot need a restart, and the server restarts only when one of them changed.
- **E9** A variable the operator sets in the container environment wins over the value saved in the app. A save never writes such a key and never deletes its stored copy, because that copy applies once the environment line is gone.
- **E10** The settings page does not explain which side wins: a field pinned by the environment is disabled with a short note naming the key. The .env export is the one expert surface.
- **E11** "Take over" stores the value in effect without changing which side wins.
- **E12** Every settings key has exactly one catalogue entry; the save, the wizard prefill and the .env export derive from it, and a test keeps the page's field list in step with it. A new setting starts as a catalogue entry, not hand-written markup.

## settings page

- **E13** The settings page shows one topic at a time. The window itself does not scroll; the save bar appears only with unsaved changes and never covers a field.
- **E14** A section inside a topic is a ruled block, never a card inside a card.
- **E15** Every switch row carries a hint.
- **E16** Quick start shows summaries computed from the real fields. Its controls only mirror real fields; there is never a second control that posts a setting.
- **E17** The AI provider and Tidy up sections each have one "Advanced options" disclosure, closed by default; the browser remembers whether it was opened.

## look and layout

- **E18** Every page has one rhythm: its content starts at the page padding and the distance between two cards comes only from the shared card gap: 16 px, 12 px on narrow screens. No page sets its own spacing between cards.
- **E19** Icons come only from the one SVG sprite; there is no icon font.
- **E20** A page loads only the behaviour modules it declares, one module per job.
- **E39** There is one toast for the whole app.
- **E21** Every stylesheet rule sits in a cascade layer; an unlayered rule would outrank all of them.

## tidy up

- **E22** Tidy up shows suggestions that a person accepts or declines. Accept carries out the merge, split or delete at once, with one Undo per batch.
- **E23** When the model judges a pair "different", that beats every spelling rule. A pair the model did not answer keeps its spelling rule, capped at "likely".
- **E24** Percentages and rule names appear only inside a card's Details.
- **E25** When the model fails, the page says what happened, what it means and what to do.
- **E26** A run's suggestions live only until the next run; they are not stored.
- **E40** Tidy up writes one change to Paperless-ngx at a time: while a change is written or a run is going, another is refused with a request to try again. Why: two writers on the same tags or correspondents would undo each other.

## processing

- **E27** Scan, webhook and manual rescan protect a document the same way; each deliberate difference between them is named in one place. A document is analysed by one caller at a time and counts as complete only after the result is written back to Paperless-ngx.
- **E28** A document that keeps failing gets three scan attempts and then goes to the failed list.
- **E29** Skip rules move a document to the ignored list before any OCR or AI call. They apply to the scan and the webhook, not to a manual rescan, and a document someone unignores is exempt from them.
- **E30** OCR before AI happens at most once per document, ever, and never for a manual rescan.
- **E31** OCR and a scan never call the model at the same time.
- **E32** With automatic processing switched off, nothing reads the OCR queue on its own.
- **E41** The automatic scan runs every 30 minutes unless configured otherwise.

## documents and OCR

- **E33** Zettelrobbe never writes a decrypted file itself. A password-protected PDF stops before any provider call; Paperless-ngx removes the password and keeps the result as a new version of the same document.
- **E34** A document with too little text (under 10 characters by default) goes to OCR before any AI call when OCR is on, and to the failed list when it is off. OCR also steps in when AI analysis fails on a document with little text.

## AI providers

- **E35** Knowledge about providers and models lives in one rules module; a service never carries model-specific behaviour of its own.

## access

- **E36** While setup is open, it can only be done from localhost.
- **E37** The routes that need no sign-in are a fixed list, matched on whole path segments.
- **E42** Passkeys sign in to the one account without password and without the authenticator code; password sign-in stays available beside them. Adding a passkey asks for the current password.
- **E43** With Cloudflare Access switched on, a request carrying a valid Access token (team domain, audience, signature, expiry) is signed in to the one account and skips the authenticator code. Who gets in is decided only by the Access policy in Cloudflare. Without a token the normal sign-in stays as a fallback.

## API

- **E38** API responses have one shape: success with data and a message, or failure with an error.
