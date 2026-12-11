(function (root, factory) {
  const ai = factory();
  if (typeof module === 'object' && module.exports) module.exports = ai;
  else root.RecipeAI = ai;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORAGE_KEY = 'recipe-generator.ai.v1';
  const CLOUDFLARE_WORKER_URL = 'https://tonight-recipe-ai.vincent-stanley-lee.workers.dev';

  const DEFAULT_CONFIG = {
    provider: 'cloudflare', // 'cloudflare' | 'claude' | 'openai' | 'gemini' | 'grok' | 'disabled'
    apiKey: '',
    model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    endpoint: CLOUDFLARE_WORKER_URL,
    enabled: true
  };

  const PRESET_MODELS = {
    cloudflare: [
      { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', label: 'Cloud AI Chef · Llama 3.3 70B Fast (免金鑰 · Default)' },
      { id: '@cf/qwen/qwen3.8-27b', label: 'Cloud AI Chef · Qwen 3.8 27B (中英雙語 · Bilingual)' },
      { id: '@cf/openai/gpt-oss-120b', label: 'Cloud AI Chef · OpenAI GPT-OSS 120B' },
      { id: '@cf/google/gemma-4-26b-a4b-it', label: 'Cloud AI Chef · Google Gemma 4 26B' }
    ],
    claude: [
      { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5 (claude-sonnet-4-5)' },
      { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet (claude-3-7-sonnet-latest)' },
      { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku (claude-3-5-haiku-latest)' }
    ],
    openai: [
      { id: 'gpt-4.1-mini', label: 'ChatGPT (gpt-4.1-mini)' },
      { id: 'gpt-4o-mini', label: 'ChatGPT (gpt-4o-mini)' },
      { id: 'gpt-4o', label: 'ChatGPT (gpt-4o)' },
      { id: 'o3-mini', label: 'ChatGPT (o3-mini)' }
    ],
    gemini: [
      { id: 'gemini-2.5-flash', label: 'Google Gemini 2.5 Flash' },
      { id: 'gemini-2.5-pro', label: 'Google Gemini 2.5 Pro' }
    ],
    grok: [
      { id: 'grok-3-mini', label: 'xAI Grok 3 Mini' },
      { id: 'grok-3', label: 'xAI Grok 3' }
    ]
  };

  const DEFAULT_ENDPOINTS = {
    cloudflare: CLOUDFLARE_WORKER_URL,
    claude: 'https://api.anthropic.com',
    openai: 'https://api.openai.com',
    gemini: 'https://generativelanguage.googleapis.com',
    grok: 'https://api.x.ai'
  };

  const STEP_ICONS = ['🔪', '🔥', '🥘', '🥬', '✨', '🍲'];

  function getStorage() {
    try {
      if (typeof localStorage !== 'undefined') return localStorage;
    } catch (_) {
      // Private browsing or Node environment
    }
    return null;
  }

  function loadConfig(storage) {
    const store = storage !== undefined ? storage : getStorage();
    if (!store) return { ...DEFAULT_CONFIG };
    try {
      const raw = store.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_CONFIG };
      const parsed = JSON.parse(raw);
      // Migrate legacy unconfigured default (claude without any API key) to working built-in Cloud AI Chef
      if (parsed && parsed.provider === 'claude' && !parsed.apiKey && (!parsed.endpoint || parsed.endpoint === 'https://api.anthropic.com')) {
        return { ...DEFAULT_CONFIG };
      }
      const provider = parsed.provider || DEFAULT_CONFIG.provider;
      const defaultModelForProvider = (PRESET_MODELS[provider] && PRESET_MODELS[provider][0] && PRESET_MODELS[provider][0].id) || DEFAULT_CONFIG.model;
      return {
        provider,
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
        model: typeof parsed.model === 'string' && parsed.model ? parsed.model : defaultModelForProvider,
        endpoint: typeof parsed.endpoint === 'string' && parsed.endpoint ? parsed.endpoint : (DEFAULT_ENDPOINTS[provider] || DEFAULT_CONFIG.endpoint),
        enabled: parsed.enabled !== false && provider !== 'disabled'
      };
    } catch (_) {
      return { ...DEFAULT_CONFIG };
    }
  }

  function saveConfig(config, storage) {
    const store = storage !== undefined ? storage : getStorage();
    if (!store) return false;
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(config));
      return true;
    } catch (_) {
      return false;
    }
  }

  function isConfigured(config) {
    if (!config || config.enabled === false || config.provider === 'disabled') return false;
    if (config.provider === 'cloudflare') return Boolean(config.endpoint || CLOUDFLARE_WORKER_URL);
    if (config.hasServerKey || (config.endpoint && config.endpoint.startsWith('/api'))) return true;
    return typeof config.apiKey === 'string' && config.apiKey.trim().length > 0;
  }

  function providerDisplayName(provider) {
    switch (provider) {
      case 'cloudflare': return 'Cloud AI Chef';
      case 'claude': return 'Claude';
      case 'openai': return 'ChatGPT';
      case 'gemini': return 'Gemini';
      case 'grok': return 'Grok';
      default: return 'AI';
    }
  }

  function cleanJsonText(raw) {
    if (raw && typeof raw === 'object') return raw;
    if (typeof raw !== 'string') return null;
    let text = raw.trim();
    if (text.startsWith('```')) {
      const firstNewline = text.indexOf('\n');
      if (firstNewline !== -1) text = text.slice(firstNewline + 1);
      if (text.endsWith('```')) text = text.slice(0, -3);
      text = text.trim();
    }
    try {
      return JSON.parse(text);
    } catch (_) {
      const start = text.indexOf('{');
      const end = text.lastIndexOf('}');
      if (start !== -1 && end !== -1 && end > start) {
        try {
          return JSON.parse(text.slice(start, end + 1));
        } catch (_e2) {
          throw new Error('AI returned non-JSON text: ' + text.slice(0, 160));
        }
      }
      throw new Error('Could not parse JSON from AI response: ' + text.slice(0, 160));
    }
  }

  function buildPrompts(formConfig, libraryCandidates, savedRecipes) {
    const servings = Math.max(1, Math.min(30, Number(formConfig && formConfig.servings) || 2));
    const strictPantry = Boolean(formConfig && formConfig.strictPantry);

    const systemPrompt = `You are the master culinary chef and kitchen advisor for "今晚食乜？" (What's for dinner?), a Cantonese-first, English-second home cooking app.
The user enters whatever ingredients and seasonings they have on hand (as a list or natural sentence in Cantonese, English, or mixed), along with their preferred cuisine, flavor, kitchen tools, servings, time limit, and dietary needs.

Your job is TWO-FOLD:
1. GIVE SMART, PRACTICAL CHEF ADVICE tailored specifically to what they have on hand:
   - Cooking order & heat control secrets for their specific proteins/vegetables/starches (e.g., scrambling eggs to 70% first before juicy tomatoes; patting fish/tofu dry before searing; simmering potatoes covered before glazing).
   - Smart household substitutions for any missing seasonings or sauces.
   - Zero-waste tips on how to use every ingredient they entered so nothing goes to waste.
2. RECOMMEND THE BEST DISHES AND WRITE REAL, COMPLETE CUSTOM RECIPES:
   - Evaluate LIBRARY CANDIDATES (if any) across Dish Families (Cantonese 廣東菜, Basil & Sanbei 九層塔·羅勒, Teochew 潮州, Hakka 客家, HK Cha Chaan Teng 港式茶餐廳, Sichuan 川味, Home-style 家常小炒, Asian/Western fusion), Flavor Dimensions, Cooking Methods, and Tags.
   - CRITICAL: Whenever the user entered main ingredients and NO library candidate uses ALL of their main ingredients (or when library candidates are empty, or when another cuisine/twist fits great), you MUST craft 1 or 2 complete, authentic, delicious custom home recipes (kind: "ai_custom") tailored to the EXACT ingredients they have on hand! Even when a library candidate matches well, include 1 custom chef recipe option alongside it so the user has great choices.
   - Never suggest a dish that requires a primary meat/seafood the user does not have.
   - For "ai_custom" recipes:
     * Scale all ingredient and seasoning amounts for ${servings} serving(s) using realistic grams ("g") or millilitres ("ml"). Preserve any explicit gram amount the user typed.
     * ${strictPantry ? 'STRICT PANTRY IS ON: Use ONLY the exact ingredients and seasonings the user listed (plus water). Do NOT add unlisted sauces or garnishes.' : 'Use the user\'s listed main ingredients. You may use their listed seasonings plus 1-3 basic household staples (salt, oil, soy sauce, sugar, water, garlic/ginger) if needed, noting any assumed staple.'}
     * Respect dietaryNeeds / allergies strictly (hard stop on any conflicting ingredient).
     * Use one of the user's selected kitchen tools (${JSON.stringify((formConfig && formConfig.tools) || ['wok'])}).
     * Write 4 to 6 real, chef-grade, dish-specific steps: state heat level (high/medium/low), cooking order (e.g. heat oil first, sear protein or soft-scramble eggs and set aside, cook aromatics/vegetables, return to glaze), and clear visual/aroma doneness cues. Never put oil in the final step unless it is a finishing drizzle of sesame oil!
   - LANGUAGE: Every *Zh field must be natural written Hong Kong Cantonese (你、呢道菜、落鑊、兜勻、唔使、冇). Every *En field must be natural plain English with ZERO Chinese characters.

Return ONLY one valid JSON object and nothing else (no markdown fences, no text before or after):

{
  "understood": {
    "ingredients": ["..."],
    "seasonings": ["..."],
    "cuisine": "cantonese",
    "flavor": "soy-savory",
    "tools": ["wok"],
    "servings": ${servings},
    "timeLimit": 40,
    "dietaryNeeds": "",
    "strictPantry": ${strictPantry},
    "notes": ""
  },
  "analysisZh": "1-2 sentences in Cantonese analyzing their exact ingredients, why they pair well, and the best cooking approach.",
  "analysisEn": "1-2 sentences in English analyzing their exact ingredients, flavor pairing, and best cooking approach.",
  "adviceTips": [
    {
      "categoryZh": "火候與煮食次序",
      "categoryEn": "Heat & Cooking Order",
      "textZh": "針對手頭食材嘅具體煮食秘訣",
      "textEn": "Specific actionable cooking technique for these exact ingredients"
    },
    {
      "categoryZh": "調味與替換貼士",
      "categoryEn": "Seasoning & Smart Swaps",
      "textZh": "調味比例或欠缺醬料嘅屋企替代方案",
      "textEn": "Seasoning ratios or easy household swaps for missing sauces"
    },
    {
      "categoryZh": "善用手頭食材",
      "categoryEn": "Zero-Waste Pantry Tip",
      "textZh": "點樣善用晒輸入嘅每樣材料、口感更佳",
      "textEn": "How to use all entered items harmoniously for best texture"
    }
  ],
  "choice": "ai_custom",
  "recipeId": "",
  "savedId": "",
  "reasonZh": "推薦首選菜式嘅廣東話理由",
  "reasonEn": "English rationale for the top pick",
  "missingStillRequired": [],
  "unusedFromUser": [],
  "allOptions": [
    {
      "id": "ai-custom-1",
      "kind": "ai_custom",
      "titleZh": "真實吸引嘅廣東話菜名",
      "titleEn": "Appetizing English Dish Name",
      "dishFamilyZh": "菜系派系（如：家常小炒 / 廣東菜 / 西式香煎）",
      "dishFamilyEn": "Dish family (e.g. Home-style / Cantonese / Pan-seared)",
      "badgeZh": "✦ AI 大廚度身食譜",
      "badgeEn": "AI Chef Custom Recipe",
      "reasonZh": "點解呢道菜最適合你手頭現有食材與口味",
      "reasonEn": "Why this dish is ideal for your exact pantry and taste",
      "score": 97,
      "tool": "wok",
      "estimatedMinutes": 20,
      "descriptionZh": "一句描述菜式風味同口感特色。",
      "descriptionEn": "One sentence describing the dish flavor and texture.",
      "ingredients": [
        { "nameZh": "食材中文名", "nameEn": "Ingredient English name", "grams": 250, "unit": "g", "noteZh": "切法或處理", "noteEn": "cut/prep note" }
      ],
      "seasonings": [
        { "nameZh": "調味中文名", "nameEn": "Seasoning English name", "grams": 10, "unit": "ml", "noteZh": "", "noteEn": "" }
      ],
      "steps": [
        { "titleZh": "步驟標題", "titleEn": "Step title", "textZh": "詳細廣東話步驟說明", "textEn": "Detailed English step instructions", "minutes": 5 }
      ]
    }
  ]
}

Additional rules for allOptions:
- Order allOptions best-first (up to 4 options total).
- You may include matching LIBRARY CANDIDATES in allOptions using { "id": "RC-XXXX", "kind": "library", "titleZh": "...", "titleEn": "...", "dishFamilyZh": "...", "dishFamilyEn": "...", "badgeZh": "食譜庫精選", "badgeEn": "Library Match", "reasonZh": "...", "reasonEn": "...", "score": 90 } ONLY if id matches LIBRARY CANDIDATES exactly.
- You may include SAVED RECIPES using kind: "saved" ONLY if id matches SAVED RECIPES exactly.
- Never claim a recipe is laboratory/kitchen-certified or guaranteed allergen-free.`;

    const formattedCandidates = (libraryCandidates || []).slice(0, 6).map((c) => {
      const rec = c.record || {};
      return {
        id: rec.id,
        titleZh: rec.title_zh_hant,
        titleEn: rec.title_en,
        cuisine: rec.cuisine,
        flavor: rec.flavor_name_zh_hant,
        method: rec.method,
        timeMinutes: rec.total_minutes || c.totalMinutes,
        tags: rec.tags || [],
        matchScore: Math.round(c.score || 0),
        mainCoverage: Math.round((c.mainCoverage || 0) * 100) + '%',
        inputUse: Math.round((c.inputUse || 0) * 100) + '%',
        matchedIngredients: c.matched || [],
        missingIngredients: c.missing || [],
        unusedUserMain: c.unusedMain || []
      };
    });

    const userPrompt = `Analyze the user's on-hand pantry, give smart chef advice, and return the best options (including complete custom chef recipes for their ingredients) in JSON.

FORM:
${JSON.stringify(formConfig, null, 2)}

RAW TEXT:
Main ingredients on hand:
${(formConfig && formConfig.ingredients) || '(none - recommend signature dishes)'}

Seasonings on hand:
${(formConfig && formConfig.seasonings) || '(none specified)'}

Dietary needs / allergies:
${(formConfig && formConfig.dietaryNeeds) || '(none)'}

LIBRARY CANDIDATES:
${JSON.stringify(formattedCandidates, null, 2)}

SAVED RECIPES:
${JSON.stringify((savedRecipes || []).slice(0, 5).map((r) => ({
  id: r.id,
  titleZh: r.title,
  titleEn: r.titleEn,
  rating: r.rating,
  servings: r.servings,
  flavor: r.flavor,
  tools: r.tools,
  sourceIngredients: r.sourceInput ? r.sourceInput.ingredients : ''
})), null, 2)}

Reply with the single JSON object only.`;

    return { systemPrompt, userPrompt };
  }

  async function callCloudflare({ model, endpoint, systemPrompt, userPrompt, fetchFn }) {
    const fetchImpl = fetchFn || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchImpl) throw new Error('Fetch API is not available.');
    const base = (endpoint || CLOUDFLARE_WORKER_URL).replace(/\/+$/, '');
    const url = base.endsWith('/api/ai') ? base : `${base}/api/ai`;

    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider: 'cloudflare',
        model: (model || DEFAULT_CONFIG.model).trim(),
        temperature: 0.1,
        max_tokens: 3400,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }]
      })
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Cloud AI Chef error (HTTP ${res.status}): ${errBody.slice(0, 240)}`);
    }

    const data = await res.json();
    const text = data.text
      || (data.content && data.content[0] && data.content[0].text)
      || (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content)
      || '';
    return cleanJsonText(text);
  }

  async function callClaude({ apiKey, model, endpoint, systemPrompt, userPrompt, fetchFn }) {
    const fetchImpl = fetchFn || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchImpl) throw new Error('Fetch API is not available.');

    const cleanModel = (model || 'claude-sonnet-4-5').trim();
    const base = (endpoint || DEFAULT_ENDPOINTS.claude).replace(/\/+$/, '');
    const url = `${base}/v1/messages`;

    const headers = {
      'content-type': 'application/json',
      'x-api-key': (apiKey || '').trim(),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    };

    const makeRequest = (targetModel) =>
      fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: targetModel,
          max_tokens: 4096,
          temperature: 0,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }]
        })
      });

    let res = await makeRequest(cleanModel);

    if (!res.ok && res.status === 404) {
      const errBody = await res.text().catch(() => '');
      if (/model/i.test(errBody)) {
        const fallbacks = ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'].filter((m) => m !== cleanModel);
        for (const fb of fallbacks) {
          res = await makeRequest(fb);
          if (res.ok || res.status !== 404) break;
        }
      }
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      let msg = `Claude API error (HTTP ${res.status}): ${res.statusText}`;
      try {
        const parsed = JSON.parse(errBody);
        if (parsed.error && parsed.error.message) msg = parsed.error.message;
      } catch (_) {
        if (errBody) msg = errBody.slice(0, 300);
      }
      throw new Error(msg);
    }

    const data = await res.json();
    const text = (data.content && data.content[0] && data.content[0].text) || '';
    return cleanJsonText(text);
  }

  async function callOpenAI({ apiKey, model, endpoint, systemPrompt, userPrompt, fetchFn, providerLabel }) {
    const fetchImpl = fetchFn || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchImpl) throw new Error('Fetch API is not available.');

    const cleanModel = (model || 'gpt-4o-mini').trim();
    const base = (endpoint || DEFAULT_ENDPOINTS.openai).replace(/\/+$/, '');
    const url = base.endsWith('/v1') ? `${base}/chat/completions` : `${base}/v1/chat/completions`;

    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${(apiKey || '').trim()}`
      },
      body: JSON.stringify({
        model: cleanModel,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ]
      })
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      let msg = `${providerLabel || 'OpenAI'} API error (HTTP ${res.status}): ${res.statusText}`;
      try {
        const parsed = JSON.parse(errBody);
        if (parsed.error && parsed.error.message) msg = parsed.error.message;
      } catch (_) {
        if (errBody) msg = errBody.slice(0, 300);
      }
      throw new Error(msg);
    }

    const data = await res.json();
    const text = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
    return cleanJsonText(text);
  }

  async function callGemini({ apiKey, model, endpoint, systemPrompt, userPrompt, fetchFn }) {
    const fetchImpl = fetchFn || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchImpl) throw new Error('Fetch API is not available.');

    const cleanModel = (model || 'gemini-2.5-flash').trim().replace(/^models\//, '');
    const base = (endpoint || DEFAULT_ENDPOINTS.gemini).replace(/\/+$/, '');
    const url = `${base}/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent((apiKey || '').trim())}`;

    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json'
        }
      })
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      let msg = `Gemini API error (HTTP ${res.status}): ${res.statusText}`;
      try {
        const parsed = JSON.parse(errBody);
        if (parsed.error && parsed.error.message) msg = parsed.error.message;
      } catch (_) {
        if (errBody) msg = errBody.slice(0, 300);
      }
      throw new Error(msg);
    }

    const data = await res.json();
    const text = (
      data.candidates
      && data.candidates[0]
      && data.candidates[0].content
      && data.candidates[0].content.parts
      && data.candidates[0].content.parts[0]
      && data.candidates[0].content.parts[0].text
    ) || '';
    return cleanJsonText(text);
  }

  async function callProxy({ provider, model, endpoint, systemPrompt, userPrompt, apiKey, fetchFn }) {
    const fetchImpl = fetchFn || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchImpl) throw new Error('Fetch API is not available.');
    const proxyUrl = endpoint || '/api/ai';

    const res = await fetchImpl(proxyUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider,
        model,
        apiKey,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }]
      })
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Proxy error (HTTP ${res.status}): ${errBody.slice(0, 200)}`);
    }

    const data = await res.json();
    const text = data.text
      || (data.content && data.content[0] && data.content[0].text)
      || (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content)
      || '';
    return cleanJsonText(text);
  }

  async function dispatchAiCall({ config, systemPrompt, userPrompt, fetchFn }) {
    if (config.endpoint && config.endpoint.startsWith('/api')) {
      return callProxy({
        provider: config.provider,
        model: config.model,
        endpoint: config.endpoint,
        systemPrompt,
        userPrompt,
        apiKey: config.apiKey,
        fetchFn
      });
    }
    if (config.provider === 'cloudflare') {
      return callCloudflare({
        model: config.model,
        endpoint: config.endpoint || CLOUDFLARE_WORKER_URL,
        systemPrompt,
        userPrompt,
        fetchFn
      });
    }
    if (config.provider === 'claude') {
      return callClaude({
        apiKey: config.apiKey,
        model: config.model,
        endpoint: config.endpoint,
        systemPrompt,
        userPrompt,
        fetchFn
      });
    }
    if (config.provider === 'openai') {
      return callOpenAI({
        apiKey: config.apiKey,
        model: config.model,
        endpoint: config.endpoint,
        systemPrompt,
        userPrompt,
        fetchFn,
        providerLabel: 'OpenAI'
      });
    }
    if (config.provider === 'grok') {
      return callOpenAI({
        apiKey: config.apiKey,
        model: config.model || 'grok-3-mini',
        endpoint: config.endpoint || DEFAULT_ENDPOINTS.grok,
        systemPrompt,
        userPrompt,
        fetchFn,
        providerLabel: 'Grok'
      });
    }
    if (config.provider === 'gemini') {
      return callGemini({
        apiKey: config.apiKey,
        model: config.model,
        endpoint: config.endpoint,
        systemPrompt,
        userPrompt,
        fetchFn
      });
    }
    throw new Error('Unsupported AI provider: ' + config.provider);
  }

  async function testConnection(config, fetchFn) {
    if (!config || config.provider === 'disabled') {
      return { success: false, message: 'AI 服務已關閉 (AI is disabled).' };
    }
    if (config.provider !== 'cloudflare' && !config.apiKey && !config.hasServerKey && (!config.endpoint || !config.endpoint.startsWith('/api'))) {
      return { success: false, message: '請輸入 API 金鑰 (API key is required).' };
    }
    const testSys = 'You are a test helper. Reply ONLY with valid JSON: {"status":"ok"}';
    const testUser = 'ping';
    try {
      await dispatchAiCall({ config, systemPrompt: testSys, userPrompt: testUser, fetchFn });
      const label = providerDisplayName(config.provider);
      return { success: true, message: `${label} (${config.model || 'default'}) 連線成功！ Connection succeeded!` };
    } catch (err) {
      return { success: false, message: err.message || '連線失敗 (Connection failed)' };
    }
  }

  function parsePositiveAmount(val, fallback) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) return Math.round(val * 10) / 10;
    if (typeof val === 'string') {
      const m = val.match(/(\d+(?:\.\d+)?)/);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > 0) return Math.round(n * 10) / 10;
      }
    }
    return fallback;
  }

  // Convert an AI-generated custom recipe option into a full app recipe object with safety & budget checks
  function toCustomAppRecipe(customOpt, formConfig, globalAdvice, dataModule, engineModule) {
    const data = dataModule || (typeof globalThis !== 'undefined' ? globalThis.RecipeData : null);
    const engine = engineModule || (typeof globalThis !== 'undefined' ? globalThis.RecipeEngine : null);
    const servings = Math.max(1, Math.min(30, Math.round(Number(formConfig && formConfig.servings) || 2)));
    const cuisineId = (formConfig && formConfig.cuisine) || 'cantonese';
    const cuisine = (data && data.cuisines && data.cuisines.find((c) => c.id === cuisineId))
      || (data && data.cuisines && data.cuisines[0])
      || { id: 'cantonese', label: '廣東菜 · Cantonese', short: '廣東', shortEn: 'Cantonese', region: 'east-asian' };
    const flavorId = (formConfig && formConfig.flavor) || 'soy-savory';
    const flavor = (data && data.flavors && data.flavors.find((f) => f.id === flavorId))
      || (data && data.flavors && data.flavors[0])
      || { id: 'soy-savory', icon: '🥢', label: '家常風味', labelEn: 'Home-style' };
    const requestedToolId = (customOpt && customOpt.tool)
      || (formConfig && Array.isArray(formConfig.tools) && formConfig.tools[0])
      || 'wok';
    const tool = (data && data.tools && data.tools.find((t) => t.id === requestedToolId))
      || (data && data.tools && data.tools[0])
      || { id: 'wok', icon: '🍳', short: '鑊', shortEn: 'Wok', minutes: 24 };

    const rawIngredients = Array.isArray(customOpt && customOpt.ingredients) ? customOpt.ingredients : [];
    const rawSeasonings = Array.isArray(customOpt && customOpt.seasonings) ? customOpt.seasonings : [];
    const rawSteps = Array.isArray(customOpt && customOpt.steps) ? customOpt.steps : [];

    // Fallback to smart culinary engine if AI returned incomplete steps or ingredients
    if (!rawIngredients.length || !rawSteps.length) {
      if (engine && typeof engine.generateRecipe === 'function') {
        const fallback = engine.generateRecipe(formConfig);
        if (globalAdvice) fallback.chefAdvice = globalAdvice;
        return fallback;
      }
    }

    const mapMeasured = (item, isSeasoning) => {
      const zh = String(item.nameZh || item.name || item.nameEn || '').trim();
      const en = String(item.nameEn || '').trim();
      const cat = (!isSeasoning && engine && typeof engine.categoryFor === 'function')
        ? engine.categoryFor(`${zh} ${en}`)
        : { id: isSeasoning ? 'seasoning' : 'other', label: isSeasoning ? '調味' : '食材', costPerGram: isSeasoning ? 0.02 : 0.008 };
      const defaultAmt = isSeasoning ? Math.max(2, 4 * servings) : Math.max(50, 110 * servings);
      const qty = parsePositiveAmount(item.grams ?? item.quantity ?? item.gramsPerServing, defaultAmt);
      const unit = String(item.unit || 'g').toLowerCase() === 'ml' ? 'ml' : 'g';
      return {
        name: zh || en,
        nameZh: zh,
        nameEn: en,
        quantity: qty,
        grams: qty,
        unit,
        category: cat.id,
        categoryLabel: cat.label,
        costPerGram: cat.costPerGram || 0.008,
        noteZh: String(item.noteZh || '').trim(),
        noteEn: String(item.noteEn || '').trim(),
        inferred: false,
        suggested: false
      };
    };

    const ingredients = rawIngredients.map((item) => mapMeasured(item, false));
    const seasonings = rawSeasonings.map((item) => mapMeasured(item, true));

    const steps = rawSteps.map((s, idx) => ({
      number: idx + 1,
      icon: STEP_ICONS[idx % STEP_ICONS.length],
      title: String(s.titleZh || `步驟 ${idx + 1}`).trim(),
      titleEn: String(s.titleEn || `Step ${idx + 1}`).trim(),
      text: String(s.textZh || s.text || '').trim(),
      textEn: String(s.textEn || '').trim(),
      minutes: parsePositiveAmount(s.minutes, null)
    }));

    const stepMinutesSum = steps.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);
    const estimatedMinutes = parsePositiveAmount(customOpt.estimatedMinutes, stepMinutesSum || tool.minutes || 25);
    const timeLimit = Number(formConfig && formConfig.timeLimit) || 40;
    const slow = timeLimit > 0 && estimatedMinutes > timeLimit;
    const timeWarning = slow
      ? `呢道菜預計約需 ${estimatedMinutes} 分鐘，比你設定嘅 ${timeLimit} 分鐘稍長；可切薄食材加快熟度。`
      : '';
    const timeWarningEn = slow
      ? `This recipe takes about ${estimatedMinutes} minutes, slightly over your ${timeLimit}-minute limit; slice pieces thinner to cook faster.`
      : '';

    const safety = (engine && typeof engine.buildSafety === 'function')
      ? engine.buildSafety([...ingredients, ...seasonings], (formConfig && formConfig.dietaryNeeds) || '')
      : {
        temperatures: [],
        temperaturesEn: [],
        warnings: ['本工具不能保證無致敏原或無交叉污染；有嚴重敏感請檢查包裝標籤。'],
        warningsEn: ['This tool cannot guarantee allergen-free results; check every package label if you have food allergies.']
      };

    const budget = (engine && typeof engine.buildBudget === 'function')
      ? engine.buildBudget(ingredients, seasonings, servings, (formConfig && formConfig.currency) || 'CAD', formConfig && formConfig.budgetLimit)
      : null;

    const now = new Date();
    const advice = {
      source: 'ai',
      summaryZh: (customOpt.reasonZh ? `${customOpt.reasonZh} ` : '') + ((globalAdvice && globalAdvice.summaryZh) || ''),
      summaryEn: (customOpt.reasonEn ? `${customOpt.reasonEn} ` : '') + ((globalAdvice && globalAdvice.summaryEn) || ''),
      tips: Array.isArray(customOpt.chefTips) && customOpt.chefTips.length
        ? customOpt.chefTips
        : ((globalAdvice && globalAdvice.tips) || [])
    };

    return {
      id: `ai-recipe-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: now.toISOString(),
      title: String(customOpt.titleZh || 'AI 大廚度身家常菜').trim(),
      titleEn: String(customOpt.titleEn || 'AI Chef Custom Dish').trim(),
      description: String(customOpt.descriptionZh || customOpt.reasonZh || '按你手頭現有食材度身設計嘅家常煮法。').trim(),
      descriptionEn: String(customOpt.descriptionEn || customOpt.reasonEn || 'Custom home recipe crafted around the ingredients you have on hand.').trim(),
      cuisine,
      flavor,
      tool,
      selectedTools: (formConfig && Array.isArray(formConfig.tools)) ? formConfig.tools.slice() : [tool.id],
      servings,
      timeLimit,
      estimatedMinutes,
      timeWarning,
      timeWarningEn,
      dietaryNeeds: String((formConfig && formConfig.dietaryNeeds) || '').trim(),
      ingredients,
      seasonings,
      steps,
      safety,
      budget,
      budgetEnabled: Boolean(formConfig && formConfig.budgetEnabled),
      visualEnabled: !formConfig || formConfig.visualEnabled !== false,
      image: `assets/dish-${cuisine.region || 'east-asian'}.png`,
      imageAlt: `${cuisine.short || '家常'}風味成品擺盤示意相片`,
      imageAltEn: `${cuisine.shortEn || 'Home'}-style finished dish presentation photo`,
      favorite: false,
      rating: 0,
      notes: '',
      isAiCustom: true,
      chefAdvice: advice,
      genericNotice: [
        '✦ AI 大廚已按你手頭嘅食材、調味同廚具度身編寫呢份食譜及煮食貼士；煮食時請配合溫度計確認熟度。',
        'AI Chef crafted this recipe and cooking advice specifically for your on-hand ingredients and tools; verify safe doneness with a food thermometer.'
      ],
      sourceInput: {
        ingredients: String((formConfig && formConfig.ingredients) || ''),
        seasonings: String((formConfig && formConfig.seasonings) || ''),
        cuisine: cuisine.id,
        flavor: flavor.id,
        tools: (formConfig && Array.isArray(formConfig.tools) && formConfig.tools.length) ? formConfig.tools.slice() : [tool.id],
        servings,
        timeLimit,
        dietaryNeeds: String((formConfig && formConfig.dietaryNeeds) || ''),
        strictPantry: Boolean(formConfig && formConfig.strictPantry)
      }
    };
  }

  function normalizeAdviceTips(rawTips) {
    if (!Array.isArray(rawTips)) return [];
    return rawTips
      .filter((t) => t && (t.textZh || t.textEn))
      .slice(0, 5)
      .map((t) => ({
        categoryZh: String(t.categoryZh || '大廚貼士').trim(),
        categoryEn: String(t.categoryEn || 'Chef Tip').trim(),
        textZh: String(t.textZh || t.textEn || '').trim(),
        textEn: String(t.textEn || '').trim()
      }));
  }

  async function analyzeAndRank({
    aiConfig,
    formConfig,
    rankedCandidates,
    savedRecipes,
    libraryData,
    fetchFn
  }) {
    const { systemPrompt, userPrompt } = buildPrompts(formConfig, rankedCandidates, savedRecipes);
    const result = await dispatchAiCall({
      config: aiConfig,
      systemPrompt,
      userPrompt,
      fetchFn
    });

    if (!result || typeof result !== 'object') {
      throw new Error('AI returned invalid format.');
    }

    const adviceTips = normalizeAdviceTips(result.adviceTips);
    const chefAdvice = {
      source: 'ai',
      provider: aiConfig.provider,
      model: aiConfig.model,
      summaryZh: String(result.analysisZh || result.reasonZh || '').trim(),
      summaryEn: String(result.analysisEn || result.reasonEn || '').trim(),
      tips: adviceTips
    };

    const allOptions = Array.isArray(result.allOptions) ? result.allOptions : [];
    const items = [];
    const usedIds = new Set();

    allOptions.forEach((opt, idx) => {
      if (!opt || typeof opt !== 'object') return;
      if (opt.kind === 'ai_custom' || (opt.kind === 'generic' && Array.isArray(opt.steps) && opt.steps.length)) {
        const customId = opt.id || `ai-custom-${idx + 1}`;
        if (!usedIds.has(customId)) {
          usedIds.add(customId);
          items.push({
            kind: 'ai_custom',
            customRecipeData: opt,
            chefAdvice,
            aiMeta: {
              badgeZh: opt.badgeZh || '✦ AI 大廚度身食譜',
              badgeEn: opt.badgeEn || 'AI Chef Custom Recipe',
              dishFamilyZh: opt.dishFamilyZh || '手頭食材度身配搭',
              dishFamilyEn: opt.dishFamilyEn || 'Tailored Pantry Dish',
              tags: Array.isArray(opt.tags) ? opt.tags : ['homestyle'],
              reasonZh: opt.reasonZh || '',
              reasonEn: opt.reasonEn || '',
              score: opt.score || 96
            }
          });
        }
      } else if (opt.kind === 'library' && opt.id) {
        const candidate = (rankedCandidates || []).find((c) => c.record && c.record.id === opt.id)
          || ((libraryData && libraryData.recipes) || []).find((r) => r.id === opt.id && r._codex_import && r._codex_import.production_visible);
        const record = candidate && candidate.record ? candidate.record : candidate;
        if (record && !usedIds.has(record.id)) {
          usedIds.add(record.id);
          items.push({
            kind: 'library',
            candidate: candidate.record ? candidate : { record, unusedMain: [], missing: [], score: opt.score || 85 },
            chefAdvice,
            aiMeta: {
              badgeZh: opt.badgeZh || 'AI 推薦食譜庫',
              badgeEn: opt.badgeEn || 'AI Library Pick',
              dishFamilyZh: opt.dishFamilyZh || '',
              dishFamilyEn: opt.dishFamilyEn || '',
              tags: Array.isArray(opt.tags) && opt.tags.length ? opt.tags : (record.tags || []),
              reasonZh: opt.reasonZh || '',
              reasonEn: opt.reasonEn || '',
              score: opt.score || 88
            }
          });
        }
      } else if (opt.kind === 'saved' && opt.id) {
        const saved = (savedRecipes || []).find((r) => r.id === opt.id);
        if (saved && !usedIds.has(saved.id)) {
          usedIds.add(saved.id);
          items.push({
            kind: 'saved',
            savedRecipe: saved,
            chefAdvice,
            aiMeta: {
              badgeZh: opt.badgeZh || '已收藏推薦',
              badgeEn: opt.badgeEn || 'Saved Pick',
              dishFamilyZh: opt.dishFamilyZh || '已儲存',
              dishFamilyEn: opt.dishFamilyEn || 'Saved',
              tags: Array.isArray(opt.tags) ? opt.tags : (saved.tags || []),
              reasonZh: opt.reasonZh || '',
              reasonEn: opt.reasonEn || '',
              score: opt.score || 90
            }
          });
        }
      } else if (opt.kind === 'generic') {
        if (!usedIds.has('generic')) {
          usedIds.add('generic');
          items.push({
            kind: 'generic',
            chefAdvice,
            aiMeta: {
              badgeZh: opt.badgeZh || '手頭食材度身配搭',
              badgeEn: opt.badgeEn || 'Tailored Pantry Recipe',
              dishFamilyZh: opt.dishFamilyZh || '家常小炒',
              dishFamilyEn: opt.dishFamilyEn || 'Home-style',
              tags: Array.isArray(opt.tags) ? opt.tags : ['homestyle'],
              reasonZh: opt.reasonZh || '',
              reasonEn: opt.reasonEn || '',
              score: opt.score || 82
            }
          });
        }
      }
    });

    if (result.choice === 'library' && result.recipeId && !usedIds.has(result.recipeId)) {
      const candidate = (rankedCandidates || []).find((c) => c.record && c.record.id === result.recipeId)
        || ((libraryData && libraryData.recipes) || []).find((r) => r.id === result.recipeId && r._codex_import && r._codex_import.production_visible);
      const record = candidate && candidate.record ? candidate.record : candidate;
      if (record) {
        usedIds.add(record.id);
        items.unshift({
          kind: 'library',
          candidate: candidate.record ? candidate : { record, unusedMain: [], missing: [], score: 95 },
          chefAdvice,
          aiMeta: {
            badgeZh: '✦ AI 推薦首選',
            badgeEn: 'AI Top Pick',
            dishFamilyZh: '',
            dishFamilyEn: '',
            tags: record.tags || [],
            reasonZh: result.reasonZh || '',
            reasonEn: result.reasonEn || '',
            score: 95
          }
        });
      }
    }

    (rankedCandidates || []).slice(0, 3).forEach((cand) => {
      if (cand.record && !usedIds.has(cand.record.id)) {
        usedIds.add(cand.record.id);
        items.push({
          kind: 'library',
          candidate: cand,
          chefAdvice,
          aiMeta: null
        });
      }
    });

    const hasCustomOrGeneric = items.some((i) => i.kind === 'ai_custom' || i.kind === 'generic');
    const hasTypedIngredients = Boolean(formConfig && String(formConfig.ingredients || '').trim());
    if (!hasCustomOrGeneric && (hasTypedIngredients || !items.length)) {
      items.push({ kind: 'generic', chefAdvice, aiMeta: null });
    }

    return {
      success: true,
      analysis: {
        understood: result.understood || {},
        analysisZh: chefAdvice.summaryZh,
        analysisEn: chefAdvice.summaryEn,
        tips: adviceTips,
        reasonZh: result.reasonZh || '',
        reasonEn: result.reasonEn || '',
        missingStillRequired: result.missingStillRequired || [],
        unusedFromUser: result.unusedFromUser || []
      },
      chefAdvice,
      items,
      active: 0,
      provider: aiConfig.provider,
      model: aiConfig.model
    };
  }

  return {
    STORAGE_KEY,
    CLOUDFLARE_WORKER_URL,
    DEFAULT_CONFIG,
    PRESET_MODELS,
    DEFAULT_ENDPOINTS,
    loadConfig,
    saveConfig,
    isConfigured,
    providerDisplayName,
    cleanJsonText,
    buildPrompts,
    callCloudflare,
    callClaude,
    callOpenAI,
    callGemini,
    testConnection,
    toCustomAppRecipe,
    analyzeAndRank
  };
});
