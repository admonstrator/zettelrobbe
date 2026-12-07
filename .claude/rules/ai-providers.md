---
paths:
  - 'services/ai*.js'
  - 'services/openai*.js'
  - 'services/azureService.js'
  - 'services/customService.js'
  - 'services/ollamaService.js'
  - 'services/anthropic*.js'
  - 'services/analysisPrompt.js'
  - 'services/serviceUtils.js'
  - 'services/restrictionPromptService.js'
  - 'services/mistralOcrService.js'
  - 'services/ocrPrompt.js'
  - 'services/ocrTimeout.js'
  - 'services/popplerService.js'
  - 'services/pdf*.js'
  - 'services/unlockFollowUpService.js'
  - 'config/ai-provider-presets.json'
  - 'tests/test-ai-*.js'
  - 'tests/test-anthropic-*.js'
  - 'tests/test-openai-compatible-service.js'
  - 'tests/test-ollama-*.js'
  - 'tests/test-ocr-provider-*.js'
  - 'tests/test-pdf-*.js'
  - 'tests/test-ocr-fallback-ai-errors.js'
  - 'tests/test-mistral-ocr-*.js'
  - 'tests/test-ocr-pdf-render-*.js'
  - 'tests/test-restriction-service.js'
  - 'tests/test-unlock-follow-up.js'
  - 'tests/test-response-truncation-detection.js'
---

# AI providers, prompts and OCR

## Provider and model knowledge

- `services/aiProviderRules.js` holds it (see E35): `PROVIDERS`, `resolveRules(provider, model)` and
  `AI_OPTIONS`. Model-specific behaviour goes into `MODEL_FAMILIES` / `PROVIDER_DEFAULTS` there.
  The module stays pure: no provider calls, no `process.env`.
- `aiServiceFactory.js` picks a service by transport (`SERVICE_BY_TRANSPORT`). `openai`, `azure`
  and `custom` share `openaiCompatibleService.js`, one instance per provider via `forProvider(id)`;
  `openaiService.js`, `azureService.js`, `customService.js` are thin re-exports kept for their
  importers — do not put logic in them.
- Adding an OpenAI-compatible provider: an entry in `PROVIDERS`, a profile in `PROFILES` of
  `openaiCompatibleService.js`, its config block in `config/config.js`, its settings keys in the
  catalogue (see `configuration.md`). A new transport also needs an entry in `SERVICE_BY_TRANSPORT`.
- Every service implements `analyzeDocument(content, doc, existingTags, correspondents)`,
  `generateText(prompt, options)` (options parsed in `aiGenerateOptions.js`) and `checkStatus()`,
  reads `config` at call time and rebuilds its SDK client when key or URL change.

## Anthropic

- Not OpenAI-compatible: `anthropicService.js`, with per-model traits (thinking, effort levels,
  cache minimums), the client factory, usage mapping and the truncation/refusal check in
  `anthropicSupport.js`, shared with Claude OCR.
- Never send `temperature`, and never read `content[0]`: a response can start with a thinking block.
  Use the helpers in `anthropicSupport.js`.
- The analysis prompt and JSON schema come from `analysisPrompt.js`, shared with the
  OpenAI-compatible service. Change it there, once.

## Prompts and tokens

- Placeholders (`%RESTRICTED_TAGS%`, `%RESTRICTED_CORRESPONDENTS%`, `%RESTRICTED_DOCUMENT_TYPES%`,
  `%CUSTOMFIELDS%`) are replaced in `restrictionPromptService.js`; the base prompts live in
  `config/config.js` (`specialPromptPreDefinedTags`, `mustHavePrompt`).
- Entity lists arrive as `[{ id, name }]` or `['name']`. Normalize with `toNameList()` from
  `serviceUtils.js`; never `join()` them directly (that prints `[object Object]` into the prompt).
- `calculateTokens()` / `truncateToTokenLimit()` in `serviceUtils.js`: tiktoken for OpenAI models,
  a character estimate otherwise (÷3 for `claude-*`, ÷4 for the rest).

## OCR and protected PDFs

- `mistralOcrService.js` reads via `mistral`, `ollama` (native `/api/chat` vision), an
  OpenAI-compatible `/v1` endpoint, or `anthropic` (PDFs and images natively). When it runs: see E34.
- The instruction to a vision model comes from `ocrPrompt.js` (`resolveOcrPrompt()`): `OCR_PROMPT`,
  else the provider's built-in prompt. Mistral takes none.
- Password-protected PDFs: see E33. `pdfPasswordService.js` detects and tests passwords with
  poppler's `pdfinfo`; `pdfUnlockService.js` takes the typed password or the `PDF_PASSWORDS` list and hands the one that opens the file to Paperless-ngx 3.0+
  (`POST /api/documents/remove_password/`); `unlockFollowUpService.js` sends the new version through
  the pipeline once (caller profile `unlock`), with the next scan as the fallback.
- `serviceUtils.js` also classifies AI errors for the OCR fallback (`shouldQueueForOcrOnAiError()`);
  a new error marker belongs there, with a case in `tests/test-ocr-fallback-ai-errors.js`.
