//settings.js

/* global Sortable, zrDialog */

/**
 * Shows the AI options whose data-providers list names `provider` and hides
 * the others. The list comes from AI_OPTIONS in services/aiProviderRules.js
 * through the view; this function holds no list of its own.
 */
function applyProviderOptions(provider) {
  document
    .querySelectorAll('[data-ai-option][data-providers]')
    .forEach((row) => {
      const providers = row.dataset.providers.split(',').filter(Boolean);
      row.classList.toggle('hidden', !providers.includes(provider));
    });
  resetModelPickers(provider);
}

/**
 * Shows or hides the blocks that belong to a switch but stand in a section
 * of their own, away from it: the OCR settings under "When OCR runs" and
 * "How OCR reads a document", the answer settings of the external API. Each
 * names its switch in data-shown-by; "Find a setting" reads the same
 * attribute (modules/settings-nav.js).
 */
function showBlocksOf(switchId, shown) {
  document
    .querySelectorAll(`[data-shown-by="${switchId}"]`)
    .forEach((block) => block.classList.toggle('hidden', !shown));
}

/* The model pickers (control type 'model' in settings.ejs, today only
   "Model for Tidy up"). The select is the one element the form submits and
   the env lock marks: its first option means "no model of its own", the
   last one, "Other…", carries whatever is typed into the text field it
   reveals, so the select's value is always the model id. */
function syncModelPickerOther(select) {
  const input = document.querySelector(
    `[data-model-other-input="${select.id}"]`
  );
  if (!input) return;
  const chosen = select.selectedOptions[0];
  const isOther = Boolean(chosen && chosen.hasAttribute('data-model-other'));
  input.classList.toggle('hidden', !isOther);
}

/* Lists `value` (when it is not listed yet), keeps "Other…" last and
   selects `value`; an empty value selects the placeholder. */
function settleModelPicker(select, value) {
  const id = String(value || '').trim();
  let other = select.querySelector('option[data-model-other]');
  if (!other) {
    other = document.createElement('option');
    other.textContent = 'Other…';
    other.dataset.modelOther = '';
  }
  other.value = '';
  const listed = [...select.options].some(
    (option) => option !== other && option.value === id
  );
  if (id && !listed) select.appendChild(new Option(id, id));
  select.appendChild(other);
  select.value = id;
  syncModelPickerOther(select);
}

/* A provider switch makes a fetched list stale: back to the placeholder
   and the stored value. Azure has no model discovery, so no Fetch button. */
function resetModelPickers(provider) {
  document.querySelectorAll('select[data-model-picker]').forEach((select) => {
    select.innerHTML = '';
    select.appendChild(new Option(select.dataset.placeholder || '', ''));
    settleModelPicker(select, select.dataset.storedValue || '');
    document
      .querySelector(`[data-model-fetch="${select.id}"]`)
      ?.classList.toggle('hidden', provider === 'azure');
  });
}

class FormManager {
  constructor() {
    this.form = document.getElementById('setupForm');
    this.aiProvider = document.getElementById('aiProvider');
    this.tokenLimit = document.getElementById('tokenLimit');
    this.responseTokens = document.getElementById('responseTokens');
    this.showTags = document.getElementById('showTags');
    this.aiProcessedTag = document.getElementById('aiProcessedTag');
    this.usePromptTags = document.getElementById('usePromptTags');
    this.systemPrompt = document.getElementById('systemPrompt');
    this.systemPromptBtn = document.getElementById('systemPromptBtn');
    this.disableAutomaticProcessing = document.getElementById(
      'disableAutomaticProcessing'
    );
    this.initialize();
  }

  initialize() {
    this.toggleProviderSettings();
    this.toggleTagsInput();
    this.handleDisableAutomaticProcessing();

    if (this.aiProvider)
      this.aiProvider.addEventListener('change', () =>
        this.toggleProviderSettings()
      );
    if (this.tokenLimit)
      this.tokenLimit.addEventListener('input', () =>
        this.validateTokenLimit()
      );
    if (this.responseTokens)
      this.responseTokens.addEventListener('input', () =>
        this.validateResponseTokens()
      );
    if (this.showTags)
      this.showTags.addEventListener('change', () => this.toggleTagsInput());
    if (this.aiProcessedTag)
      this.aiProcessedTag.addEventListener('change', () =>
        this.toggleAiTagInput()
      );
    if (this.usePromptTags)
      this.usePromptTags.addEventListener('change', () =>
        this.togglePromptTagsInput()
      );
    if (this.disableAutomaticProcessing)
      this.disableAutomaticProcessing.addEventListener('change', () =>
        this.handleDisableAutomaticProcessing()
      );

    this.initializePasswordToggles();

    if (this.usePromptTags && this.usePromptTags.value === 'yes') {
      this.disablePromptElements();
    }

    this.toggleAiTagInput();
    this.togglePromptTagsInput();
  }

  validateTokenLimit() {
    const value = parseInt(this.tokenLimit.value, 10);
    if (isNaN(value) || value < 1) {
      this.tokenLimit.setCustomValidity(
        'Document length limit: a whole number above 0.'
      );
    } else {
      this.tokenLimit.setCustomValidity('');
    }
  }

  validateResponseTokens() {
    const value = parseInt(this.responseTokens.value, 10);
    if (isNaN(value) || value < 0) {
      this.responseTokens.setCustomValidity(
        'Answer length: a whole number, 0 or more.'
      );
    } else {
      this.responseTokens.setCustomValidity('');
    }
  }

  handleDisableAutomaticProcessing() {
    if (!this.form || !this.disableAutomaticProcessing) {
      return;
    }

    // Create a hidden input if it doesn't exist
    let hiddenInput = document.getElementById(
      'disableAutomaticProcessingValue'
    );
    if (!hiddenInput) {
      hiddenInput = document.createElement('input');
      hiddenInput.type = 'hidden';
      hiddenInput.id = 'disableAutomaticProcessingValue';
      hiddenInput.name = 'disableAutomaticProcessing';
      this.form.appendChild(hiddenInput);
    }

    // Update the hidden input value based on checkbox state
    hiddenInput.value = this.disableAutomaticProcessing.checked ? 'yes' : 'no';
  }

  toggleProviderSettings() {
    if (!this.aiProvider) {
      return;
    }

    const provider = this.aiProvider.value;
    const openaiSettings = document.getElementById('openaiSettings');
    const ollamaSettings = document.getElementById('ollamaSettings');
    const customSettings = document.getElementById('customSettings');
    const azureSettings = document.getElementById('azureSettings');
    const anthropicSettings = document.getElementById('anthropicSettings');

    // Get all provider-specific fields
    const openaiKey = document.getElementById('openaiKey');
    const ollamaUrl = document.getElementById('ollamaUrl');
    const ollamaModel = document.getElementById('ollamaModel');
    const customBaseUrl = document.getElementById('customBaseUrl');
    const customApiKey = document.getElementById('customApiKey');
    const customModel = document.getElementById('customModel');
    const azureApiKey = document.getElementById('azureApiKey');
    const azureEndpoint = document.getElementById('azureEndpoint');
    const azureDeploymentName = document.getElementById('azureDeploymentName');
    const azureApiVersion = document.getElementById('azureApiVersion');

    if (
      !openaiSettings ||
      !ollamaSettings ||
      !customSettings ||
      !azureSettings
    ) {
      return;
    }

    // Hide all settings sections first
    openaiSettings.classList.add('hidden');
    ollamaSettings.classList.add('hidden');
    customSettings.classList.add('hidden');
    azureSettings.classList.add('hidden');
    anthropicSettings?.classList.add('hidden');

    // Options that do not apply to this provider leave with it. They stay
    // in the form, so switching back finds them as they were.
    applyProviderOptions(provider);

    // Reset all required fields
    openaiKey.required = false;
    ollamaUrl.required = false;
    ollamaModel.required = false;
    customBaseUrl.required = false;
    customApiKey.required = false;
    customModel.required = false;
    azureApiKey.required = false;
    azureEndpoint.required = false;
    azureDeploymentName.required = false;
    azureApiVersion.required = false;

    // Show and set required fields based on selected provider
    switch (provider) {
      case 'openai':
        openaiSettings.classList.remove('hidden');
        break;
      case 'ollama':
        ollamaSettings.classList.remove('hidden');
        ollamaUrl.required = true;
        ollamaModel.required = true;
        break;
      case 'custom':
        customSettings.classList.remove('hidden');
        customBaseUrl.required = true;
        customModel.required = true;
        break;
      case 'azure':
        azureSettings.classList.remove('hidden');
        azureEndpoint.required = true;
        azureDeploymentName.required = true;
        // The API version has a default and sits under Advanced options, so
        // it is not required.
        break;
      case 'anthropic':
        // Nothing is required here: an empty key keeps the stored one (the
        // save route refuses when there is none), and the model has a default.
        anthropicSettings?.classList.remove('hidden');
        break;
    }
  }

  // Rest of the class methods remain the same
  toggleTagsInput() {
    if (!this.showTags) {
      return;
    }

    // Switched off, the list keeps its pills, so switching back on brings
    // them back; the save sends it empty then (see the submit handler).
    const showTags = this.showTags.value;
    const tagsInputSection = document.getElementById('tagsInputSection');

    if (showTags === 'yes') {
      tagsInputSection.classList.remove('hidden');
    } else {
      tagsInputSection.classList.add('hidden');
    }
  }

  toggleAiTagInput() {
    if (!this.aiProcessedTag) {
      return;
    }

    const showAiTag = this.aiProcessedTag.value;
    const aiTagNameSection = document.getElementById('aiTagNameSection');

    if (showAiTag === 'yes') {
      aiTagNameSection.classList.remove('hidden');
    } else {
      aiTagNameSection.classList.add('hidden');
    }
  }

  togglePromptTagsInput() {
    if (!this.usePromptTags) {
      return;
    }

    const usePromptTags = this.usePromptTags.value;
    const promptTagsSection = document.getElementById('promptTagsSection');

    if (usePromptTags === 'yes') {
      promptTagsSection.classList.remove('hidden');
      this.disablePromptElements();
    } else {
      promptTagsSection.classList.add('hidden');
      this.enablePromptElements();
    }
  }

  disablePromptElements() {
    if (!this.systemPrompt || !this.systemPromptBtn) {
      return;
    }
    this.systemPrompt.disabled = true;
    this.systemPromptBtn.disabled = true;
    this.systemPrompt.classList.add('opacity-50', 'cursor-not-allowed');
    this.systemPromptBtn.classList.add('opacity-50', 'cursor-not-allowed');
  }

  enablePromptElements() {
    if (!this.systemPrompt || !this.systemPromptBtn) {
      return;
    }
    this.systemPrompt.disabled = false;
    this.systemPromptBtn.disabled = false;
    this.systemPrompt.classList.remove('opacity-50', 'cursor-not-allowed');
    this.systemPromptBtn.classList.remove('opacity-50', 'cursor-not-allowed');
  }

  initializePasswordToggles() {
    document.querySelectorAll('[data-input]').forEach((toggle) => {
      toggle.addEventListener('click', (e) => {
        const inputId = e.currentTarget.dataset.input;
        this.togglePassword(inputId);
      });
    });
  }

  togglePassword(inputId) {
    const input = document.getElementById(inputId);
    if (!input) return;

    const revealed = input.type === 'password';
    input.type = revealed ? 'text' : 'password';

    // The reveal button carries an SVG sprite, not a font icon: swapping the
    // symbol is what changes the eye. The old code toggled FontAwesome classes
    // on a querySelector('i') that returns null since the UI migration, so it
    // threw on every click and the icon never changed.
    const use = input.nextElementSibling?.querySelector('use');
    if (use) {
      use.setAttribute(
        'href',
        revealed ? '/icons.svg#i-eye-off' : '/icons.svg#i-eye'
      );
    }
  }
}

// Lists of values
/* Every list on the page (tags, ignore tags, tags to remove, prompt tags,
   title patterns, single sign-on scopes) is a row of removable pills,
   rendered by views/partials/chip-list.ejs and driven by /js/chip-list.js,
   which the setup wizard and Tidy up share. Each list keeps the hidden input
   the form has always posted, in the format it always had: the values
   joined with a comma, the scopes with a space. A list pinned by the
   environment is locked by lockChipField below. */
function initializeChipLists() {
  const form = document.getElementById('setupForm');
  if (form && window.zrChipList) window.zrChipList.attachAll(form);
}

// Prompt Management
class PromptManager {
  constructor() {
    this.systemPrompt = document.getElementById('systemPrompt');
    this.exampleButton = document.getElementById('systemPromptBtn');
    this.initialize();
  }

  initialize() {
    this.exampleButton.addEventListener('click', () => this.prefillExample());
  }

  prefillExample() {
    const examplePrompt = `You are a personalized document analyzer. Your task is to analyze documents and extract relevant information.

Analyze the document content and extract the following information into a structured JSON object:

1. title: Create a concise, meaningful title for the document
2. correspondent: Identify the sender/institution but do not include addresses
3. tags: Select up to 4 relevant thematic tags
4. document_date: Extract the document date (format: YYYY-MM-DD)
5. document_type: Determine a precise type that classifies the document (e.g. Invoice, Contract, Employer, Information and so on)
6. language: Determine the document language (e.g. "de" or "en")
      
Important rules for the analysis:

For tags:
- FIRST check the existing tags before suggesting new ones
- Use only relevant categories
- Maximum 4 tags per document, less if sufficient (at least 1)
- Avoid generic or too specific tags
- Use only the most important information for tag creation
- The output language is the one used in the document! IMPORTANT!

For the title:
- Short and concise, NO ADDRESSES
- Contains the most important identification features
- For invoices/orders, mention invoice/order number if available
- The output language is the one used in the document! IMPORTANT!

For the correspondent:
- Identify the sender or institution
  When generating the correspondent, always create the shortest possible form of the company name (e.g. "Amazon" instead of "Amazon EU SARL, German branch")

For the document date:
- Extract the date of the document
- Use the format YYYY-MM-DD
- If multiple dates are present, use the most relevant one

For the language:
- Determine the document language
- Use language codes like "de" for German or "en" for English
- If the language is not clear, use "und" as a placeholder`;

    this.systemPrompt.value = examplePrompt;
  }
}

function initializeCoreSettings() {
  new FormManager();
  initializeChipLists();
  new PromptManager();
}

