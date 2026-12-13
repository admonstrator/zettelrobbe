/**
 * The JSON example in the analysis prompts names no document type and no
 * correspondent of its own. Regression coverage for issue #257: an English
 * example value ("Invoice/Contract/...") was copied by small models instead
 * of an existing German document type, and "xxxxxxxx" as the correspondent
 * said nothing against returning the whole postal address.
 */
const assert = require('assert');

const config = require('../config/config');
const ollamaService = require('../services/ollamaService');

const prompts = {
  mustHavePrompt: config.mustHavePrompt,
  specialPromptPreDefinedTags: config.specialPromptPreDefinedTags,
  ollamaSystemPrompt: ollamaService._generateSystemPrompt(''),
};

for (const [name, prompt] of Object.entries(prompts)) {
  assert.ok(
    !/Invoice\/Contract/.test(prompt),
    `${name} carries no English document type example`
  );
  assert.ok(
    prompt.includes('"correspondent": "<name of the sender, without address>"'),
    `${name} asks for the sender's name without address`
  );
}

for (const name of ['mustHavePrompt', 'ollamaSystemPrompt']) {
  assert.ok(
    prompts[name].includes(
      '"document_type": "<document type in the language of the document>"'
    ),
    `${name} shows a language-neutral document type`
  );
}

console.log('PASS test-analysis-prompt-examples');