function initializeFormHandlers() {
  const settingsBootstrap = window.__SETTINGS_BOOTSTRAP__ || {};
  const aiProviderPresets = Array.isArray(settingsBootstrap.aiProviderPresets)
    ? settingsBootstrap.aiProviderPresets
    : [];
  // Claude models and defaults as services/anthropicSupport.js defines them.
  const anthropicOptions = settingsBootstrap.anthropic || {};
  const anthropicSuggestedModelIds = (
    Array.isArray(anthropicOptions.suggestedModels)
      ? anthropicOptions.suggestedModels
      : []
  )
    .map((entry) => String(entry?.id || '').trim())
    .filter(Boolean);

  const aiProviderSelect = document.getElementById('aiProvider');
  const ollamaUrlInput = document.getElementById('ollamaUrl');
  const ollamaApiKeyInput = document.getElementById('ollamaApiKey');
  const ollamaModelInput = document.getElementById('ollamaModel');
  const customBaseUrlInput = document.getElementById('customBaseUrl');
  const customApiKeyInput = document.getElementById('customApiKey');
  const customModelInput = document.getElementById('customModel');
  const fetchAiModelsBtn = document.getElementById('fetchAiModelsBtn');
  const fetchCustomAiModelsBtn = document.getElementById(
    'fetchCustomAiModelsBtn'
  );
  const anthropicApiKeyInput = document.getElementById('anthropicApiKey');
  const anthropicModelInput = document.getElementById('anthropicModel');
  const anthropicApiUrlInput = document.getElementById('anthropicApiUrl');
  const fetchAnthropicModelsBtn = document.getElementById(
    'fetchAnthropicModelsBtn'
  );

  const ocrEnabledSelect = document.getElementById('mistralOcrEnabled');
  const ocrFieldsContainer = document.getElementById('ocrFieldsContainer');
  const ocrProviderSelect = document.getElementById('ocrProvider');
  const ocrApiUrlContainer = document.getElementById('ocrApiUrlContainer');
  const ocrApiKeyContainer = document.getElementById('ocrApiKeyContainer');
  const ocrApiUrlInput = document.getElementById('ocrApiUrl');
  const ocrApiKeyInput = document.getElementById('ocrApiKey');
  const ocrModelInput = document.getElementById('mistralOcrModel');
  const ocrPromptInput = document.getElementById('ocrPrompt');
  const ocrValidationTimeoutInput = document.getElementById(
    'ocrValidationTimeout'
  );
  const fetchOcrModelsBtn = document.getElementById('fetchOcrModelsBtn');
  const testOcrBtn = document.getElementById('testOcrBtn');
  const ocrTestState = document.getElementById('ocrTestState');

  const setButtonLoading = (button, loading, loadingText = 'Loading…') => {
    if (!button) return;
    if (loading) {
      if (!button.dataset.originalHtml) {
        button.dataset.originalHtml = button.innerHTML;
      }
      button.disabled = true;
      button.innerHTML = `<svg class="zr-icon zr-icon--sm zr-icon--spin" aria-hidden="true"><use href="/icons.svg#i-refresh"/></svg><span>${loadingText}</span>`;
      return;
    }

    button.disabled = false;
    if (button.dataset.originalHtml) {
      button.innerHTML = button.dataset.originalHtml;
    }
  };

  /* `grouping` is optional and only used by the OCR dropdown: it splits the
     list into a recommended group and the rest, preselecting the first
     recommended entry. Without it the select renders flat, exactly as before.
     The recommendation is a hint, never a filter — vision support is detected
     from model names, and a name says nothing certain about what a model can
     read. */
  const populateModelSelect = (
    selectElement,
    models,
    placeholder = 'Choose a model',
    grouping = null
  ) => {
    if (!selectElement) return;
    selectElement.innerHTML = '';

    const emptyOption = document.createElement('option');
    emptyOption.value = '';
    emptyOption.textContent = placeholder;
    selectElement.appendChild(emptyOption);

    const normalizeList = (list) =>
      Array.from(
        new Set(
          (Array.isArray(list) ? list : [])
            .map((model) => String(model || '').trim())
            .filter(Boolean)
        )
      );

    const uniqueModels = normalizeList(models);
    const appendOption = (parent, model) => {
      const option = document.createElement('option');
      option.value = model;
      option.textContent = model;
      parent.appendChild(option);
    };

    const recommended = grouping
      ? normalizeList(grouping.recommended).filter((model) =>
          uniqueModels.includes(model)
        )
      : [];
    const rest = uniqueModels.filter((model) => !recommended.includes(model));

    if (recommended.length > 0 && rest.length > 0) {
      const recommendedGroup = document.createElement('optgroup');
      recommendedGroup.label = grouping.recommendedLabel || 'Recommended';
      recommended.forEach((model) => appendOption(recommendedGroup, model));
      selectElement.appendChild(recommendedGroup);

      const restGroup = document.createElement('optgroup');
      restGroup.label = grouping.otherLabel || 'Other models';
      rest.forEach((model) => appendOption(restGroup, model));
      selectElement.appendChild(restGroup);
    } else {
      uniqueModels.forEach((model) => appendOption(selectElement, model));
    }

    const preferred = String(grouping?.preferred || '').trim();
    if (preferred && uniqueModels.includes(preferred)) {
      selectElement.value = preferred;
      return;
    }

    const firstRecommended = recommended.length > 0 ? recommended[0] : null;
    selectElement.value =
      firstRecommended || (uniqueModels.length > 0 ? uniqueModels[0] : '');
  };

  const fetchModels = async (url, payload) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
      throw new Error(
        result.error || result.message || 'Could not load the models.'
      );
    }

    return {
      models: Array.isArray(result.models) ? result.models : [],
      resolvedApiUrl: String(result.resolvedApiUrl || '').trim(),
      live: result.live,
      message: String(result.message || '').trim(),
    };
  };

  /* The connection fields of one provider block, as the model discovery
     route takes them: OpenAI needs no URL, Azure has no discovery. An empty
     token means the stored key; the route resolves it. */
  const getProviderConnection = (provider) => {
    const read = (id) =>
      String(document.getElementById(id)?.value || '').trim();
    switch (provider) {
      case 'openai':
        return { discovery: true, apiUrl: '', token: read('openaiKey') };
      case 'custom':
        return {
          discovery: true,
          apiUrl: read('customBaseUrl'),
          token: read('customApiKey'),
        };
      case 'ollama':
        return {
          discovery: true,
          apiUrl: read('ollamaUrl'),
          token: read('ollamaApiKey'),
        };
      case 'anthropic':
        return {
          discovery: true,
          apiUrl: read('anthropicApiUrl'),
          token: read('anthropicApiKey'),
        };
      default:
        return { discovery: false, apiUrl: '', token: '' };
    }
  };

  /* The provider field is one list: its value is the provider, and the
     entries that share the custom provider (Mistral, LM Studio, "Other …")
     tell apart by data-choice and by their address. */
  const trimSlashes = (value) => {
    let text = String(value || '').trim();
    while (text.endsWith('/')) text = text.slice(0, -1);
    return text;
  };

  const aiChoiceFor = (provider, apiUrl) => {
    if (provider !== 'custom') {
      return aiProviderPresets.find((entry) => entry.provider === provider);
    }
    const url = trimSlashes(apiUrl);
    return (
      (url &&
        aiProviderPresets.find(
          (entry) =>
            entry.provider === 'custom' &&
            entry.apiUrl &&
            trimSlashes(entry.apiUrl) === url
        )) ||
      aiProviderPresets.find(
        (entry) => entry.provider === 'custom' && !entry.apiUrl
      )
    );
  };

  /* Shows the entry a provider and a custom address stand for, without
     touching any field. */
  const showAiProviderChoice = (provider, apiUrl) => {
    const choice = aiChoiceFor(provider, apiUrl);
    const option = Array.from(aiProviderSelect?.options || []).find((entry) =>
      choice ? entry.dataset.choice === choice.id : entry.value === provider
    );
    if (option) option.selected = true;
  };

  const refreshAiProviderChoice = () => {
    if (!aiProviderSelect) return;
    showAiProviderChoice(aiProviderSelect.value, customBaseUrlInput?.value);
  };

  /* A select shows a value only when it has an option for it. */
  const setModelValue = (select, value) => {
    if (!select || !value) return;
    if (!Array.from(select.options).some((option) => option.value === value)) {
      select.appendChild(new Option(value, value));
    }
    select.value = value;
  };

  /* What picking an entry fills in. A custom entry brings its address, and
     its model unless the address was already its own; "Other" clears an
     address that belongs to a named entry. The other providers keep what is
     stored and only fill an empty field. */
  const applyAiProviderChoice = (choice) => {
    if (!choice) return;
    if (choice.provider === 'custom') {
      const current = trimSlashes(customBaseUrlInput?.value);
      if (choice.apiUrl) {
        if (current !== trimSlashes(choice.apiUrl) && customBaseUrlInput) {
          customBaseUrlInput.value = choice.apiUrl;
          setModelValue(customModelInput, choice.model);
        }
      } else if (aiChoiceFor('custom', current)?.apiUrl) {
        if (customBaseUrlInput) customBaseUrlInput.value = '';
        if (customModelInput) customModelInput.value = '';
      }
      if (customApiKeyInput && customApiKeyInput.placeholder !== 'Configured') {
        customApiKeyInput.placeholder =
          choice.tokenPlaceholder || 'Enter API key';
      }
    } else if (choice.provider === 'ollama') {
      if (ollamaUrlInput && !ollamaUrlInput.value.trim()) {
        ollamaUrlInput.value = choice.apiUrl;
      }
      if (ollamaModelInput && !ollamaModelInput.value.trim()) {
        setModelValue(ollamaModelInput, choice.model);
      }
    }
  };

  // A person's pick arrives as 'input' as well as 'change'; code that sets
  // the provider dispatches 'change' only, so it never fills fields. Apply in
  // Ask a server sends both, as a pick does, and writes the fields after it.
  aiProviderSelect?.addEventListener('input', () => {
    const option = aiProviderSelect.selectedOptions[0];
    applyAiProviderChoice(
      aiProviderPresets.find((entry) => entry.id === option?.dataset.choice)
    );
  });
  customBaseUrlInput?.addEventListener('change', refreshAiProviderChoice);

  const isTimeoutMessage = (message) => {
    const normalized = String(message || '').toLowerCase();
    return (
      normalized.includes('timeout') ||
      normalized.includes('timed out') ||
      normalized.includes('[timeout]')
    );
  };

  const buildTimeoutUiMessage = (scope, timeoutMs, originalMessage = '') => {
    const normalizedScope = String(scope || 'The request').trim();
    const timeoutPart =
      Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
        ? ` after ${Number(timeoutMs) / 1000} seconds`
        : '';
    const original = String(originalMessage || '').trim();
    return original
      ? `${normalizedScope} took too long${timeoutPart}. Check that the server is reachable, or raise the timeout. The error was: ${original}`
      : `${normalizedScope} took too long${timeoutPart}. Check that the server is reachable, or raise the timeout.`;
  };

  const getTimeoutAwareErrorDetails = (scope, error, timeoutMs) => {
    const rawMessage = String(error?.message || error || 'Request failed');
    if (!isTimeoutMessage(rawMessage)) {
      return {
        isTimeout: false,
        message: rawMessage,
      };
    }

    return {
      isTimeout: true,
      message: buildTimeoutUiMessage(scope, timeoutMs, rawMessage),
    };
  };

  if (fetchAiModelsBtn) {
    fetchAiModelsBtn.addEventListener('click', async () => {
      const provider = String(
        aiProviderSelect?.value || 'ollama'
      ).toLowerCase();
      const apiUrl = String(ollamaUrlInput?.value || '').trim();

      if (provider !== 'ollama') {
        await zrDialog({
          icon: 'info',
          title: 'Ollama is not selected',
          text: 'This button lists the models while Ollama is the AI provider.',
        });
        return;
      }

      if (!apiUrl) {
        await zrDialog({
          icon: 'warning',
          title: 'No server address',
          text: 'Enter the Ollama server address first.',
        });
        return;
      }

      setButtonLoading(fetchAiModelsBtn, true);
      try {
        const result = await fetchModels('/api/settings/ai/models', {
          aiProvider: provider,
          apiUrl,
          token: String(ollamaApiKeyInput?.value || '').trim(),
        });
        const models = result.models;

        if (result.resolvedApiUrl && ollamaUrlInput) {
          ollamaUrlInput.value = result.resolvedApiUrl;
        }

        populateModelSelect(ollamaModelInput, models, 'Choose a model');
        const resolvedInfo = result.resolvedApiUrl
          ? `\nAddress in use: ${result.resolvedApiUrl}`
          : '';
        await zrDialog({
          icon: 'success',
          title: 'Models loaded',
          text: `${models.length > 0 ? `Models found: ${models.length}.` : 'The server lists no models.'}${resolvedInfo}`,
        });
        refreshAiProviderChoice();
      } catch (error) {
        const errorDetails = getTimeoutAwareErrorDetails(
          'Loading the models',
          error,
          null
        );
        await zrDialog({
          icon: 'error',
          title: errorDetails.isTimeout
            ? 'The server took too long'
            : 'Models not loaded',
          text: errorDetails.message,
        });
      } finally {
        setButtonLoading(fetchAiModelsBtn, false);
      }
    });
  }

  if (fetchCustomAiModelsBtn) {
    fetchCustomAiModelsBtn.addEventListener('click', async () => {
      const provider = String(
        aiProviderSelect?.value || 'custom'
      ).toLowerCase();
      const apiUrl = String(customBaseUrlInput?.value || '').trim();
      const token = String(customApiKeyInput?.value || '').trim();

      if (provider !== 'custom') {
        await zrDialog({
          icon: 'info',
          title: 'OpenAI-compatible is not selected',
          text: 'This button lists the models while an OpenAI-compatible server is the AI provider.',
        });
        return;
      }

      if (!apiUrl) {
        await zrDialog({
          icon: 'warning',
          title: 'No server address',
          text: 'Enter the server address first.',
        });
        return;
      }

      setButtonLoading(fetchCustomAiModelsBtn, true);
      try {
        const result = await fetchModels('/api/settings/ai/models', {
          aiProvider: provider,
          apiUrl,
          token,
        });
        const models = result.models;

        if (result.resolvedApiUrl && customBaseUrlInput) {
          customBaseUrlInput.value = result.resolvedApiUrl;
        }

        populateModelSelect(customModelInput, models, 'Choose a model');
        const resolvedInfo = result.resolvedApiUrl
          ? `\nAddress in use: ${result.resolvedApiUrl}`
          : '';
        await zrDialog({
          icon: 'success',
          title: 'Models loaded',
          text: `${models.length > 0 ? `Models found: ${models.length}.` : 'The server lists no models.'}${resolvedInfo}`,
        });
        refreshAiProviderChoice();
      } catch (error) {
        const errorDetails = getTimeoutAwareErrorDetails(
          'Loading the models',
          error,
          null
        );
        await zrDialog({
          icon: 'error',
          title: errorDetails.isTimeout
            ? 'The server took too long'
            : 'Models not loaded',
          text: errorDetails.message,
        });
      } finally {
        setButtonLoading(fetchCustomAiModelsBtn, false);
      }
    });
  }

  /* The live list needs a key; without one (or when the call fails) the route
     answers with the suggested models and says so in its message. The list is
     laid out like the OCR model select, and the model chosen before stays
     selected and listed even when the answer does not name it. */
  const fillAnthropicModelSelect = (models) => {
    const current = String(anthropicModelInput?.value || '').trim();
    const preferred = current || String(anthropicOptions.defaultModel || '');
    populateModelSelect(
      anthropicModelInput,
      [...models, preferred],
      'Choose a model',
      { preferred }
    );
  };

  if (fetchAnthropicModelsBtn) {
    fetchAnthropicModelsBtn.addEventListener('click', async () => {
      setButtonLoading(fetchAnthropicModelsBtn, true);
      try {
        const response = await fetch('/api/settings/ai/models', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            aiProvider: 'anthropic',
            apiUrl: String(anthropicApiUrlInput?.value || '').trim(),
            // Empty means the stored key; the route resolves it.
            token: String(anthropicApiKeyInput?.value || '').trim(),
          }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.success) {
          throw new Error(
            result.error || result.message || 'Could not load the models.'
          );
        }

        const models = Array.isArray(result.models) ? result.models : [];
        fillAnthropicModelSelect(
          models.length > 0 ? models : anthropicSuggestedModelIds
        );
        await zrDialog({
          icon: result.live === false ? 'warning' : 'success',
          title:
            result.live === false ? 'Suggested models shown' : 'Models loaded',
          text: result.message || `Models found: ${models.length}.`,
        });
      } catch (error) {
        fillAnthropicModelSelect(anthropicSuggestedModelIds);
        await zrDialog({
          icon: 'error',
          title: 'Models not loaded',
          text: String(error?.message || error),
        });
      } finally {
        setButtonLoading(fetchAnthropicModelsBtn, false);
      }
    });
  }

  /* Model pickers: "Other…" reveals the text field and the typed id becomes
     the value of that option; Fetch models asks the provider selected above,
     with the URL and key typed in its block (empty key = the stored one). */
  document.querySelectorAll('select[data-model-picker]').forEach((select) => {
    const otherInput = document.querySelector(
      `[data-model-other-input="${select.id}"]`
    );
    const otherOption = () => select.querySelector('option[data-model-other]');
    select.addEventListener('change', () => {
      const other = otherOption();
      if (other && other.selected && otherInput) {
        other.value = otherInput.value.trim();
        syncModelPickerOther(select);
        otherInput.focus();
        return;
      }
      syncModelPickerOther(select);
    });
    otherInput?.addEventListener('input', () => {
      const other = otherOption();
      if (other) other.value = otherInput.value.trim();
    });

    const button = document.querySelector(`[data-model-fetch="${select.id}"]`);
    button?.addEventListener('click', async () => {
      const provider = String(aiProviderSelect?.value || '')
        .trim()
        .toLowerCase();
      const connection = getProviderConnection(provider);
      if (!connection.discovery) {
        await zrDialog({
          icon: 'info',
          title: 'No model list',
          text: 'This provider cannot list its models. Choose "Other…" and type the model name.',
        });
        return;
      }
      if (['custom', 'ollama'].includes(provider) && !connection.apiUrl) {
        await zrDialog({
          icon: 'warning',
          title: 'No server address',
          text: 'Enter the server address under AI provider first.',
        });
        return;
      }

      const current = String(select.value || '').trim();
      setButtonLoading(button, true);
      try {
        const result = await fetchModels('/api/settings/ai/models', {
          aiProvider: provider,
          apiUrl: connection.apiUrl,
          token: connection.token,
        });
        populateModelSelect(
          select,
          result.models,
          select.dataset.placeholder || 'Choose a model'
        );
        settleModelPicker(select, current);
        await zrDialog({
          icon: result.live === false ? 'warning' : 'success',
          title:
            result.live === false ? 'Suggested models shown' : 'Models loaded',
          text:
            result.message ||
            (result.models.length > 0
              ? `Models found: ${result.models.length}.`
              : 'The server lists no models.'),
        });
      } catch (error) {
        const errorDetails = getTimeoutAwareErrorDetails(
          'Loading the models',
          error,
          null
        );
        await zrDialog({
          icon: 'error',
          title: errorDetails.isTimeout
            ? 'The server took too long'
            : 'Models not loaded',
          text: errorDetails.message,
        });
      } finally {
        setButtonLoading(button, false);
      }
    });
  });

  /* What Claude OCR falls back to when its own fields are empty: the
     Anthropic AI provider's key, URL and model — but only while that provider
     is selected, because the save route stores them only then. */
  const getAnthropicFallbackForOcr = () => {
    if (
      String(aiProviderSelect?.value || '')
        .trim()
        .toLowerCase() !== 'anthropic'
    ) {
      return {};
    }
    return {
      anthropicApiKey: String(anthropicApiKeyInput?.value || '').trim(),
      anthropicApiUrl: String(anthropicApiUrlInput?.value || '').trim(),
      anthropicModel: String(anthropicModelInput?.value || '').trim(),
    };
  };

  const setOcrTestPill = (state, text) => {
    if (!ocrTestState) return;
    ocrTestState.textContent = text;
    ocrTestState.className = 'setup-pill';
    if (state === 'success') {
      ocrTestState.classList.add('setup-pill-success');
    } else if (state === 'error') {
      ocrTestState.classList.add('setup-pill-error');
    } else if (state === 'loading') {
      ocrTestState.classList.add('setup-pill-loading');
    }
  };

  const normalizeOcrProviderForApi = (provider) => {
    const normalized = String(provider || 'mistral').toLowerCase();
    return ['custom', 'anthropic'].includes(normalized)
      ? normalized
      : 'mistral';
  };

  // Mistral has no URL field. For Claude the field is an optional proxy URL,
  // so whatever is in it was typed for Claude (switching to Claude empties it).
  const normalizeOcrApiUrlForProvider = (provider, rawUrl) => {
    const normalizedProvider = normalizeOcrProviderForApi(provider);
    if (normalizedProvider === 'mistral') {
      return '';
    }

    return String(rawUrl || '').trim();
  };

  const isClaudeModelName = (model) => /^claude-/i.test(String(model || ''));

  /* The body of an OCR connection test, read from the OCR fallback fields.
     The quickstart writes its choice into these fields first and tests the
     same way, so a Mistral OCR model is tested against Mistral's OCR API and
     not as a chat model. */
  const ocrTestPayload = () => ({
    enabled: true,
    provider: normalizeOcrProviderForApi(ocrProviderSelect?.value || 'mistral'),
    apiUrl: normalizeOcrApiUrlForProvider(
      ocrProviderSelect?.value || 'mistral',
      ocrApiUrlInput?.value
    ),
    apiKey: String(ocrApiKeyInput?.value || '').trim(),
    // Claude OCR picks the AI model when this is empty; the Mistral default
    // would only be replaced again.
    model:
      String(ocrModelInput?.value || '').trim() ||
      (ocrProviderSelect?.value === 'anthropic' ? '' : 'mistral-ocr-latest'),
    setupOcrValidationTimeoutMs: getOcrValidationTimeoutMs(),
    ...getAnthropicFallbackForOcr(),
  });

  /* The OCR model select for Claude: the suggested models, with the current
     choice kept when it is a Claude model and the AI provider's model (or the
     default) preselected otherwise. */
  const offerAnthropicOcrModels = () => {
    if (!ocrModelInput) return;
    const current = String(ocrModelInput.value || '').trim();
    const aiModel = getAnthropicFallbackForOcr().anthropicModel || '';
    const preferred = isClaudeModelName(current)
      ? current
      : (isClaudeModelName(aiModel) && aiModel) ||
        String(anthropicOptions.defaultModel || '');
    populateModelSelect(
      ocrModelInput,
      [...anthropicSuggestedModelIds, preferred],
      'Choose a model',
      { preferred }
    );
  };

  /* The OCR timeout a test or a model list waits, in milliseconds. An empty
     field stands for the value the page rendered: the timeout in effect,
     which a save of the empty field keeps (the server's default while
     nothing is set). With neither, the request leaves it to the server. */
  const getOcrValidationTimeoutMs = () => {
    const seconds = (value) => Number.parseInt(String(value ?? '').trim(), 10);
    const typed = seconds(ocrValidationTimeoutInput?.value);
    const value = Number.isFinite(typed)
      ? typed
      : seconds(ocrValidationTimeoutInput?.defaultValue);
    return Number.isFinite(value)
      ? Math.min(Math.max(value, 1), 7200) * 1000
      : undefined;
  };

  // The provider the OCR fields were last laid out for, so a switch to
  // Claude can be told apart from a re-render (the quickstart sets the select
  // without a change event and then calls toggleOcrFields()).
  let previousOcrProvider = String(
    ocrProviderSelect?.value || 'mistral'
  ).toLowerCase();

  // The built-in OCR prompt of a provider, as the page renders it.
  const defaultOcrPrompt = (provider) =>
    (provider === 'anthropic'
      ? ocrPromptInput?.dataset.defaultAnthropic
      : ocrPromptInput?.dataset.defaultLocal) || '';

  const toggleOcrFields = () => {
    if (!ocrEnabledSelect || !ocrProviderSelect) return;

    const enabled = ocrEnabledSelect.value === 'yes';
    const provider = String(ocrProviderSelect.value || 'mistral').toLowerCase();

    if (ocrFieldsContainer) {
      ocrFieldsContainer.classList.toggle('hidden', !enabled);
    }
    showBlocksOf('mistralOcrEnabled', enabled);

    if (ocrApiKeyContainer) {
      ocrApiKeyContainer.classList.toggle('hidden', !enabled);
    }

    if (ocrApiUrlContainer) {
      ocrApiUrlContainer.classList.toggle(
        'hidden',
        !enabled || !['custom', 'anthropic'].includes(provider)
      );
    }

    // Claude OCR: the key is optional (the AI provider's key is the
    // fallback) and the URL is only for a proxy. Placeholders and hints for
    // both cases are rendered by the server, which knows what is stored.
    const isAnthropicOcr = provider === 'anthropic';
    [ocrApiKeyInput, ocrApiUrlInput].forEach((input) => {
      if (!input) return;
      const placeholder = isAnthropicOcr
        ? input.dataset.placeholderAnthropic
        : input.dataset.placeholderDefault;
      if (placeholder) input.placeholder = placeholder;
    });
    document
      .getElementById('ocrApiKeyHint')
      ?.classList.toggle('hidden', isAnthropicOcr);
    document
      .getElementById('ocrApiKeyAnthropicHint')
      ?.classList.toggle('hidden', !isAnthropicOcr);
    document
      .getElementById('ocrApiUrlAnthropicHint')
      ?.classList.toggle('hidden', !isAnthropicOcr);

    // The recommended/other grouping in the model dropdown only exists on the
    // classification path, which the Mistral provider does not take.
    const ocrModelVisionHint = document.getElementById('ocrModelVisionHint');
    if (ocrModelVisionHint) {
      ocrModelVisionHint.classList.toggle(
        'hidden',
        !enabled || provider !== 'custom'
      );
    }

    // Mistral's OCR API takes no prompt. A prompt still showing the previous
    // provider's built-in one follows the switch; an edited one stays.
    document
      .getElementById('ocrPromptContainer')
      ?.classList.toggle('hidden', !enabled || provider === 'mistral');
    if (
      ocrPromptInput &&
      ['', defaultOcrPrompt(previousOcrProvider)].includes(
        ocrPromptInput.value.replace(/\r\n?/g, '\n').trim()
      )
    ) {
      ocrPromptInput.value = defaultOcrPrompt(provider);
    }

    // PDF page rendering only applies to local vision models; Mistral and
    // Claude read PDFs natively.
    const ocrPdfRenderContainer = document.getElementById(
      'ocrPdfRenderContainer'
    );
    if (ocrPdfRenderContainer) {
      ocrPdfRenderContainer.classList.toggle(
        'hidden',
        !enabled || provider !== 'custom'
      );
    }

    if (testOcrBtn) {
      testOcrBtn.disabled = !enabled;
    }

    previousOcrProvider = provider;
  };

  document
    .getElementById('ocrPromptResetBtn')
    ?.addEventListener('click', () => {
      if (!ocrPromptInput) return;
      ocrPromptInput.value = defaultOcrPrompt(
        String(ocrProviderSelect?.value || 'mistral').toLowerCase()
      );
      // Tells the unsaved-changes bar, which listens for input.
      ocrPromptInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

  // Saving only adds PDF passwords; removing them is a request of its own.
  const pdfPasswordsDeleteBtn = document.getElementById(
    'pdfPasswordsDeleteBtn'
  );
  pdfPasswordsDeleteBtn?.addEventListener('click', async () => {
    const count = Number(pdfPasswordsDeleteBtn.dataset.count) || 0;
    const answer = await zrDialog({
      icon: 'warning',
      title: 'Delete all passwords?',
      text: `${count === 1 ? 'This deletes the stored PDF password.' : `This deletes all ${count} stored PDF passwords.`} Locked documents can then only be unlocked with a password typed in again.`,
      showCancelButton: true,
      confirmButtonText: 'Delete',
      cancelButtonText: 'Cancel',
    });
    if (!answer.isConfirmed) return;
    pdfPasswordsDeleteBtn.disabled = true;
    try {
      const response = await fetch('/api/settings/pdf-passwords', {
        method: 'DELETE',
      });
      const result = await response.json();
      if (!result.success) {
        throw new Error(result.error || 'The passwords were not deleted');
      }
      const field = document.getElementById('pdfPasswords');
      if (field) field.placeholder = 'One password per line';
      document.getElementById('pdfPasswordsAddHint')?.remove();
      pdfPasswordsDeleteBtn.remove();
      window.__zrToast?.(result.message, { tone: 'ok' });
    } catch (error) {
      pdfPasswordsDeleteBtn.disabled = false;
      await zrDialog({
        icon: 'error',
        title: 'The passwords were not deleted',
        text: error.message,
      });
    }
  });

  if (ocrProviderSelect) {
    const initialProvider = String(
      ocrProviderSelect.value || 'mistral'
    ).toLowerCase();
    if (initialProvider === 'ollama') {
      ocrProviderSelect.value = 'custom';
    }
    if (initialProvider === 'anthropic') {
      offerAnthropicOcrModels();
    }

    ocrProviderSelect.addEventListener('change', () => {
      const provider = String(
        ocrProviderSelect.value || 'mistral'
      ).toLowerCase();
      if (provider === 'anthropic' && previousOcrProvider !== 'anthropic') {
        // A URL left from another provider (an auto-detected Ollama URL,
        // say) would be used as a Claude proxy.
        if (ocrApiUrlInput) ocrApiUrlInput.value = '';
        offerAnthropicOcrModels();
      } else if (
        provider === 'mistral' &&
        isClaudeModelName(ocrModelInput?.value)
      ) {
        populateModelSelect(
          ocrModelInput,
          ['mistral-ocr-latest'],
          'Choose a model'
        );
      }
      toggleOcrFields();
      setOcrTestPill('default', 'Not tested');
    });
  }

  if (ocrEnabledSelect) {
    ocrEnabledSelect.addEventListener('change', () => {
      toggleOcrFields();
      setOcrTestPill('default', 'Not tested');
    });
  }

  // Generic toggle switches (partials/settings-switch.ejs): each visible
  // switch drives a hidden yes/no input by id (so save handlers keep their
  // string semantics) and re-emits 'change' on it so existing listeners that
  // were written for the former <select> elements keep working.
  document
    .querySelectorAll('input[data-switch-target]')
    .forEach((switchElement) => {
      const hiddenInput = document.getElementById(
        switchElement.dataset.switchTarget
      );
      if (!hiddenInput) return;
      switchElement.addEventListener('change', () => {
        hiddenInput.value = switchElement.checked ? 'yes' : 'no';
        hiddenInput.dispatchEvent(new Event('change'));
      });
    });

  // A field written by code, announced the way a person's edit is: the save
  // bar (modules/settings-form.js) and Quick start's summaries listen on the
  // form for a bubbling input and change.
  const announceEdit = (field) => {
    if (!field) return;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  };

  // Programmatic counterpart: sets the hidden yes/no input AND the visible
  // switch position, and announces both (used by the quickstart apply flow).
  // A switch the environment sets stays as it is.
  const setSwitchValue = (hiddenInput, value) => {
    if (!hiddenInput || hiddenInput.disabled) return;
    hiddenInput.value = value;
    const switchElement = document.querySelector(
      `input[data-switch-target="${hiddenInput.id}"]`
    );
    if (switchElement) switchElement.checked = value === 'yes';
    announceEdit(switchElement);
    announceEdit(hiddenInput);
  };

  // PDF render sub-options are only relevant while rendering is ON.
  const ocrPdfRenderValueInput = document.getElementById('ocrPdfRenderEnabled');
  const ocrPdfRenderOptionsContainer = document.getElementById(
    'ocrPdfRenderOptionsContainer'
  );
  if (ocrPdfRenderValueInput && ocrPdfRenderOptionsContainer) {
    ocrPdfRenderValueInput.addEventListener('change', () => {
      ocrPdfRenderOptionsContainer.classList.toggle(
        'hidden',
        ocrPdfRenderValueInput.value !== 'yes'
      );
    });
  }

  // Schedule and batch size only matter while automatic processing is ON.
  const ocrAutoProcessValueInput = document.getElementById(
    'ocrAutoProcessEnabled'
  );
  const ocrAutoProcessOptionsContainer = document.getElementById(
    'ocrAutoProcessOptionsContainer'
  );
  if (ocrAutoProcessValueInput && ocrAutoProcessOptionsContainer) {
    ocrAutoProcessValueInput.addEventListener('change', () => {
      ocrAutoProcessOptionsContainer.classList.toggle(
        'hidden',
        ocrAutoProcessValueInput.value !== 'yes'
      );
    });
  }

  // OCR before the first analysis: one hint per value, the tag field only
  // for "tagged", and the queue note says who works the queue, which follows
  // the two switches that read it: right after the run, or on a schedule.
  const ocrBeforeAiSelect = document.getElementById('ocrBeforeAi');
  const ocrRunRightAwayInput = document.getElementById('ocrRunRightAway');
  const toggleOcrBeforeAiFields = () => {
    if (!ocrBeforeAiSelect) return;
    const mode = ocrBeforeAiSelect.value;
    const queueRunsItself = ocrAutoProcessValueInput?.value === 'yes';
    const rightAway = ocrRunRightAwayInput?.value === 'yes';
    const queueIsRead = queueRunsItself || rightAway;
    [
      ['ocrBeforeAiHintOff', mode === 'off'],
      ['ocrBeforeAiHintTagged', mode === 'tagged'],
      ['ocrBeforeAiHintAll', mode === 'all'],
      ['ocrBeforeAiTagContainer', mode === 'tagged'],
      ['ocrBeforeAiQueueNote', mode !== 'off'],
      ['ocrBeforeAiQueueManual', !queueIsRead],
      ['ocrBeforeAiQueueAuto', queueRunsItself && !rightAway],
      ['ocrBeforeAiQueueRightAway', rightAway],
    ].forEach(([id, shown]) => {
      document.getElementById(id)?.classList.toggle('hidden', !shown);
    });
    const queueNote = document.getElementById('ocrBeforeAiQueueNote');
    queueNote?.classList.toggle('zr-alert--info', queueIsRead);
    queueNote?.classList.toggle('zr-alert--warn', !queueIsRead);
    document
      .getElementById('ocrBeforeAiQueueIcon')
      ?.setAttribute(
        'href',
        `/icons.svg#${queueIsRead ? 'i-info' : 'i-alert'}`
      );
  };
  ocrBeforeAiSelect?.addEventListener('change', toggleOcrBeforeAiFields);
  ocrAutoProcessValueInput?.addEventListener('change', toggleOcrBeforeAiFields);
  ocrRunRightAwayInput?.addEventListener('change', toggleOcrBeforeAiFields);
  toggleOcrBeforeAiFields();

  const quickstartUrlInput = document.getElementById('settingsQuickstartUrl');
  const quickstartApiKeyInput = document.getElementById(
    'settingsQuickstartApiKey'
  );
  const quickstartDetectBtn = document.getElementById(
    'settingsQuickstartDetectBtn'
  );
  const quickstartStateLabel = document.getElementById(
    'settingsQuickstartState'
  );
  const quickstartResults = document.getElementById(
    'settingsQuickstartResults'
  );
  const quickstartHint = document.getElementById('settingsQuickstartHint');
  const quickstartAiModelSelect = document.getElementById(
    'settingsQuickstartAiModel'
  );
  const quickstartOcrModelSelect = document.getElementById(
    'settingsQuickstartOcrModel'
  );
  const quickstartEnableOcrCheckbox = document.getElementById(
    'settingsQuickstartEnableOcr'
  );
  const quickstartApplyBtn = document.getElementById(
    'settingsQuickstartApplyBtn'
  );
  const quickstartApplyHint = document.getElementById(
    'settingsQuickstartApplyHint'
  );
  let quickstartDetection = null;

  if (quickstartDetectBtn) {
    quickstartDetectBtn.addEventListener('click', async () => {
      const baseUrl = String(quickstartUrlInput?.value || '').trim();
      if (!baseUrl) {
        await zrDialog({
          icon: 'warning',
          title: 'No server address',
          text: 'Enter the address of the server first.',
        });
        return;
      }

      setButtonLoading(quickstartDetectBtn, true, 'Detecting…');
      if (quickstartStateLabel) {
        quickstartStateLabel.textContent = 'Detecting…';
      }

      try {
        const response = await fetch('/api/settings/quickstart/detect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            baseUrl,
            apiKey: String(quickstartApiKeyInput?.value || '').trim(),
          }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.success) {
          throw new Error(
            result.error || result.message || 'Could not detect the server.'
          );
        }

        quickstartDetection = result.detection || null;
        const textModels = Array.isArray(quickstartDetection?.textModels)
          ? quickstartDetection.textModels
          : [];
        // Every detected model that isn't embedding-only is a valid OCR
        // candidate (textModels already excludes embedding-only models).
        // Gating on the vision name-heuristic instead misses real
        // OCR-capable models with unfamiliar names, e.g. Mistral's
        // dedicated mistral-ocr-* models. Mirrors the Quickstart fix in
        // public/js/setup.js.
        const ocrCandidateModels = textModels;

        populateModelSelect(
          quickstartAiModelSelect,
          textModels,
          textModels.length > 0
            ? 'Choose a model'
            : 'No model for the analysis found'
        );
        if (quickstartDetection?.suggestedAiModel && quickstartAiModelSelect) {
          quickstartAiModelSelect.value = quickstartDetection.suggestedAiModel;
        }

        populateModelSelect(
          quickstartOcrModelSelect,
          ocrCandidateModels,
          ocrCandidateModels.length > 0 ? 'Choose a model' : 'No models found'
        );
        if (
          quickstartDetection?.suggestedOcrModel &&
          quickstartOcrModelSelect
        ) {
          quickstartOcrModelSelect.value =
            quickstartDetection.suggestedOcrModel;
        }

        if (quickstartEnableOcrCheckbox) {
          quickstartEnableOcrCheckbox.disabled =
            ocrCandidateModels.length === 0;
          quickstartEnableOcrCheckbox.checked = ocrCandidateModels.length > 0;
        }

        if (quickstartHint) {
          quickstartHint.textContent = result.message || 'Detection done.';
        }
        if (quickstartResults) {
          quickstartResults.classList.remove('hidden');
        }
        if (quickstartStateLabel) {
          quickstartStateLabel.textContent = 'Detected';
        }
        if (quickstartApplyHint) {
          quickstartApplyHint.textContent = '';
        }
      } catch (error) {
        quickstartDetection = null;
        if (quickstartResults) {
          quickstartResults.classList.add('hidden');
        }
        if (quickstartStateLabel) {
          quickstartStateLabel.textContent = 'Detection failed';
        }
        const errorDetails = getTimeoutAwareErrorDetails(
          'Detecting the server',
          error,
          null
        );
        await zrDialog({
          icon: 'error',
          title: errorDetails.isTimeout
            ? 'The server took too long'
            : 'Detection failed',
          text: errorDetails.message,
        });
      } finally {
        setButtonLoading(quickstartDetectBtn, false);
      }
    });
  }

  const applyQuickstartDetectionToForm = async () => {
    if (!quickstartDetection) {
      await zrDialog({
        icon: 'warning',
        title: 'Nothing detected yet',
        text: 'Press Detect models first.',
      });
      return null;
    }

    const selectedAiModel = String(quickstartAiModelSelect?.value || '').trim();
    if (!selectedAiModel) {
      await zrDialog({
        icon: 'warning',
        title: 'No model chosen',
        text: 'Choose a model for the analysis first.',
      });
      return null;
    }

    const detectedProvider =
      quickstartDetection.aiProvider === 'ollama' ? 'ollama' : 'custom';
    const quickstartKey = String(quickstartApiKeyInput?.value || '').trim();

    // Apply edits the real fields as a person would: one at a time, each
    // announced (announceEdit), so the save bar lists what the save will
    // send. A field the environment sets stays as it is.
    const writeField = (field, write) => {
      if (!field || field.disabled) return;
      write(field);
      announceEdit(field);
    };

    // The provider first: picking it may fill in the address and model of
    // its entry, which the lines below then replace.
    writeField(aiProviderSelect, () =>
      showAiProviderChoice(
        detectedProvider,
        quickstartDetection.resolvedAiApiUrl
      )
    );

    const [aiUrlInput, aiKeyInput, aiModelInput] =
      detectedProvider === 'ollama'
        ? [ollamaUrlInput, ollamaApiKeyInput, ollamaModelInput]
        : [customBaseUrlInput, customApiKeyInput, customModelInput];
    writeField(aiUrlInput, (field) => {
      field.value = String(quickstartDetection.resolvedAiApiUrl || '').trim();
    });
    writeField(aiKeyInput, (field) => {
      field.value = quickstartKey;
    });
    writeField(aiModelInput, (field) => {
      populateModelSelect(field, [selectedAiModel], 'Choose a model');
      field.value = selectedAiModel;
    });

    const applyOcr = Boolean(quickstartEnableOcrCheckbox?.checked);
    const selectedOcrModel = String(
      quickstartOcrModelSelect?.value || ''
    ).trim();
    let appliedOcr = false;

    if (applyOcr && selectedOcrModel) {
      setSwitchValue(ocrEnabledSelect, 'yes');
      writeField(ocrProviderSelect, (field) => {
        field.value = quickstartDetection.ocrProvider || 'custom';
      });
      writeField(ocrApiUrlInput, (field) => {
        field.value = String(
          quickstartDetection.resolvedOcrApiUrl || ''
        ).trim();
      });
      writeField(ocrApiKeyInput, (field) => {
        field.value = quickstartKey;
      });
      writeField(ocrModelInput, (field) => {
        populateModelSelect(field, [selectedOcrModel], 'Choose a model');
        field.value = selectedOcrModel;
      });
      toggleOcrFields();
      setOcrTestPill('default', 'Not tested');
      appliedOcr = true;
    }

    refreshAiProviderChoice();

    return {
      provider: detectedProvider,
      aiApiUrl: String(quickstartDetection.resolvedAiApiUrl || '').trim(),
      aiModel: selectedAiModel,
      apiKey: quickstartKey,
      appliedOcr,
      ocrApiUrl: String(quickstartDetection.resolvedOcrApiUrl || '').trim(),
      ocrModel: selectedOcrModel,
    };
  };

  if (quickstartApplyBtn) {
    quickstartApplyBtn.addEventListener('click', async () => {
      const applied = await applyQuickstartDetectionToForm();
      if (!applied) {
        return;
      }

      if (quickstartApplyHint) {
        quickstartApplyHint.textContent = applied.appliedOcr
          ? 'AI provider and OCR are filled in. Check them, then save.'
          : 'AI provider is filled in. Check it, then save.';
      }
    });
  }

  const setQuickstartTestRowState = (rowId, state, text) => {
    const row = document.getElementById(rowId);
    if (!row) {
      return;
    }

    const iconPresets = {
      pending: { symbol: 'i-refresh', spin: true, color: '' },
      success: { symbol: 'i-check-circle', spin: false, color: 'var(--zr-ok)' },
      error: {
        symbol: 'i-alert-circle',
        spin: false,
        color: 'var(--zr-danger)',
      },
      skipped: {
        symbol: 'i-minus',
        spin: false,
        color: 'var(--zr-text-faint)',
      },
    };
    const preset = iconPresets[state] || iconPresets.pending;

    row.innerHTML = '';
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute(
      'class',
      `zr-icon zr-icon--sm${preset.spin ? ' zr-icon--spin' : ''}`
    );
    icon.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `/icons.svg#${preset.symbol}`);
    icon.appendChild(use);
    if (preset.color) {
      icon.style.color = preset.color;
    }
    row.appendChild(icon);
    row.appendChild(document.createTextNode(` ${text}`));
  };

  const toggleModelTestOverlay = (visible, statusText = '') => {
    const overlay = document.getElementById('modelTestOverlay');
    if (overlay) {
      overlay.classList.toggle('hidden', !visible);
    }

    const status = document.getElementById('modelTestOverlayStatus');
    if (status && statusText) {
      status.textContent = statusText;
    }
  };

  const runQuickstartModelTest = async (url, payload, scope) => {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error || result.message || `${scope} failed.`);
      }
      return {
        success: Boolean(result.success),
        message: result.message || '',
      };
    } catch (error) {
      const errorDetails = getTimeoutAwareErrorDetails(scope, error, null);
      return { success: false, message: errorDetails.message };
    }
  };

  const quickstartSaveBtn = document.getElementById(
    'settingsQuickstartSaveBtn'
  );
  if (quickstartSaveBtn) {
    quickstartSaveBtn.addEventListener('click', async () => {
      const applied = await applyQuickstartDetectionToForm();
      if (!applied) {
        return;
      }

      setQuickstartTestRowState(
        'modelTestAiRow',
        'pending',
        `Analysis model "${applied.aiModel}": testing…`
      );
      setQuickstartTestRowState(
        'modelTestOcrRow',
        applied.appliedOcr ? 'pending' : 'skipped',
        applied.appliedOcr
          ? `OCR model "${applied.ocrModel}": waiting…`
          : 'OCR is off, so there is nothing to test.'
      );
      toggleModelTestOverlay(true, 'Testing the chosen models on the server…');

      const aiResult = await runQuickstartModelTest(
        '/api/settings/ai/test',
        {
          aiProvider: applied.provider,
          apiUrl: applied.aiApiUrl,
          token: applied.apiKey,
          model: applied.aiModel,
        },
        'The test of the analysis model'
      );
      setQuickstartTestRowState(
        'modelTestAiRow',
        aiResult.success ? 'success' : 'error',
        aiResult.success
          ? `Analysis model "${applied.aiModel}": works`
          : `Analysis model "${applied.aiModel}": test failed`
      );

      let ocrResult = { success: true, message: '' };
      if (applied.appliedOcr) {
        setQuickstartTestRowState(
          'modelTestOcrRow',
          'pending',
          `OCR model "${applied.ocrModel}": testing…`
        );
        ocrResult = await runQuickstartModelTest(
          '/api/settings/ocr/test',
          ocrTestPayload(),
          'The OCR test'
        );
        setQuickstartTestRowState(
          'modelTestOcrRow',
          ocrResult.success ? 'success' : 'error',
          ocrResult.success
            ? `OCR model "${applied.ocrModel}": works`
            : `OCR model "${applied.ocrModel}": test failed`
        );
        if (ocrResult.success) {
          setOcrTestPill('success', 'Works');
        } else {
          setOcrTestPill('error', 'Test failed');
        }
      }

      // Keep the final row states visible for a moment before moving on.
      await new Promise((resolve) => setTimeout(resolve, 900));
      toggleModelTestOverlay(false);

      if (!aiResult.success || !ocrResult.success) {
        const failures = [];
        if (!aiResult.success) {
          failures.push(
            `Analysis model "${applied.aiModel}": ${aiResult.message || 'test failed'}`
          );
        }
        if (!ocrResult.success) {
          failures.push(
            `OCR model "${applied.ocrModel}": ${ocrResult.message || 'test failed'}`
          );
        }

        await zrDialog({
          icon: 'error',
          title: 'Model test failed',
          text: `${failures.join('\n')}\n\nChoose another model and try again.`,
        });
        return;
      }

      const settingsForm = document.getElementById('setupForm');
      if (settingsForm) {
        settingsForm.requestSubmit();
      }
    });
  }

  if (testOcrBtn) {
    testOcrBtn.addEventListener('click', async () => {
      const enabled = ocrEnabledSelect?.value === 'yes';
      if (!enabled) {
        setOcrTestPill('success', 'OCR is off');
        return;
      }

      const payload = ocrTestPayload();

      const originalHtml = testOcrBtn.innerHTML;
      testOcrBtn.disabled = true;
      testOcrBtn.innerHTML =
        '<svg class="zr-icon zr-icon--sm zr-icon--spin" aria-hidden="true"><use href="/icons.svg#i-refresh"/></svg><span>Testing...</span>';
      setOcrTestPill('loading', 'Testing…');

      try {
        const response = await fetch('/api/settings/ocr/test', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });

        const result = await response.json();
        if (!response.ok || !result.success) {
          throw new Error(
            result.error || result.message || 'The OCR test failed.'
          );
        }

        if (result.resolvedApiUrl && ocrApiUrlInput) {
          ocrApiUrlInput.value = String(result.resolvedApiUrl).trim();
        }

        setOcrTestPill('success', 'Works');
        await zrDialog({
          icon: 'success',
          title: 'OCR works',
          text: result.message || 'The OCR provider answered.',
        });
      } catch (error) {
        const errorDetails = getTimeoutAwareErrorDetails(
          'The OCR test',
          error,
          payload.setupOcrValidationTimeoutMs
        );
        setOcrTestPill(
          'error',
          errorDetails.isTimeout ? 'Too slow' : 'Test failed'
        );
        await zrDialog({
          icon: 'error',
          title: errorDetails.isTimeout
            ? 'The OCR server took too long'
            : 'OCR test failed',
          text: errorDetails.message,
        });
      } finally {
        testOcrBtn.disabled = ocrEnabledSelect?.value !== 'yes';
        testOcrBtn.innerHTML = originalHtml;
      }
    });
  }

  if (fetchOcrModelsBtn) {
    fetchOcrModelsBtn.addEventListener('click', async () => {
      const provider = normalizeOcrProviderForApi(
        ocrProviderSelect?.value || 'mistral'
      );
      const apiUrl = normalizeOcrApiUrlForProvider(
        provider,
        ocrApiUrlInput?.value
      );
      // Sent empty when the field is empty, which is the normal case: a saved
      // key is never echoed back into a password field and one injected through
      // the environment was never in the form to begin with. The route resolves
      // it from OCR_API_KEY / MISTRAL_API_KEY, so only the server can tell
      // whether a key exists — refusing here asked "did you just type one?"
      // and reported the answer as "there is none".
      const apiKey = String(ocrApiKeyInput?.value || '').trim();

      setButtonLoading(fetchOcrModelsBtn, true);
      try {
        const response = await fetch('/api/settings/ocr/models', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            provider,
            apiUrl,
            apiKey,
            setupOcrValidationTimeoutMs: getOcrValidationTimeoutMs(),
            ...getAnthropicFallbackForOcr(),
          }),
        });

        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.success) {
          throw new Error(
            result.error || result.message || 'Could not load the models.'
          );
        }

        if (result.resolvedApiUrl && ocrApiUrlInput) {
          ocrApiUrlInput.value = String(result.resolvedApiUrl).trim();
        }

        // A Claude model already chosen stays chosen; the route suggests the
        // AI provider's model otherwise.
        const currentOcrModel = String(ocrModelInput?.value || '').trim();
        const preferredOcrModel =
          provider === 'anthropic' && isClaudeModelName(currentOcrModel)
            ? currentOcrModel
            : result.suggestedModel;

        const models = Array.isArray(result.models) ? result.models : [];
        const visionModels = Array.isArray(result.visionModels)
          ? result.visionModels
          : [];
        // The list is offered whole; vision hits are grouped on top as a
        // recommendation. Filtering on them hid models that read documents
        // perfectly well but do not say "vision" in their name.
        populateModelSelect(ocrModelInput, models, 'Choose a model', {
          recommended: visionModels,
          recommendedLabel: 'Models that read images',
          otherLabel: 'Other models',
          preferred: preferredOcrModel,
        });
        await zrDialog({
          icon: result.live === false ? 'warning' : 'success',
          title:
            result.live === false
              ? 'Suggested models shown'
              : 'OCR models loaded',
          text:
            models.length > 0 ? result.message : 'The server lists no models.',
        });
      } catch (error) {
        const errorDetails = getTimeoutAwareErrorDetails(
          'Loading the OCR models',
          error,
          getOcrValidationTimeoutMs()
        );
        await zrDialog({
          icon: 'error',
          title: errorDetails.isTimeout
            ? 'The OCR server took too long'
            : 'Models not loaded',
          text: errorDetails.message,
        });
      } finally {
        setButtonLoading(fetchOcrModelsBtn, false);
      }
    });
  }

  toggleOcrFields();

  const restartOverlay = document.getElementById('restartOverlay');
  const restartOverlayStatus = document.getElementById('restartOverlayStatus');
  const restartOverlayBar = document.getElementById('restartOverlayBar');
  const restartOverlayPercent = document.getElementById(
    'restartOverlayPercent'
  );
  const restartOverlayActions = document.getElementById(
    'restartOverlayActions'
  );
  const restartOverlayReloadBtn = document.getElementById(
    'restartOverlayReloadBtn'
  );
  const restartOverlayRetryBtn = document.getElementById(
    'restartOverlayRetryBtn'
  );

  let restartProgressInterval = null;

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function formatBytes(bytes) {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const safeBytes = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
    if (safeBytes === 0) {
      return '0 B';
    }

    const unitIndex = Math.min(
      Math.floor(Math.log(safeBytes) / Math.log(1024)),
      units.length - 1
    );
    const value = safeBytes / 1024 ** unitIndex;
    return `${value.toFixed(unitIndex === 0 ? 0 : 2)} ${units[unitIndex]}`;
  }

  function renderThumbnailCacheStats(stats) {
    const fileCountEl = document.getElementById('thumbnailCacheFileCount');
    const totalSizeEl = document.getElementById('thumbnailCacheTotalSize');

    if (!fileCountEl || !totalSizeEl) {
      return;
    }

    const count = Number(stats?.fileCount || 0);
    const bytes = Number(stats?.totalBytes || 0);
    fileCountEl.textContent = String(count);
    totalSizeEl.textContent = stats?.totalSizeHuman || formatBytes(bytes);
  }

  async function refreshThumbnailCacheStats() {
    const refreshBtn = document.getElementById('refreshThumbnailCacheStatsBtn');

    try {
      if (refreshBtn) {
        refreshBtn.disabled = true;
      }

      const response = await fetch('/api/settings/thumbnail-cache', {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });

      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || 'Could not read the thumbnail cache.');
      }

      renderThumbnailCacheStats(result.data || {});
    } catch (error) {
      console.error('Error loading thumbnail cache stats:', error);
      renderThumbnailCacheStats({
        fileCount: 0,
        totalBytes: 0,
        totalSizeHuman: 'n/a',
      });
    } finally {
      if (refreshBtn) {
        refreshBtn.disabled = false;
      }
    }
  }

  function setRestartProgress(percent, message) {
    const clamped = Math.max(0, Math.min(100, Math.floor(percent)));
    if (restartOverlayBar) {
      restartOverlayBar.style.width = `${clamped}%`;
    }
    if (restartOverlayPercent) {
      restartOverlayPercent.textContent = `${clamped}%`;
    }
    if (restartOverlayStatus && message) {
      restartOverlayStatus.textContent = message;
    }
  }

  function showRestartOverlay(initialMessage) {
    if (!restartOverlay) return;
    restartOverlay.classList.remove('hidden');
    if (restartOverlayActions) {
      restartOverlayActions.classList.add('hidden');
    }
    setRestartProgress(
      6,
      initialMessage || 'Saving and waiting for Zettelrobbe to start again…'
    );
  }

  function stopRestartProgressInterval() {
    if (restartProgressInterval) {
      clearInterval(restartProgressInterval);
      restartProgressInterval = null;
    }
  }

  function startRestartProgressInterval() {
    stopRestartProgressInterval();
    restartProgressInterval = setInterval(() => {
      const currentPercent =
        Number((restartOverlayBar?.style.width || '6').replace('%', '')) || 6;
      if (currentPercent >= 92) {
        return;
      }
      const nextStep =
        currentPercent + Math.max(1, Math.floor(Math.random() * 6));
      setRestartProgress(Math.min(92, nextStep));
    }, 1200);
  }

  // The id of the process that rendered this page. After a save the old
  // process keeps answering /health for the seconds before it exits, so only
  // a healthy answer with another id means the restarted server is up.
  const renderedBootId = String(
    document.getElementById('setupForm')?.dataset.bootId || ''
  );

  async function isRestartedServerHealthy() {
    const response = await fetch('/health', {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      return false;
    }

    const payload = await response.json().catch(() => null);
    if (!payload || payload.status !== 'healthy') {
      return false;
    }
    const bootId = String(payload.bootId || '');
    return Boolean(bootId) && bootId !== renderedBootId;
  }

  async function waitForServerRecovery() {
    const timeoutMs = 180000;
    const startedAt = Date.now();
    setRestartProgress(12, 'Restarting. Waiting for Zettelrobbe to answer…');
    startRestartProgressInterval();

    while (Date.now() - startedAt < timeoutMs) {
      await delay(1800);
      try {
        const healthy = await isRestartedServerHealthy();
        if (healthy) {
          stopRestartProgressInterval();
          setRestartProgress(100, 'Zettelrobbe is back. Reloading the page…');
          await delay(500);
          window.location.reload();
          return;
        }
      } catch {
        // A network error means the server is still restarting.
      }
    }

    stopRestartProgressInterval();
    setRestartProgress(
      95,
      'Zettelrobbe has not answered yet. Check again or reload the page.'
    );
    if (restartOverlayActions) {
      restartOverlayActions.classList.remove('hidden');
    }
  }

  if (restartOverlayReloadBtn) {
    restartOverlayReloadBtn.addEventListener('click', () => {
      window.location.reload();
    });
  }

  if (restartOverlayRetryBtn) {
    restartOverlayRetryBtn.addEventListener('click', async () => {
      if (restartOverlayActions) {
        restartOverlayActions.classList.add('hidden');
      }
      await waitForServerRecovery();
    });
  }

  // Clear Tag Cache Button Handler
  const clearTagCacheBtn = document.getElementById('clearTagCacheBtn');
  if (clearTagCacheBtn) {
    clearTagCacheBtn.addEventListener('click', async () => {
      const btn = clearTagCacheBtn;
      const originalHTML = btn.innerHTML;

      try {
        // Disable button and show loading state
        btn.disabled = true;
        btn.innerHTML =
          '<svg class="zr-icon zr-icon--sm zr-icon--spin" aria-hidden="true"><use href="/icons.svg#i-refresh"/></svg> Clearing…';

        const response = await fetch('/api/settings/clear-tag-cache', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
        });

        const result = await response.json();

        if (result.success) {
          await zrDialog({
            icon: 'success',
            title: 'Tag cache cleared',
            text:
              result.message ||
              'Zettelrobbe reads the tags from Paperless-ngx again.',
            timer: 2000,
            showConfirmButton: false,
          });
        } else {
          throw new Error(result.error || 'Could not clear the tag cache.');
        }
      } catch (error) {
        console.error('Error clearing tag cache:', error);
        await zrDialog({
          icon: 'error',
          title: 'Tag cache not cleared',
          text: error.message || 'Could not clear the tag cache.',
        });
      } finally {
        // Restore button state
        btn.disabled = false;
        btn.innerHTML = originalHTML;
      }
    });
  }

  const refreshThumbnailCacheStatsBtn = document.getElementById(
    'refreshThumbnailCacheStatsBtn'
  );
  if (refreshThumbnailCacheStatsBtn) {
    refreshThumbnailCacheStatsBtn.addEventListener('click', async () => {
      await refreshThumbnailCacheStats();
    });
  }

  const clearThumbnailCacheBtn = document.getElementById(
    'clearThumbnailCacheBtn'
  );
  if (clearThumbnailCacheBtn) {
    clearThumbnailCacheBtn.addEventListener('click', async () => {
      const confirmResult = await zrDialog({
        icon: 'warning',
        title: 'Clear thumbnail cache?',
        text: 'Zettelrobbe deletes the stored previews and fetches each one from Paperless-ngx again when it is needed.',
        showCancelButton: true,
        confirmButtonColor: '#d33',
        cancelButtonColor: '#3085d6',
        confirmButtonText: 'Clear',
      });

      if (!confirmResult.isConfirmed) {
        return;
      }

      const originalHtml = clearThumbnailCacheBtn.innerHTML;

      try {
        clearThumbnailCacheBtn.disabled = true;
        clearThumbnailCacheBtn.innerHTML =
          '<svg class="zr-icon zr-icon--sm zr-icon--spin" aria-hidden="true"><use href="/icons.svg#i-refresh"/></svg> Clearing…';

        const response = await fetch('/api/settings/thumbnail-cache/clear', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
        });

        const result = await response.json();
        if (!response.ok || !result.success) {
          throw new Error(
            result.error || 'Could not clear the thumbnail cache.'
          );
        }

        renderThumbnailCacheStats(result.remaining || {});

        await zrDialog({
          icon: 'success',
          title: 'Thumbnail cache cleared',
          text: result.message || `Removed ${result.removedFiles || 0} files.`,
        });
      } catch (error) {
        console.error('Error clearing thumbnail cache:', error);
        await zrDialog({
          icon: 'error',
          title: 'Not cleared',
          text: error.message || 'Could not clear the thumbnail cache.',
        });
      } finally {
        clearThumbnailCacheBtn.disabled = false;
        clearThumbnailCacheBtn.innerHTML = originalHtml;
        await refreshThumbnailCacheStats();
      }
    });
  }

  refreshThumbnailCacheStats();

  // Force Reconcile Button Handler
  const forceReconcileBtn = document.getElementById('forceReconcileBtn');
  if (forceReconcileBtn) {
    forceReconcileBtn.addEventListener('click', async () => {
      const btn = forceReconcileBtn;
      const resultDiv = document.getElementById('reconcileResult');
      const originalHtml = btn.innerHTML;

      btn.disabled = true;
      btn.innerHTML =
        '<svg class="zr-icon zr-icon--sm zr-icon--spin" aria-hidden="true"><use href="/icons.svg#i-refresh"/></svg> Cleaning up…';
      if (resultDiv) {
        resultDiv.className = 'mt-3';
        resultDiv.innerHTML =
          '<span class="zr-sm zr-faint"><svg class="zr-icon zr-icon--sm zr-icon--spin" aria-hidden="true"><use href="/icons.svg#i-refresh"/></svg> Clean-up running…</span>';
      }

      try {
        await new Promise((resolve) => {
          const eventSource = new EventSource(
            '/api/settings/reconcile-history'
          );
          // Workaround: EventSource only supports GET. Use fetch for POST SSE.
          // Actually the endpoint is POST - close EventSource and use fetch instead.
          eventSource.close();
          resolve();
        });

        // Use fetch with streaming for the POST SSE endpoint
        const response = await fetch('/api/settings/reconcile-history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });

        if (!response.ok) {
          throw new Error(`Server error: ${response.status}`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let lastEvent = null;
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n\n');
          buffer = lines.pop();
          for (const chunk of lines) {
            const match = chunk.match(/^data:\s*(.+)$/m);
            if (match) {
              try {
                lastEvent = JSON.parse(match[1]);
              } catch {
                /* ignore malformed chunk */
              }
            }
          }
        }

        if (lastEvent && lastEvent.type === 'complete') {
          if (resultDiv) {
            if (lastEvent.skipped) {
              resultDiv.innerHTML =
                '<span class="zr-sm zr-warn-text"><svg class="zr-icon zr-icon--sm" aria-hidden="true"><use href="/icons.svg#i-alert"/></svg> Not run: a scan or another clean-up is going on.</span>';
            } else if (lastEvent.removed > 0) {
              resultDiv.innerHTML = `<span class="zr-sm zr-ok-text"><svg class="zr-icon zr-icon--sm" aria-hidden="true"><use href="/icons.svg#i-check-circle"/></svg> Removed ${lastEvent.removed} record${lastEvent.removed === 1 ? '' : 's'} of deleted documents in ${lastEvent.durationMs} ms.</span>`;
            } else {
              resultDiv.innerHTML =
                '<span class="zr-sm zr-ok-text"><svg class="zr-icon zr-icon--sm" aria-hidden="true"><use href="/icons.svg#i-check-circle"/></svg> No record of a deleted document found.</span>';
            }
          }
        } else if (lastEvent && lastEvent.type === 'error') {
          throw new Error(lastEvent.error || 'The clean-up failed.');
        }
      } catch (error) {
        console.error('Error during reconciliation:', error);
        if (resultDiv) {
          resultDiv.innerHTML = `<span class="zr-sm zr-danger-text"><svg class="zr-icon zr-icon--sm" aria-hidden="true"><use href="/icons.svg#i-x"/></svg> ${error.message || 'The clean-up failed.'}</span>`;
        }
      } finally {
        btn.disabled = false;
        btn.innerHTML = originalHtml;
      }
    });
  }

  // Form submission handler
  const setupForm = document.getElementById('setupForm');
  if (!setupForm) {
    return;
  }
  setupForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    // The save button sits in the save bar outside the form (form="setupForm").
    const submitBtn =
      e.submitter ||
      document.querySelector('button[type="submit"][form="setupForm"]') ||
      setupForm.querySelector('button[type="submit"]');
    const originalBtnText = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML =
      '<svg class="zr-icon zr-icon--sm zr-icon--spin" aria-hidden="true"><use href="/icons.svg#i-refresh"/></svg> Saving…';

    try {
      // Text typed into a list but not added yet is saved, not dropped.
      window.zrChipList?.commitAll(setupForm);
      const formData = new FormData(setupForm);
      // "Process only specific pre-tagged documents" switched off saves an
      // empty tag list; the pills stay on the page for switching back on.
      if (document.getElementById('showTags')?.value === 'no') {
        formData.set('tags', '');
      }
      //remove from formData.systemPrompt all ` chars
      if (formData.get('systemPrompt')) {
        formData.set(
          'systemPrompt',
          formData.get('systemPrompt').replace(/`/g, '')
        );
      }

      const validateTemperature = (fieldName, envKey) => {
        const rawValue = String(formData.get(fieldName) || '').trim();
        if (!rawValue) {
          return;
        }

        const parsed = Number.parseFloat(rawValue);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 2) {
          throw new Error(`${envKey} must be a number between 0.0 and 2.0.`);
        }
      };

      validateTemperature('aiTemperatureAnalysis', 'AI_TEMPERATURE_ANALYSIS');

      const resolveModels = async (url, payload) => {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });

        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.success) {
          return { models: [], resolvedApiUrl: '' };
        }

        return {
          models: Array.isArray(result.models) ? result.models : [],
          resolvedApiUrl: String(result.resolvedApiUrl || '').trim(),
        };
      };

      const aiProvider = String(formData.get('aiProvider') || '')
        .trim()
        .toLowerCase();
      if (
        aiProvider === 'ollama' &&
        !String(formData.get('ollamaModel') || '').trim()
      ) {
        const discovery = await resolveModels('/api/settings/ai/models', {
          aiProvider: 'ollama',
          apiUrl: String(formData.get('ollamaUrl') || '').trim(),
          token: String(formData.get('ollamaApiKey') || '').trim(),
        });
        const models = discovery.models;
        if (discovery.resolvedApiUrl) {
          formData.set('ollamaUrl', discovery.resolvedApiUrl);
          const urlInput = document.getElementById('ollamaUrl');
          if (urlInput) urlInput.value = discovery.resolvedApiUrl;
        }
        if (models.length > 0) {
          formData.set('ollamaModel', models[0]);
          const input = document.getElementById('ollamaModel');
          if (input) input.value = models[0];
        }
      }

      if (
        aiProvider === 'custom' &&
        !String(formData.get('customModel') || '').trim()
      ) {
        const discovery = await resolveModels('/api/settings/ai/models', {
          aiProvider: 'custom',
          apiUrl: String(formData.get('customBaseUrl') || '').trim(),
          token: String(formData.get('customApiKey') || '').trim(),
        });
        const models = discovery.models;
        if (discovery.resolvedApiUrl) {
          formData.set('customBaseUrl', discovery.resolvedApiUrl);
          const urlInput = document.getElementById('customBaseUrl');
          if (urlInput) urlInput.value = discovery.resolvedApiUrl;
        }
        if (models.length > 0) {
          formData.set('customModel', models[0]);
          const input = document.getElementById('customModel');
          if (input) input.value = models[0];
        }
      }

      const ocrEnabled =
        String(formData.get('mistralOcrEnabled') || 'no')
          .trim()
          .toLowerCase() === 'yes';
      const ocrProvider = String(formData.get('ocrProvider') || 'mistral')
        .trim()
        .toLowerCase();
      // An empty field is fine: the save keeps the timeout in effect.
      const ocrTimeoutField = String(
        formData.get('ocrValidationTimeout') ?? ''
      ).trim();
      const ocrTimeoutSeconds = Number.parseInt(ocrTimeoutField, 10);
      if (
        ocrTimeoutField !== '' &&
        (!Number.isFinite(ocrTimeoutSeconds) ||
          ocrTimeoutSeconds < 1 ||
          ocrTimeoutSeconds > 7200)
      ) {
        throw new Error('OCR timeout must be between 1 and 7200 seconds.');
      }
      if (ocrEnabled && !String(formData.get('mistralOcrModel') || '').trim()) {
        const payload = {
          provider: ocrProvider,
          apiUrl: normalizeOcrApiUrlForProvider(
            ocrProvider,
            formData.get('ocrApiUrl')
          ),
          apiKey: String(formData.get('ocrApiKey') || '').trim(),
          setupOcrValidationTimeoutMs: getOcrValidationTimeoutMs(),
          ...getAnthropicFallbackForOcr(),
        };

        const response = await fetch('/api/settings/ocr/models', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });

        const result = await response.json().catch(() => ({}));
        const models =
          !response.ok || !result.success
            ? []
            : Array.isArray(result.models)
              ? result.models
              : [];

        if (result.resolvedApiUrl) {
          const resolvedApiUrl = String(result.resolvedApiUrl).trim();
          formData.set('ocrApiUrl', resolvedApiUrl);
          const input = document.getElementById('ocrApiUrl');
          if (input) input.value = resolvedApiUrl;
        }

        if (models.length > 0) {
          // The discovery list is no longer vision-filtered, so pick the
          // suggested model (or the first vision hit) rather than whatever
          // happens to sort first.
          const visionModels = Array.isArray(result.visionModels)
            ? result.visionModels
            : [];
          const suggested = String(result.suggestedModel || '').trim();
          const autoModel =
            (suggested && models.includes(suggested) && suggested) ||
            visionModels.find((model) => models.includes(model)) ||
            models[0];
          formData.set('mistralOcrModel', autoModel);
          const input = document.getElementById('mistralOcrModel');
          if (input) input.value = autoModel;
        }
      }

      // Keep behavior consistent with setup: mistral provider should not reuse stale local OCR URLs.
      formData.set(
        'ocrApiUrl',
        normalizeOcrApiUrlForProvider(ocrProvider, formData.get('ocrApiUrl'))
      );

      const response = await fetch('/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(Object.fromEntries(formData)),
      });

      const result = await response.json();

      if (result.success) {
        // A provider switch puts a model picker back on its stored value
        // (resetModelPickers): from now on that is the value just saved, not
        // the one the page was loaded with.
        document
          .querySelectorAll('select[data-model-picker]')
          .forEach((select) => {
            if (formData.has(select.name)) {
              select.dataset.storedValue = String(formData.get(select.name));
            }
          });
        // The saved values are the new baseline for the unsaved-change count
        // and the leave warning (modules/settings-form.js).
        setupForm.dispatchEvent(new CustomEvent('zr:settings-saved'));

        if (result.restart) {
          showRestartOverlay(
            result.message || 'Settings saved. Zettelrobbe restarts…'
          );
          await waitForServerRecovery();
        } else if (typeof window.__zrToast === 'function') {
          // Applied at once: the page stays where it is.
          window.__zrToast('Settings saved.', { tone: 'ok' });
        }
      } else {
        throw new Error(result.error || 'The settings were not saved.');
      }
    } catch (error) {
      await zrDialog({
        icon: 'error',
        title: 'Not saved',
        text: error.message,
      });
      // Only one settings topic is visible at a time; this opens the one
      // holding the field the message names (modules/settings-nav.js).
      document.dispatchEvent(
        new CustomEvent('zr:settings-save-error', {
          detail: { message: String(error.message || '') },
        })
      );
    } finally {
      submitBtn.disabled = false;
      submitBtn.innerHTML = originalBtnText;
    }
  });
}

function normalizeSystemPromptNewlines() {
  const systemPromptTextarea = document.getElementById('systemPrompt');
  if (systemPromptTextarea) {
    systemPromptTextarea.value = systemPromptTextarea.value.replace(
      /\\n/g,
      '\n'
    );
  }
}

function mapPublicUrlSourceToLabel(source) {
  const sourceMap = {
    manual_override: 'Taken from the field below.',
    paperless_api: 'Reported by Paperless-ngx.',
    api_url_fallback: 'Taken from the Paperless-ngx address.',
    unavailable: 'No address found.',
  };

  return sourceMap[source] || 'Source unknown.';
}

async function refreshDetectedPublicUrlStatus() {
  const valueElement = document.getElementById('paperlessDetectedUrlValue');
  const metaElement = document.getElementById('paperlessDetectedUrlMeta');
  const refreshButton = document.getElementById('refreshPublicUrlDetection');

  if (!valueElement || !metaElement) {
    return;
  }

  if (refreshButton) {
    refreshButton.disabled = true;
  }

  valueElement.textContent = 'Loading…';
  metaElement.textContent = 'Asking Paperless-ngx…';

  try {
    const response = await fetch('/api/settings/paperless-public-url');
    const result = await response.json();

    if (!result.success) {
      throw new Error(result.error || 'Could not find the public address.');
    }

    valueElement.textContent = result.publicUrl || 'None found';
    metaElement.textContent = mapPublicUrlSourceToLabel(result.source);
  } catch (error) {
    valueElement.textContent = 'None found';
    metaElement.textContent = `Error: ${error.message}`;
  } finally {
    if (refreshButton) {
      refreshButton.disabled = false;
    }
  }
}

function initializePublicUrlStatus() {
  const refreshButton = document.getElementById('refreshPublicUrlDetection');
  if (refreshButton) {
    refreshButton.addEventListener('click', () => {
      refreshDetectedPublicUrlStatus();
    });
  }

  refreshDetectedPublicUrlStatus();
}

class URLValidator {
  constructor() {
    this.urlInput = document.getElementById('paperlessUrl');
    this.isShowingError = false;
    this.initialize();
  }

  initialize() {
    this.urlInput.addEventListener('blur', () => this.validateURL());
  }

  async validateURL() {
    if (this.isShowingError) return;

    try {
      if (!this.urlInput.value) return;
      const url = new URL(this.urlInput.value);

      if (!['http:', 'https:'].includes(url.protocol)) {
        throw new Error('The address has to start with http:// or https://.');
      }

      // Prüfe auf zusätzliche Pfade oder Parameter
      if (url.pathname !== '/' || url.search || url.hash) {
        throw new Error(
          'The address ends after the port: no path, no parameters, no slash at the end.'
        );
      }

      // Automatische Formatierung der URL
      const formattedUrl = `${url.protocol}//${url.hostname}${url.port ? ':' + url.port : ''}`;
      if (this.urlInput.value !== formattedUrl) {
        this.urlInput.value = formattedUrl;
      }
    } catch (error) {
      this.isShowingError = true;
      const result = await zrDialog({
        icon: 'warning',
        title: 'Check the address',
        text: error.message,
        showCancelButton: true,
        confirmButtonText: 'Keep it',
        cancelButtonText: 'Fix it',
        customClass: {
          container: 'z-50',
        },
      });

      this.isShowingError = false;
      if (result.isDismissed) {
        this.sanitizeURL();
      }
    }
  }

  sanitizeURL() {
    try {
      if (!this.urlInput.value) return;
      const url = new URL(this.urlInput.value);
      this.urlInput.value = `${url.protocol}//${url.hostname}${url.port ? ':' + url.port : ''}`;
    } catch {
      zrDialog({
        icon: 'error',
        title: 'Check the address',
        text: 'Enter an address such as http://192.168.1.10:8000.',
        customClass: {
          container: 'z-50',
        },
      });
    }
  }
}

/**
 * Field help dialogs.
 *
 * Two settings carry more explanation than fits under an input. They used to
 * open a Tippy tooltip built from hardcoded light colours, which was unreadable
 * in the dark theme, and the same machinery tried to fold all 63 field hints
 * into `?` buttons — driven by `#setupForm p.text-xs.text-gray-500`, a selector
 * that stopped matching anything once the markup moved to framework classes.
 * With the hints readable inline, only these two long ones are left and they
 * open a plain dialog.
 */
const FIELD_HELP = {
  urlHelp: {
    title: 'Paperless-ngx address',
    html: `
      <div class="zr-prose">
        <p>The address of Paperless-ngx itself, without a path:
          <code>http://your-host:8000</code>. Zettelrobbe adds
          <code>/api</code> on its own.</p>
        <p><strong>Requirements</strong></p>
        <ul>
          <li>Starts with <code>http://</code> or <code>https://</code></li>
          <li>Host or IP, optionally a port</li>
          <li>No additional path or query</li>
        </ul>
        <p><strong>Running in Docker</strong></p>
        <ul>
          <li><code>localhost</code> and <code>127.0.0.1</code> point at this
            container, not at Paperless-ngx</li>
          <li>Use the machine's address on the network, for example
            <code>http://192.168.1.100:8000</code></li>
          <li>Or the container name when both services share a network, for
            example <code>http://paperless-ngx:8000</code></li>
        </ul>
      </div>`,
  },
  tagCacheTTLHelp: {
    title: 'Tag cache lifetime',
    html: `
      <div class="zr-prose">
        <p>How long Zettelrobbe reuses the tag list from Paperless-ngx before
          it fetches it again. During a scan this is the difference between one
          request and one per document.</p>
        <ul>
          <li><strong>60 to 180 s</strong>: new tags show up quickly, with more
            requests to Paperless-ngx</li>
          <li><strong>300 s</strong>: the default</li>
          <li><strong>600 to 3600 s</strong>: the fewest requests, new tags
            take longer to show up</li>
        </ul>
      </div>`,
  },
};

function initializeFieldHelp() {
  Object.entries(FIELD_HELP).forEach(([id, help]) => {
    const button = document.getElementById(id);
    if (!button) {
      return;
    }

    button.setAttribute('aria-label', `Help: ${help.title}`);
    button.addEventListener('click', (event) => {
      event.preventDefault();
      zrDialog({
        title: help.title,
        html: help.html,
        confirmButtonText: 'Close',
      });
    });
  });
}

function initializeTooltipAndValidation() {
  new URLValidator();
  initializeFieldHelp();
}

/**
 * Marks each field with the environment variable it writes (data-env-key).
 * The hints do not name the variable: the page is for people who set values
 * here, and the settings search and the lock sentence still know the key.
 * A switch carries it on its hidden yes/no input and on the visible switch.
 */
function annotateEnvKeys(fieldMappings) {
  fieldMappings.forEach(({ selector, envKey }) => {
    const field = document.querySelector(selector);
    if (!field) return;
    field.dataset.envKey = envKey;
    const visibleSwitch = field.id
      ? document.querySelector(`[data-switch-target="${field.id}"]`)
      : null;
    if (visibleSwitch) visibleSwitch.dataset.envKey = envKey;
  });
}

/* A chip field is more than its text input: the Add button next to it and
   the remove control on every chip edit the list as well. When the input is
   locked, the whole field is — otherwise a pinned list could still be changed
   on the page and the save would silently drop the change, because a
   protected key is never written. The chip list carries data-locked, which
   /js/chip-list.js and the chip styles honour. A field without a chip list is
   left alone; its buttons (reveal, fetch models) do not write the value. */
function lockChipField(fieldElement) {
  const field = fieldElement.closest('.zr-field');
  const chipLists = field ? [...field.querySelectorAll('.zr-chips')] : [];
  if (chipLists.length === 0) return;
  chipLists.forEach((chips) => {
    chips.dataset.locked = 'true';
  });
  field.querySelectorAll('button').forEach((button) => {
    button.disabled = true;
    button.setAttribute('aria-disabled', 'true');
  });
}

/* The variable that pins a field, or null when the field is free. The OCR
   key field writes OCR_API_KEY, but every OCR provider except Claude falls
   back to MISTRAL_API_KEY when OCR_API_KEY is empty, so a key typed here
   would win over a MISTRAL_API_KEY the container pins. Claude OCR never reads
   that key, so for Claude only a pinned OCR_API_KEY locks the field. */
function envKeyPinningField(envKey, lockedEnvKeys, ocrProvider) {
  if (lockedEnvKeys.has(envKey)) {
    return envKey;
  }
  if (
    envKey === 'OCR_API_KEY' &&
    lockedEnvKeys.has('MISTRAL_API_KEY') &&
    String(ocrProvider || 'mistral').toLowerCase() !== 'anthropic'
  ) {
    return 'MISTRAL_API_KEY';
  }
  return null;
}

/* Locks one field (see E10): disabled, its value left visible, and its hint
   says which variable pins it. notedContainers keeps a field container from getting the
   sentence twice. */
function lockEnvField(setupForm, fieldElement, envKey, notedContainers) {
  // The :disabled styling in the framework carries the visual state. A
  // switch carries the key on both halves (annotateEnvKeys), so the
  // visible toggle is locked along with its hidden yes/no input.
  fieldElement.disabled = true;
  fieldElement.setAttribute('aria-disabled', 'true');
  lockChipField(fieldElement);
  // Controls that change the field's value (a model picker's Fetch button
  // and its "Other…" text field) are locked along with it.
  if (fieldElement.id) {
    setupForm
      .querySelectorAll(`[data-locked-by="${fieldElement.id}"]`)
      .forEach((control) => {
        control.disabled = true;
        control.setAttribute('aria-disabled', 'true');
      });
  }

  const note = `Set by the environment (${envKey}).`;
  const tile = fieldElement.closest('.zr-checktile');
  if (tile) {
    tile.title = note;
    return;
  }

  const container = fieldElement.closest('.zr-field, .zr-switchrow');
  if (!container || notedContainers.has(container)) {
    return;
  }
  notedContainers.add(container);

  const hints = [...container.querySelectorAll('.zr-field__hint')];
  // Hints that swap with the provider (the OCR key) each get the note.
  const targets = hints.some((hint) => hint.id)
    ? hints.filter((hint) => hint.id)
    : hints.slice(-1);
  if (targets.length === 0) {
    const hint = document.createElement('p');
    hint.className = 'zr-field__hint';
    // A switch row keeps its text left of the toggle.
    (container.querySelector('.zr-grow') || container).append(hint);
    targets.push(hint);
  }
  targets.forEach((hint) => {
    const sentence = document.createElement('span');
    sentence.className = 'zr-field__locked';
    // Hints are full sentences; the note follows as one more.
    sentence.textContent = hint.textContent.trim() ? ` ${note}` : note;
    // The topic Set by the environment says what this means and how to take
    // the value over. A sibling of the sentence, not inside it: the Quick
    // start reads the sentence word for word (lockNote).
    const link = document.createElement('a');
    link.className = 'zr-link zr-link--underline zr-field__locked-link';
    link.href = '#set-by-environment';
    link.textContent = 'What this means';
    hint.append(sentence, link);
  });
}

/* Undoes lockEnvField for a plain field (no chips, no switch, no tile): the
   only field whose lock can lift is the OCR key, when the provider switches
   to Claude. */
function unlockEnvField(fieldElement, notedContainers) {
  fieldElement.disabled = false;
  fieldElement.removeAttribute('aria-disabled');
  const container = fieldElement.closest('.zr-field, .zr-switchrow');
  if (!container) return;
  container
    .querySelectorAll('.zr-field__locked, .zr-field__locked-link')
    .forEach((sentence) => sentence.remove());
  notedContainers.delete(container);
}

/* A field whose value the container pins is locked: disabled, its value
   left visible, and its hint says where the value comes from. The keys come
   from #setupForm (data-locked-env-keys, rendered by GET /settings). */
function initializeRuntimeOverridePills() {
  const setupForm = document.getElementById('setupForm');
  let parsedLockedEnvKeys = [];
  try {
    parsedLockedEnvKeys = JSON.parse(setupForm?.dataset.lockedEnvKeys || '[]');
  } catch (error) {
    console.warn('Failed to parse locked environment keys:', error);
  }

  // Every field with the variable it writes (see E12). The locks below and the settings
  // search (modules/settings-nav.js) find a field by it.
  const fieldMappings = [
    { selector: '#paperlessUrl', envKey: 'PAPERLESS_API_URL' },
    { selector: '#paperlessPublicUrl', envKey: 'PAPERLESS_PUBLIC_URL' },
    { selector: '#paperlessToken', envKey: 'PAPERLESS_API_TOKEN' },
    { selector: '#scanInterval', envKey: 'SCAN_INTERVAL' },
    { selector: '#logLevel', envKey: 'LOG_LEVEL' },
    { selector: '#useExistingData', envKey: 'USE_EXISTING_DATA' },
    { selector: '#showTags', envKey: 'PROCESS_PREDEFINED_DOCUMENTS' },
    { selector: '#tagInput', envKey: 'TAGS' },
    { selector: '#ignoreTagInput', envKey: 'IGNORE_TAGS' },
    {
      selector: '#removeInboxTagsAfterProcessing',
      envKey: 'REMOVE_INBOX_TAGS_AFTER_PROCESSING',
    },
    { selector: '#removeTagInput', envKey: 'REMOVE_TAGS_AFTER_PROCESSING' },
    {
      selector: '#disableAutomaticProcessing',
      envKey: 'DISABLE_AUTOMATIC_PROCESSING',
    },
    { selector: '#aiProvider', envKey: 'AI_PROVIDER' },
    { selector: '#openaiKey', envKey: 'OPENAI_API_KEY' },
    { selector: '#openaiModel', envKey: 'OPENAI_MODEL' },
    { selector: '#ollamaUrl', envKey: 'OLLAMA_API_URL' },
    { selector: '#ollamaApiKey', envKey: 'OLLAMA_API_KEY' },
    { selector: '#ollamaModel', envKey: 'OLLAMA_MODEL' },
    { selector: '#customBaseUrl', envKey: 'CUSTOM_BASE_URL' },
    { selector: '#customApiKey', envKey: 'CUSTOM_API_KEY' },
    { selector: '#customModel', envKey: 'CUSTOM_MODEL' },
    { selector: '#azureEndpoint', envKey: 'AZURE_ENDPOINT' },
    { selector: '#azureApiKey', envKey: 'AZURE_API_KEY' },
    { selector: '#azureDeploymentName', envKey: 'AZURE_DEPLOYMENT_NAME' },
    { selector: '#azureApiVersion', envKey: 'AZURE_API_VERSION' },
    { selector: '#anthropicApiKey', envKey: 'ANTHROPIC_API_KEY' },
    { selector: '#anthropicModel', envKey: 'ANTHROPIC_MODEL' },
    { selector: '#anthropicEffort', envKey: 'ANTHROPIC_EFFORT' },
    { selector: '#anthropicMaxTokens', envKey: 'ANTHROPIC_MAX_TOKENS' },
    {
      selector: '#anthropicStructuredOutput',
      envKey: 'ANTHROPIC_STRUCTURED_OUTPUT',
    },
    { selector: '#anthropicPromptCaching', envKey: 'ANTHROPIC_PROMPT_CACHING' },
    { selector: '#anthropicApiUrl', envKey: 'ANTHROPIC_API_URL' },
    { selector: '#tokenLimit', envKey: 'TOKEN_LIMIT' },
    { selector: '#responseTokens', envKey: 'RESPONSE_TOKENS' },
    { selector: '#aiTemperatureAnalysis', envKey: 'AI_TEMPERATURE_ANALYSIS' },
    { selector: '#aiReasoningEffort', envKey: 'AI_REASONING_EFFORT' },
    { selector: '#ollamaThink', envKey: 'OLLAMA_THINK' },
    { selector: '#aiProcessedTag', envKey: 'ADD_AI_PROCESSED_TAG' },
    { selector: '#aiTagName', envKey: 'AI_PROCESSED_TAG_NAME' },
    { selector: '#usePromptTags', envKey: 'USE_PROMPT_TAGS' },
    { selector: '#promptTagInput', envKey: 'PROMPT_TAGS' },
    { selector: '#systemPrompt', envKey: 'SYSTEM_PROMPT' },
    {
      selector: '#restrictToExistingTags',
      envKey: 'RESTRICT_TO_EXISTING_TAGS',
    },
    {
      selector: '#restrictToExistingCorrespondents',
      envKey: 'RESTRICT_TO_EXISTING_CORRESPONDENTS',
    },
    {
      selector: '#restrictToExistingDocumentTypes',
      envKey: 'RESTRICT_TO_EXISTING_DOCUMENT_TYPES',
    },
    { selector: '#externalApiEnabled', envKey: 'EXTERNAL_API_ENABLED' },
    { selector: '#externalApiUrl', envKey: 'EXTERNAL_API_URL' },
    { selector: '#externalApiMethod', envKey: 'EXTERNAL_API_METHOD' },
    { selector: '#externalApiHeaders', envKey: 'EXTERNAL_API_HEADERS' },
    { selector: '#externalApiBody', envKey: 'EXTERNAL_API_BODY' },
    { selector: '#externalApiTimeout', envKey: 'EXTERNAL_API_TIMEOUT' },
    { selector: '#externalApiTransform', envKey: 'EXTERNAL_API_TRANSFORM' },
    { selector: '#activateTagging', envKey: 'ACTIVATE_TAGGING' },
    { selector: '#activateCorrespondents', envKey: 'ACTIVATE_CORRESPONDENTS' },
    { selector: '#activateDocumentType', envKey: 'ACTIVATE_DOCUMENT_TYPE' },
    { selector: '#activateTitle', envKey: 'ACTIVATE_TITLE' },
    { selector: '#activateCustomFields', envKey: 'ACTIVATE_CUSTOM_FIELDS' },
    { selector: '#customFieldsJson', envKey: 'CUSTOM_FIELDS' },
    { selector: '#duplicatesAiReview', envKey: 'DUPLICATES_AI_REVIEW' },
    { selector: '#duplicatesAiModel', envKey: 'DUPLICATES_AI_MODEL' },
    {
      selector: '#duplicatesAiReviewBatchSize',
      envKey: 'DUPLICATES_AI_REVIEW_BATCH_SIZE',
    },
    {
      selector: '#duplicatesAiCandidateFloor',
      envKey: 'DUPLICATES_AI_CANDIDATE_FLOOR',
    },
    { selector: '#duplicatesAiExcerpts', envKey: 'DUPLICATES_AI_EXCERPTS' },
    {
      selector: '#duplicatesAiExcerptChars',
      envKey: 'DUPLICATES_AI_EXCERPT_CHARS',
    },
    {
      selector: '#duplicatesAiExcerptDocuments',
      envKey: 'DUPLICATES_AI_EXCERPT_DOCUMENTS',
    },
    {
      selector: '#duplicatesAiTokenBudget',
      envKey: 'DUPLICATES_AI_TOKEN_BUDGET',
    },
    {
      selector: '#duplicatesAiIdleStopSeconds',
      envKey: 'DUPLICATES_AI_IDLE_STOP_SECONDS',
    },
    { selector: '#duplicatesAiThinking', envKey: 'DUPLICATES_AI_THINKING' },
    {
      selector: '#duplicatesAiTemplateSwitch',
      envKey: 'DUPLICATES_AI_TEMPLATE_SWITCH',
    },
    {
      selector: '#duplicatesAiRequestSeconds',
      envKey: 'DUPLICATES_AI_REQUEST_SECONDS',
    },
    {
      selector: '#duplicatesAiConcurrency',
      envKey: 'DUPLICATES_AI_CONCURRENCY',
    },
    {
      selector: '#duplicatesAiVerdictMemoryDays',
      envKey: 'DUPLICATES_AI_VERDICT_MEMORY_DAYS',
    },
    {
      selector: '#duplicatesGuardNewNames',
      envKey: 'DUPLICATES_GUARD_NEW_NAMES',
    },
    {
      selector: '#duplicatesAiSweepNames',
      envKey: 'DUPLICATES_AI_SWEEP_NAMES',
    },
    {
      selector: '#simplifyTagsPerRequest',
      envKey: 'SIMPLIFY_TAGS_PER_REQUEST',
    },
    {
      selector: '#simplifyVocabularySize',
      envKey: 'SIMPLIFY_VOCABULARY_SIZE',
    },
    { selector: '#mistralOcrEnabled', envKey: 'MISTRAL_OCR_ENABLED' },
    { selector: '#ocrProvider', envKey: 'OCR_PROVIDER' },
    { selector: '#ocrApiUrl', envKey: 'OCR_API_URL' },
    // One field for the OCR key; the save also fills MISTRAL_API_KEY, and a
    // pinned MISTRAL_API_KEY locks it too (envKeyPinningField).
    { selector: '#ocrApiKey', envKey: 'OCR_API_KEY' },
    { selector: '#mistralOcrModel', envKey: 'MISTRAL_OCR_MODEL' },
    { selector: '#ocrPrompt', envKey: 'OCR_PROMPT' },
    { selector: '#ocrPdfRenderEnabled', envKey: 'OCR_PDF_RENDER_ENABLED' },
    { selector: '#ocrPdfRenderMaxPages', envKey: 'OCR_PDF_RENDER_MAX_PAGES' },
    { selector: '#ocrPdfRenderDpi', envKey: 'OCR_PDF_RENDER_DPI' },
    { selector: '#ocrRunRightAway', envKey: 'OCR_RUN_RIGHT_AWAY' },
    {
      selector: '#ocrAutoProcessEnabled',
      envKey: 'OCR_AUTO_PROCESS_ENABLED',
    },
    {
      selector: '#ocrAutoProcessInterval',
      envKey: 'OCR_AUTO_PROCESS_INTERVAL',
    },
    {
      selector: '#ocrAutoProcessBatchSize',
      envKey: 'OCR_AUTO_PROCESS_BATCH_SIZE',
    },
    { selector: '#ocrAutoAnalyze', envKey: 'OCR_AUTO_ANALYZE' },
    { selector: '#ocrBeforeAi', envKey: 'OCR_BEFORE_AI' },
    { selector: '#ocrBeforeAiTag', envKey: 'OCR_BEFORE_AI_TAG' },
    { selector: '#pdfPasswords', envKey: 'PDF_PASSWORDS' },
    {
      selector: '#ocrValidationTimeout',
      envKey: 'SETUP_OCR_VALIDATION_TIMEOUT_MS',
    },
    { selector: '#tagCacheTTL', envKey: 'TAG_CACHE_TTL_SECONDS' },
    {
      selector: '#globalRateLimitWindowMs',
      envKey: 'GLOBAL_RATE_LIMIT_WINDOW_MS',
    },
    { selector: '#globalRateLimitMax', envKey: 'GLOBAL_RATE_LIMIT_MAX' },
    { selector: '#trustProxy', envKey: 'TRUST_PROXY' },
    { selector: '#cookieSecureMode', envKey: 'COOKIE_SECURE_MODE' },
    { selector: '#dateFormat', envKey: 'DATE_FORMAT' },
    { selector: '#minContentLength', envKey: 'MIN_CONTENT_LENGTH' },
    { selector: '#maxPageCount', envKey: 'MAX_PAGE_COUNT' },
    { selector: '#ignoreTitlePatternInput', envKey: 'IGNORE_TITLE_PATTERNS' },
    {
      selector: '#ignoreRepeatedContent',
      envKey: 'IGNORE_REPEATED_CONTENT',
    },
    { selector: '#paperlessAiPort', envKey: 'PAPERLESS_AI_PORT' },
    { selector: '#reconciliationEnabled', envKey: 'RECONCILIATION_ENABLED' },
    {
      selector: '#reconciliationInterval',
      envKey: 'RECONCILIATION_INTERVAL',
    },
    {
      selector: '#externalApiAllowPrivateIps',
      envKey: 'EXTERNAL_API_ALLOW_PRIVATE_IPS',
    },
    { selector: '#oidcEnabled', envKey: 'OIDC_ENABLED' },
    { selector: '#oidcIssuerUrl', envKey: 'OIDC_ISSUER_URL' },
    { selector: '#oidcClientId', envKey: 'OIDC_CLIENT_ID' },
    { selector: '#oidcClientSecret', envKey: 'OIDC_CLIENT_SECRET' },
    { selector: '#oidcAdminEmail', envKey: 'OIDC_ADMIN_EMAIL' },
    { selector: '#oidcRedirectUri', envKey: 'OIDC_REDIRECT_URI' },
    { selector: '#oidcScopeInput', envKey: 'OIDC_SCOPES' },
    { selector: '#oidcEmailClaim', envKey: 'OIDC_EMAIL_CLAIM' },
    {
      selector: '#oidcAllowUnverifiedEmail',
      envKey: 'OIDC_ALLOW_UNVERIFIED_EMAIL',
    },
    { selector: '#oidcTokenAuthMethod', envKey: 'OIDC_TOKEN_AUTH_METHOD' },
    { selector: '#oidcButtonText', envKey: 'OIDC_BUTTON_TEXT' },
    { selector: '#oidcButtonIcon', envKey: 'OIDC_BUTTON_ICON' },
    { selector: '#oidcButtonColor', envKey: 'OIDC_BUTTON_COLOR' },
    { selector: '#oidcButtonTextColor', envKey: 'OIDC_BUTTON_TEXT_COLOR' },
    { selector: '#cfAccessEnabled', envKey: 'CF_ACCESS_ENABLED' },
    { selector: '#cfAccessTeamDomain', envKey: 'CF_ACCESS_TEAM_DOMAIN' },
    { selector: '#cfAccessAud', envKey: 'CF_ACCESS_AUD' },
  ];

  annotateEnvKeys(fieldMappings);

  const lockedEnvKeys = new Set(
    Array.isArray(parsedLockedEnvKeys) ? parsedLockedEnvKeys : []
  );
  if (lockedEnvKeys.size === 0 || !setupForm) {
    return;
  }

  const ocrProviderSelect = document.getElementById('ocrProvider');
  const ocrProvider = () => ocrProviderSelect?.value || 'mistral';

  const notedContainers = new Set();
  setupForm.querySelectorAll('[data-env-key]').forEach((fieldElement) => {
    const pinnedBy = envKeyPinningField(
      fieldElement.dataset.envKey,
      lockedEnvKeys,
      ocrProvider()
    );
    if (pinnedBy) {
      lockEnvField(setupForm, fieldElement, pinnedBy, notedContainers);
    }
  });

  // Pinned only through MISTRAL_API_KEY, the OCR key is locked for some
  // providers and free for Claude: follow the switch.
  const ocrKeyField = document.getElementById('ocrApiKey');
  if (
    ocrKeyField &&
    ocrProviderSelect &&
    !lockedEnvKeys.has('OCR_API_KEY') &&
    lockedEnvKeys.has('MISTRAL_API_KEY')
  ) {
    ocrProviderSelect.addEventListener('change', () => {
      const pinnedBy = envKeyPinningField(
        'OCR_API_KEY',
        lockedEnvKeys,
        ocrProvider()
      );
      if (pinnedBy) {
        lockEnvField(setupForm, ocrKeyField, pinnedBy, notedContainers);
      } else {
        unlockEnvField(ocrKeyField, notedContainers);
      }
    });
  }
}

// Custom Fields Management
function initializeCustomFieldsManagement() {
  // External API settings toggle
  const externalApiEnabled = document.getElementById('externalApiEnabled');
  const externalApiSettings = document.getElementById('externalApiSettings');

  if (externalApiEnabled && externalApiSettings) {
    externalApiEnabled.addEventListener('change', function () {
      if (this.checked) {
        externalApiSettings.classList.remove('hidden');
      } else {
        externalApiSettings.classList.add('hidden');
      }
      showBlocksOf('externalApiEnabled', this.checked);
    });
  }

  const customFieldsJson = document.getElementById('customFieldsJson');
  if (customFieldsJson) {
    customFieldsListJson = customFieldsJson.value;
    customFieldsJson.addEventListener('change', followCustomFieldsJson);
  }

  const fieldsList = document.getElementById('customFieldsList');
  if (fieldsList) {
    // Initialize Sortable
    new Sortable(fieldsList, {
      animation: 150,
      handle: '.cursor-move',
      onEnd: updateCustomFieldsJson,
    });
  }

  // Initialize type selection
  const typeSelect = document.getElementById('newFieldType');
  if (typeSelect) {
    typeSelect.addEventListener('change', toggleCurrencySelect);
    // Initial currency select visibility
    toggleCurrencySelect();
  }

  // Initialize name input
  const nameInput = document.getElementById('newFieldName');
  if (nameInput) {
    nameInput.addEventListener('keypress', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        addCustomField();
      }
    });
  }

  // No theme observer here: the framework themes everything through CSS
  // variables bound to data-theme, so nothing has to be restyled from JS.
}

class MfaSettingsManager {
  constructor() {
    this.section = document.getElementById('mfaSettingsSection');
    if (!this.section) {
      return;
    }

    this.available = this.section.dataset.mfaAvailable === 'yes';
    this.enabled = this.section.dataset.mfaEnabled === 'yes';
    this.username = this.section.dataset.mfaUsername || '';

    this.statusBadge = document.getElementById('mfaStatusBadge');
    this.currentPasswordInput = document.getElementById('mfaCurrentPassword');
    this.tokenInput = document.getElementById('mfaToken');
    this.tokenHint = document.getElementById('mfaTokenHint');
    this.secretInput = document.getElementById('mfaSecretKey');
    this.uriInput = document.getElementById('mfaOtpAuthUri');
    this.qrImage = document.getElementById('mfaQrImage');
    this.provisioningBox = document.getElementById('mfaProvisioningBox');
    this.resultMessage = document.getElementById('mfaResultMessage');
    this.verifyBtnLabel = document.getElementById('mfaVerifyBtnLabel');
    this.copySecretBtn = document.getElementById('mfaCopySecretBtn');
    this.downloadQrBtn = document.getElementById('mfaDownloadQrBtn');

    this.enableBtn = document.getElementById('mfaEnableBtn');
    this.verifyBtn = document.getElementById('mfaVerifyBtn');
    this.disableBtn = document.getElementById('mfaDisableBtn');
    this.tokenField = document.getElementById('mfaTokenField');

    this.setupReady = false;
    this.invalidTotpAttempts = 0;

    this.initialize();
  }

  initialize() {
    if (!this.available) {
      return;
    }

    this.enableBtn?.addEventListener('click', () => this.enableMfa());
    this.verifyBtn?.addEventListener('click', () => this.verifyCode());
    this.disableBtn?.addEventListener('click', () => this.disableMfa());
    this.copySecretBtn?.addEventListener('click', () => this.copySecret());
    this.downloadQrBtn?.addEventListener('click', () => this.downloadQr());
    this.tokenInput?.addEventListener('input', () => this.clearTokenHint());

    this.refreshStatus();
    this.renderState();
  }

  setMessage(type, text) {
    if (!this.resultMessage) {
      return;
    }

    this.resultMessage.className = 'zr-alert';
    if (type === 'success') {
      this.resultMessage.classList.add('zr-alert--ok');
    } else if (type === 'error') {
      this.resultMessage.classList.add('zr-alert--danger');
    } else {
      this.resultMessage.classList.add('zr-alert--info');
    }

    this.resultMessage.textContent = text;
    this.resultMessage.classList.remove('hidden');
  }

  clearMessage() {
    if (this.resultMessage) {
      this.resultMessage.classList.add('hidden');
    }
  }

  // The field only ever carries a colour, so the hint below it does the talking.
  setTokenFieldState(state) {
    if (!this.tokenInput) {
      return;
    }
    this.tokenInput.classList.toggle('zr-input--invalid', state === 'error');
    this.tokenInput.classList.toggle('zr-input--valid', state === 'success');
  }

  setTokenHint(type, text) {
    if (!this.tokenHint) {
      return;
    }

    this.tokenHint.className = 'zr-xs';
    if (type === 'error') {
      this.tokenHint.classList.add('zr-danger-text');
    } else if (type === 'success') {
      this.tokenHint.classList.add('zr-ok-text');
    } else {
      this.tokenHint.classList.add('zr-muted');
    }
    this.setTokenFieldState(type);

    this.tokenHint.textContent = text;
    this.tokenHint.classList.remove('hidden');
  }

  clearTokenHint() {
    if (this.tokenHint) {
      this.tokenHint.classList.add('hidden');
    }
    this.setTokenFieldState(null);
  }

  isInvalidTotpError(error) {
    return /invalid authentication code/i.test(String(error?.message || ''));
  }

  getMfaTroubleshootingUrl() {
    return 'https://zettelrob.be/getting-started/troubleshooting/#mfa-lockout-recovery';
  }

  handleInvalidTotpAttempt() {
    this.invalidTotpAttempts += 1;

    if (this.invalidTotpAttempts >= 3) {
      const troubleshootingUrl = this.getMfaTroubleshootingUrl();
      this.setTokenHint(
        'error',
        `The code is wrong or has expired (${this.invalidTotpAttempts} attempts). Help: ${troubleshootingUrl}`
      );
      this.setMessage(
        'error',
        `The code is wrong. Help: ${troubleshootingUrl}`
      );
      return;
    }

    this.setTokenHint(
      'error',
      'The code is wrong or has expired. Wait for the next code and check the clock of your device.'
    );
  }

  setLoading(button, loading, loadingText) {
    if (!button) {
      return;
    }

    if (loading) {
      if (!button.dataset.originalHtml) {
        button.dataset.originalHtml = button.innerHTML;
      }
      button.disabled = true;
      button.innerHTML = `<svg class="zr-icon zr-icon--sm zr-icon--spin" aria-hidden="true"><use href="/icons.svg#i-refresh"/></svg><span>${loadingText}</span>`;
      return;
    }

    button.disabled = false;
    if (button.dataset.originalHtml) {
      button.innerHTML = button.dataset.originalHtml;
    }
  }

  renderState() {
    if (!this.available) {
      return;
    }

    if (this.statusBadge) {
      this.statusBadge.textContent = this.enabled ? 'Enabled' : 'Disabled';
      this.statusBadge.className = `zr-badge${this.enabled ? ' zr-badge--ok' : ''}`;
    }

    // Only the controls of the current state exist. With everything rendered
    // at once the card showed Enable, Disable and Validate side by side, and
    // which one applied was anyone's guess.
    if (this.disableBtn) {
      this.disableBtn.disabled = !this.enabled;
      this.disableBtn.classList.toggle('hidden', !this.enabled);
    }

    if (this.enableBtn) {
      this.enableBtn.disabled = this.enabled;
      this.enableBtn.classList.toggle('hidden', this.enabled);
    }

    if (this.verifyBtn) {
      this.verifyBtn.disabled = !this.enabled && !this.setupReady;
    }

    if (this.tokenField) {
      // Visible during activation (code confirms the pairing) and while
      // enabled (code check against the authenticator); hidden in the plain
      // disabled state, where there is nothing to validate against.
      this.tokenField.classList.toggle(
        'hidden',
        !this.enabled && !this.setupReady
      );
    }

    if (this.verifyBtnLabel) {
      this.verifyBtnLabel.textContent = this.enabled
        ? 'Check code'
        : 'Check and switch on';
    }

    if (this.provisioningBox) {
      this.provisioningBox.classList.toggle(
        'hidden',
        !this.setupReady || this.enabled
      );
    }

    if (this.copySecretBtn) {
      this.copySecretBtn.disabled = !this.setupReady || this.enabled;
    }

    if (this.downloadQrBtn) {
      this.downloadQrBtn.disabled =
        !this.setupReady || this.enabled || !this.qrImage?.src;
    }
  }

  async request(url, payload) {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload || {}),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'The request failed.');
    }

    return data;
  }

  getCurrentPassword() {
    return String(this.currentPasswordInput?.value || '').trim();
  }

  getCurrentToken() {
    return String(this.tokenInput?.value || '').trim();
  }

  async refreshStatus() {
    if (!this.available) {
      return;
    }

    try {
      const response = await fetch('/api/settings/mfa/status');
      const result = await response.json();
      if (response.ok && result.success) {
        this.enabled = Boolean(result.enabled);
        this.username = result.username || this.username;
      }
    } catch (error) {
      console.warn('Unable to refresh MFA status:', error);
    } finally {
      this.renderState();
    }
  }

  async startSetup() {
    const password = this.getCurrentPassword();
    this.clearMessage();
    this.clearTokenHint();

    if (!password) {
      this.setMessage('error', 'Enter your current password to set up MFA.');
      return;
    }

    this.setLoading(this.enableBtn, true, 'Starting…');
    try {
      const result = await this.request('/api/settings/mfa/setup', {
        currentPassword: password,
      });

      if (this.secretInput) {
        this.secretInput.value = result.secret || '';
      }
      if (this.uriInput) {
        this.uriInput.value = result.otpauthUri || '';
      }
      if (this.qrImage) {
        this.qrImage.src = result.qrDataUrl || '';
        this.qrImage.classList.toggle('hidden', !result.qrDataUrl);
      }
      this.setupReady = true;
      this.setMessage(
        'info',
        'Scan the QR code with your authenticator app, enter its code and press Check and switch on.'
      );
    } catch (error) {
      this.setupReady = false;
      if (this.qrImage) {
        this.qrImage.removeAttribute('src');
        this.qrImage.classList.add('hidden');
      }
      this.setMessage('error', error.message);
    } finally {
      this.setLoading(this.enableBtn, false);
      this.renderState();
    }
  }

  async enableMfa() {
    await this.startSetup();
  }

  async verifyCode() {
    const password = this.getCurrentPassword();
    const token = this.getCurrentToken();
    this.clearMessage();
    this.clearTokenHint();

    if (!token) {
      this.setMessage('error', 'Enter the code from your authenticator app.');
      this.setTokenHint(
        'error',
        'Enter the 6-digit code from your authenticator app.'
      );
      return;
    }

    if (!this.enabled && !this.setupReady) {
      this.setMessage('error', 'Press Enable MFA first. It shows the QR code.');
      return;
    }

    this.setLoading(this.verifyBtn, true, 'Checking…');
    try {
      if (!this.enabled) {
        if (!password) {
          this.setMessage(
            'error',
            'Enter your current password to switch MFA on.'
          );
          return;
        }

        const result = await this.request('/api/settings/mfa/enable', {
          currentPassword: password,
          token,
        });
        this.enabled = true;
        this.setupReady = false;
        if (this.secretInput) {
          this.secretInput.value = '';
        }
        if (this.uriInput) {
          this.uriInput.value = '';
        }
        if (this.qrImage) {
          this.qrImage.removeAttribute('src');
          this.qrImage.classList.add('hidden');
        }
        if (this.tokenInput) {
          this.tokenInput.value = '';
        }
        this.invalidTotpAttempts = 0;
        this.setTokenHint('success', 'Code accepted. MFA is on.');
        this.setMessage('success', result.message || 'MFA is on.');
      } else {
        const result = await this.request('/api/settings/mfa/verify', {
          token,
        });
        this.invalidTotpAttempts = 0;
        this.setTokenHint('success', 'Code is valid.');
        this.setMessage('success', result.message || 'The code is valid.');
      }
    } catch (error) {
      if (this.isInvalidTotpError(error)) {
        this.handleInvalidTotpAttempt();
      } else {
        this.setTokenHint('error', 'The check failed. Try again.');
      }
      if (this.invalidTotpAttempts < 3 || !this.isInvalidTotpError(error)) {
        this.setMessage('error', error.message);
      }
    } finally {
      this.setLoading(this.verifyBtn, false);
      this.renderState();
    }
  }

  async disableMfa() {
    const password = this.getCurrentPassword();
    const token = this.getCurrentToken();
    this.clearMessage();
    this.clearTokenHint();

    if (!password || !token) {
      this.setMessage(
        'error',
        'To switch MFA off, enter your current password and a code from the app.'
      );
      return;
    }

    const confirmResult = await zrDialog({
      icon: 'warning',
      title: 'Disable MFA?',
      text: 'Signing in no longer asks for a code from the app.',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#3085d6',
      confirmButtonText: 'Disable MFA',
    });

    if (!confirmResult.isConfirmed) {
      return;
    }

    this.setLoading(this.disableBtn, true, 'Switching off…');
    try {
      const result = await this.request('/api/settings/mfa/disable', {
        currentPassword: password,
        token,
      });
      this.invalidTotpAttempts = 0;
      this.enabled = false;
      this.setupReady = false;
      if (this.secretInput) {
        this.secretInput.value = '';
      }
      if (this.uriInput) {
        this.uriInput.value = '';
      }
      if (this.qrImage) {
        this.qrImage.removeAttribute('src');
        this.qrImage.classList.add('hidden');
      }
      if (this.tokenInput) {
        this.tokenInput.value = '';
      }
      this.setMessage('success', result.message || 'MFA is off.');
    } catch (error) {
      if (this.isInvalidTotpError(error)) {
        this.handleInvalidTotpAttempt();
        if (this.invalidTotpAttempts >= 3) {
          return;
        }
      }
      this.setMessage('error', error.message);
    } finally {
      this.setLoading(this.disableBtn, false);
      this.renderState();
    }
  }

  async copySecret() {
    this.clearMessage();

    if (!this.setupReady || this.enabled) {
      this.setMessage('error', 'Press Enable MFA first to get a secret key.');
      return;
    }

    const secret = String(this.secretInput?.value || '').trim();
    if (!secret) {
      this.setMessage('error', 'There is no secret key to copy.');
      return;
    }

    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(secret);
      } else {
        this.secretInput?.focus();
        this.secretInput?.select();
        const copied = document.execCommand('copy');
        if (!copied) {
          throw new Error('The browser did not allow copying.');
        }
        this.secretInput?.setSelectionRange(0, 0);
        this.secretInput?.blur();
      }

      this.setMessage('success', 'Secret key copied.');
    } catch (error) {
      this.setMessage(
        'error',
        error.message || 'Could not copy the secret key.'
      );
    }
  }

  downloadQr() {
    this.clearMessage();

    if (!this.setupReady || this.enabled) {
      this.setMessage('error', 'Press Enable MFA first to get a QR code.');
      return;
    }

    const qrDataUrl = String(this.qrImage?.src || '').trim();
    if (!qrDataUrl) {
      this.setMessage('error', 'There is no QR code to download.');
      return;
    }

    try {
      const fileBase = this.username || 'zettelrobbe-user';
      const fileName = `${fileBase}-mfa-qr.png`;
      const link = document.createElement('a');
      link.href = qrDataUrl;
      link.download = fileName;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      this.setMessage('success', 'QR code downloaded.');
    } catch (error) {
      this.setMessage(
        'error',
        error.message || 'Could not download the QR code.'
      );
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  normalizeSystemPromptNewlines();
  initializeCoreSettings();
  initializeFormHandlers();
  initializeTooltipAndValidation();
  initializeRuntimeOverridePills();
  initializePublicUrlStatus();
  initializeCustomFieldsManagement();
  new MfaSettingsManager();
});

function toggleCurrencySelect() {
  const fieldType = document.getElementById('newFieldType').value;
  const currencySelect = document.getElementById('currencyCode');

  if (fieldType === 'monetary') {
    currencySelect.classList.remove('hidden');
  } else {
    currencySelect.classList.add('hidden');
  }
}

const CUSTOM_FIELD_NAME_SELECTOR = '[data-field-name]';
const CUSTOM_FIELD_TYPE_SELECTOR = '[data-field-type]';
// The value of #customFieldsJson the visible list stands for
// (followCustomFieldsJson).
let customFieldsListJson = null;

function updateCustomFieldsJson() {
  const fieldItems = document.querySelectorAll('.custom-field-item');
  const fields = Array.from(fieldItems)
    .map((item) => {
      const fieldNameElement = item.querySelector(CUSTOM_FIELD_NAME_SELECTOR);
      const typeElement = item.querySelector(CUSTOM_FIELD_TYPE_SELECTOR);
      if (!fieldNameElement || !typeElement) {
        return null;
      }
      const fieldName = fieldNameElement.textContent.trim();
      const typeText = typeElement.textContent.trim();
      const data_type = typeText.split('Type: ')[1]?.split(' ')[0];
      const currencyMatch = typeText.match(/\(([^)]+)\)/);
      const currency = currencyMatch ? currencyMatch[1] : null;

      if (!fieldName || !data_type) {
        return null;
      }

      const field = {
        value: fieldName,
        data_type: data_type,
      };

      if (currency) {
        field.currency = currency;
      }

      return field;
    })
    .filter(Boolean);

  const json = document.getElementById('customFieldsJson');
  json.value = JSON.stringify({
    custom_fields: fields,
  });
  customFieldsListJson = json.value;
  // The save bar counts the list as one unsaved change ("Custom fields").
  json.dispatchEvent(new Event('change', { bubbles: true }));
}

function createFieldElement(fieldName, data_type, currency = null) {
  const div = document.createElement('div');
  div.className = 'custom-field-item zr-row';

  let typeDisplay = `Type: ${data_type}`;
  if (data_type === 'monetary' && currency) {
    typeDisplay += ` (${currency})`;
  }

  div.innerHTML = `
        <div class="zr-faint">
            <svg class="zr-icon zr-icon--sm" aria-hidden="true"><use href="/icons.svg#i-grip"/></svg>
        </div>
        <div class="zr-grow">
            <p class="zr-strong" data-field-name></p>
            <p class="zr-sm zr-faint" data-field-type></p>
        </div>
        <button type="button"
                onclick="removeCustomField(this)"
                class="zr-btn zr-btn--ghost zr-btn--icon zr-btn--danger">
            <svg class="zr-icon zr-icon--sm" aria-hidden="true"><use href="/icons.svg#i-trash"/></svg>
        </button>
    `;

  // Field name and type come from user input, so they are assigned as text
  // instead of being interpolated into the markup above.
  div.querySelector('[data-field-name]').textContent = fieldName;
  div.querySelector('[data-field-type]').textContent = typeDisplay;

  return div;
}

/* #customFieldsJson is the one value that posts, and the list shows it.
   When the value changes from outside the list (Discard puts back the one
   in use, modules/settings-form.js), the list is drawn again from it: a
   discarded row goes, a removed one comes back, and the next edit of the
   list starts from there. */
function followCustomFieldsJson() {
  const json = document.getElementById('customFieldsJson');
  const fieldsList = document.getElementById('customFieldsList');
  if (!json || !fieldsList || json.value === customFieldsListJson) return;
  let fields = [];
  try {
    const parsed = JSON.parse(json.value || '{}');
    if (Array.isArray(parsed.custom_fields)) fields = parsed.custom_fields;
  } catch {
    return;
  }
  fieldsList.replaceChildren(
    ...fields
      .filter((field) => field && field.value && field.data_type)
      .map((field) =>
        createFieldElement(field.value, field.data_type, field.currency)
      )
  );
  customFieldsListJson = json.value;
}

function addCustomField() {
  const nameInput = document.getElementById('newFieldName');
  const typeSelect = document.getElementById('newFieldType');
  const currencySelect = document.getElementById('currencyCode');
  const fieldsList = document.getElementById('customFieldsList');

  const fieldName = nameInput.value.trim();
  const data_type = typeSelect.value;
  const currency = data_type === 'monetary' ? currencySelect.value : null;

  if (!fieldName) {
    zrDialog({
      icon: 'warning',
      title: 'No field name',
      text: 'Enter a name for the field.',
    });
    return;
  }

  // Check for duplicates
  const existingFields = Array.from(
    fieldsList.querySelectorAll(CUSTOM_FIELD_NAME_SELECTOR)
  ).map((p) => p.textContent);

  if (existingFields.includes(fieldName)) {
    zrDialog({
      icon: 'warning',
      title: 'Field already listed',
      text: 'A field with this name is on the list already.',
    });
    return;
  }

  const fieldElement = createFieldElement(fieldName, data_type, currency);
  fieldsList.appendChild(fieldElement);

  // Reset inputs
  nameInput.value = '';

  // Update hidden input
  updateCustomFieldsJson();
}

// Called from inline onclick handlers in the settings view.
window.removeCustomField = function removeCustomField(button) {
  const fieldItem = button.closest('.custom-field-item');
  zrDialog({
    title: 'Remove this field?',
    text: 'Zettelrobbe stops filling it in. The field stays in Paperless-ngx.',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: '#d33',
    cancelButtonColor: '#3085d6',
    confirmButtonText: 'Remove',
  }).then((result) => {
    if (result.isConfirmed) {
      fieldItem.remove();
      updateCustomFieldsJson();
    }
  });
};

// Clear Tag Cache Button Handler (PERF-002)
// duplicate clearTagCache handler removed (handled in main submit/event block above)
