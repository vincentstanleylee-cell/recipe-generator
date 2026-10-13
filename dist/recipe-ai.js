(function (root, factory) {
  const ai = factory();
  if (typeof module === 'object' && module.exports) module.exports = ai;
  else root.RecipeAI = ai;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORAGE_KEY = 'recipe-generator.ai.v1';

  const DEFAULT_CONFIG = {
    provider: 'claude', // 'claude' | 'openai' | 'disabled'
    apiKey: '',
    model: 'claude-sonnet-5.5-max',
    endpoint: 'https://api.anthropic.com',
    enabled: true
  };

  const PRESET_MODELS = {
    claude: [
      { id: 'claude-sonnet-5.5-max', label: 'Claude Sonnet 5.5 Max (claude-sonnet-5.5-max)' },
      { id: 'claude-3-5-sonnet-latest', label: 'Claude 3.5 Sonnet (claude-3-5-sonnet-latest)' },
      { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet (claude-3-7-sonnet-latest)' }
    ],
    openai: [
      { id: 'gpt-4o-mini', label: 'ChatGPT (gpt-4o-mini)' },
      { id: 'gpt-4o', label: 'ChatGPT (gpt-4o)' },
      { id: 'o3-mini', label: 'ChatGPT (o3-mini)' }
    ]
  };

  const DEFAULT_ENDPOINTS = {
    claude: 'https://api.anthropic.com',
    openai: 'https://api.openai.com'
  };

  function getStorage() {
    try {
      if (typeof localStorage !== 'undefined') return localStorage;
    } catch (_) {
      // In private browsing or non-browser environments, return null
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
      return {
        provider: parsed.provider || DEFAULT_CONFIG.provider,
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
        model: typeof parsed.model === 'string' && parsed.model ? parsed.model : DEFAULT_CONFIG.model,
        endpoint: typeof parsed.endpoint === 'string' && parsed.endpoint ? parsed.endpoint : DEFAULT_ENDPOINTS[parsed.provider || 'claude'] || DEFAULT_CONFIG.endpoint,
        enabled: parsed.enabled !== false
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
    if (config.hasServerKey || (config.endpoint && config.endpoint.startsWith('/api'))) return true;
    return typeof config.apiKey === 'string' && config.apiKey.trim().length > 0;
  }

  function cleanJsonText(raw) {
    if (typeof raw !== 'string') return null;
    let text = raw.trim();
    // Strip markdown code fences: ```json ... ``` or ``` ... ```
    if (text.startsWith('```')) {
      const firstNewline = text.indexOf('\n');
      if (firstNewline !== -1) {
        text = text.slice(firstNewline + 1);
      }
      if (text.endsWith('```')) {
        text = text.slice(0, -3);
      }
      text = text.trim();
    }
    try {
      return JSON.parse(text);
    } catch (_) {
      // Fallback: search for first { and last }
      const start = text.indexOf('{');
      const end = text.lastIndexOf('}');
      if (start !== -1 && end !== -1 && end > start) {
        try {
          return JSON.parse(text.slice(start, end + 1));
        } catch (e2) {
          throw new Error('AI returned non-JSON text: ' + text.slice(0, 160));
        }
      }
      throw new Error('Could not parse JSON from AI response: ' + text.slice(0, 160));
    }
  }

  function buildPrompts(formConfig, libraryCandidates, savedRecipes) {
    const systemPrompt = `You are the matching and recommendation brain for "今晚食乜？" (What's for dinner?), a Cantonese-first, English-second culinary app.
Your task is to analyze user pantry ingredients, seasonings, and preferences, and evaluate candidate library recipes and saved recipes across multiple culinary dimensions:
1. Dish Families (e.g. Cantonese 廣東菜, Basil/Sanbei 九層塔·羅勒, Teochew 潮州, Hakka 客家, Cha Chaan Teng 港式茶餐廳, Sichuan 川味, Home-style stir-fry 家常小炒, Asian/Western fusion)
2. Flavor Dimensions (e.g. ginger-scallion, garlic black pepper, sweet-sour, spicy, savory soy, basil aromatic, salt & pepper, umami, teriyaki)
3. Cooking Methods (e.g. stir-fry, steam, braise, roast, pan-fry, soup)
4. Recipe Tags, ingredient synergy, protein/vegetable balance, and cooking time constraints.

You will present ALL viable recipes for the user to choose from, recommending the top pick as the primary choice, while offering diverse and delicious alternatives for the user to pick their favorite dish.

Respond with exactly ONE valid JSON object and nothing else. No markdown fences, no explanatory text outside the JSON.

JSON Structure:
{
  "understood": {
    "ingredients": ["..."],
    "seasonings": ["..."],
    "cuisine": "cantonese",
    "flavor": "ginger-scallion",
    "tools": ["wok"],
    "servings": 2,
    "timeLimit": 40,
    "dietaryNeeds": "",
    "strictPantry": false,
    "notes": ""
  },
  "analysisZh": "一至兩句廣東話總結：分析食材特性、搭配優勢、菜系派系及烹調建議",
  "analysisEn": "1-2 sentences in English summarizing the ingredients analysis, dish families, and culinary recommendation",
  "choice": "library",
  "recipeId": "RC-XXXX",
  "savedId": "",
  "reasonZh": "推薦此首選食譜的廣東話理由",
  "reasonEn": "English rationale for this top pick recipe",
  "missingStillRequired": [],
  "unusedFromUser": [],
  "allOptions": [
    {
      "id": "RC-XXXX",
      "kind": "library",
      "titleZh": "食譜中文名",
      "titleEn": "Recipe English Title",
      "dishFamilyZh": "菜系派系（如：廣東菜 / 九層塔·羅勒 / 家常小炒）",
      "dishFamilyEn": "Dish family (e.g. Cantonese / Basil & Sanbei / Home-style)",
      "badgeZh": "✦ AI 推薦首選",
      "badgeEn": "AI Top Pick",
      "reasonZh": "點解適合用戶的廣東話說明（結合食材、派系與口味）",
      "reasonEn": "English explanation of why this fits",
      "score": 95
    }
  ]
}

Rules:
1. For "library" options, id MUST match an id from the provided LIBRARY CANDIDATES.
2. For "saved" options, id MUST match an id from SAVED RECIPES.
3. If user provided ingredients and neither library nor saved fits perfectly, include a "generic" option with id "generic", kind "generic", titleZh "通用家常食譜", titleEn "Custom Home Recipe", dishFamilyZh "家常小炒", dishFamilyEn "Home-style", badgeZh: "AI 定制", badgeEn: "AI Custom". If user did not provide any ingredients, recommend dishes directly from LIBRARY CANDIDATES without a generic option.
4. Order allOptions by suitability, with the best match first. Include up to 6 viable options for the user to choose from.
5. All text pairs must have authentic Cantonese first (written natural Cantonese style: 你、呢份、冇、唔), followed by natural English.`;

    const formattedCandidates = (libraryCandidates || []).slice(0, 8).map((c) => {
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
        matchedIngredients: c.matched || [],
        missingIngredients: c.missing || []
      };
    });

    const userPrompt = `Choose and rank all viable recipes from the data below.

FORM:
${JSON.stringify(formConfig, null, 2)}

RAW TEXT:
Ingredient box:
${formConfig.ingredients || '(none)'}

Seasoning box:
${formConfig.seasonings || '(none)'}

Dietary Needs:
${formConfig.dietaryNeeds || '(none)'}

LIBRARY CANDIDATES:
${JSON.stringify(formattedCandidates, null, 2)}

SAVED RECIPES:
${JSON.stringify((savedRecipes || []).slice(0, 6).map((r) => ({
  id: r.id,
  titleZh: r.title,
  titleEn: r.titleEn,
  rating: r.rating,
  servings: r.servings,
  flavor: r.flavor,
  tools: r.tools,
  sourceIngredients: r.sourceInput ? r.sourceInput.ingredients : ''
})), null, 2)}

Reply with the one JSON object only.`;

    return { systemPrompt, userPrompt };
  }

  async function callClaude({ apiKey, model, endpoint, systemPrompt, userPrompt, fetchFn }) {
    const fetchImpl = fetchFn || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchImpl) throw new Error('Fetch API is not available.');

    const cleanModel = (model || 'claude-sonnet-5.5-max').trim();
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

    // If custom model claude-sonnet-5.5-max gets 404 model_not_found from Anthropic,
    // automatically fallback to claude-3-5-sonnet-latest so user requests succeed seamlessly.
    if (!res.ok && res.status === 404 && cleanModel === 'claude-sonnet-5.5-max') {
      const errBody = await res.text().catch(() => '');
      if (/model/i.test(errBody)) {
        res = await makeRequest('claude-3-5-sonnet-latest');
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

  async function callOpenAI({ apiKey, model, endpoint, systemPrompt, userPrompt, fetchFn }) {
    const fetchImpl = fetchFn || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchImpl) throw new Error('Fetch API is not available.');

    const cleanModel = (model || 'gpt-4o-mini').trim();
    const base = (endpoint || DEFAULT_ENDPOINTS.openai).replace(/\/+$/, '');
    const url = `${base}/v1/chat/completions`;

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
      let msg = `OpenAI API error (HTTP ${res.status}): ${res.statusText}`;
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
    if (provider === 'claude') {
      const text = (data.content && data.content[0] && data.content[0].text) || '';
      return cleanJsonText(text);
    } else {
      const text = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
      return cleanJsonText(text);
    }
  }

  async function testConnection(config, fetchFn) {
    if (!config || (!config.apiKey && !config.hasServerKey && (!config.endpoint || !config.endpoint.startsWith('/api')))) {
      return { success: false, message: '請輸入 API 金鑰 (API key is required).' };
    }
    const testSys = 'You are a test helper. Reply with JSON: {"status":"ok"}';
    const testUser = 'ping';
    try {
      if (config.endpoint && config.endpoint.startsWith('/api')) {
        await callProxy({
          provider: config.provider,
          model: config.model,
          endpoint: config.endpoint,
          systemPrompt: testSys,
          userPrompt: testUser,
          apiKey: config.apiKey,
          fetchFn
        });
        return { success: true, message: `伺服器代理 (${config.provider === 'claude' ? 'Claude' : 'ChatGPT'}) 連線成功！` };
      } else if (config.provider === 'claude') {
        await callClaude({
          apiKey: config.apiKey,
          model: config.model,
          endpoint: config.endpoint,
          systemPrompt: testSys,
          userPrompt: testUser,
          fetchFn
        });
        return { success: true, message: `Claude API (${config.model || 'Sonnet 5.5 Max'}) 連線成功！` };
      } else if (config.provider === 'openai') {
        await callOpenAI({
          apiKey: config.apiKey,
          model: config.model,
          endpoint: config.endpoint,
          systemPrompt: testSys,
          userPrompt: testUser,
          fetchFn
        });
        return { success: true, message: `ChatGPT API (${config.model || 'gpt-4o-mini'}) 連線成功！` };
      }
      return { success: false, message: 'AI 服務已關閉 (AI is disabled).' };
    } catch (err) {
      return { success: false, message: err.message || '連線失敗 (Connection failed)' };
    }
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

    let result;
    if (aiConfig.endpoint && aiConfig.endpoint.startsWith('/api')) {
      result = await callProxy({
        provider: aiConfig.provider,
        model: aiConfig.model,
        endpoint: aiConfig.endpoint,
        systemPrompt,
        userPrompt,
        apiKey: aiConfig.apiKey,
        fetchFn
      });
    } else if (aiConfig.provider === 'claude') {
      result = await callClaude({
        apiKey: aiConfig.apiKey,
        model: aiConfig.model,
        endpoint: aiConfig.endpoint,
        systemPrompt,
        userPrompt,
        fetchFn
      });
    } else if (aiConfig.provider === 'openai') {
      result = await callOpenAI({
        apiKey: aiConfig.apiKey,
        model: aiConfig.model,
        endpoint: aiConfig.endpoint,
        systemPrompt,
        userPrompt,
        fetchFn
      });
    } else {
      throw new Error('Unsupported AI provider: ' + aiConfig.provider);
    }

    if (!result || typeof result !== 'object') {
      throw new Error('AI returned invalid format.');
    }

    // Build the mapped items for currentOptions
    const allOptions = Array.isArray(result.allOptions) ? result.allOptions : [];
    const items = [];
    const usedIds = new Set();

    // 1. Process options returned by AI
    allOptions.forEach((opt) => {
      if (opt.kind === 'library' && opt.id) {
        const candidate = (rankedCandidates || []).find((c) => c.record && c.record.id === opt.id) ||
          ((libraryData && libraryData.recipes) || []).find((r) => r.id === opt.id);
        const record = candidate && candidate.record ? candidate.record : candidate;
        if (record && !usedIds.has(record.id)) {
          usedIds.add(record.id);
          items.push({
            kind: 'library',
            candidate: candidate.record ? candidate : { record, unusedMain: [], missing: [], score: opt.score || 80 },
            aiMeta: {
              badgeZh: opt.badgeZh || 'AI 推薦',
              badgeEn: opt.badgeEn || 'AI Pick',
              dishFamilyZh: opt.dishFamilyZh || '',
              dishFamilyEn: opt.dishFamilyEn || '',
              tags: Array.isArray(opt.tags) && opt.tags.length ? opt.tags : (record.tags || []),
              reasonZh: opt.reasonZh || '',
              reasonEn: opt.reasonEn || '',
              score: opt.score || 85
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
            aiMeta: {
              badgeZh: opt.badgeZh || 'AI 定制家常',
              badgeEn: opt.badgeEn || 'AI Custom Home Recipe',
              dishFamilyZh: opt.dishFamilyZh || '家常小炒',
              dishFamilyEn: opt.dishFamilyEn || 'Home-style',
              tags: Array.isArray(opt.tags) ? opt.tags : ['homestyle'],
              reasonZh: opt.reasonZh || '',
              reasonEn: opt.reasonEn || '',
              score: opt.score || 80
            }
          });
        }
      }
    });

    // 2. If primary choice was specified but not yet in items, ensure it's added at the top
    if (result.choice === 'library' && result.recipeId && !usedIds.has(result.recipeId)) {
      const candidate = (rankedCandidates || []).find((c) => c.record && c.record.id === result.recipeId) ||
        ((libraryData && libraryData.recipes) || []).find((r) => r.id === result.recipeId);
      const record = candidate && candidate.record ? candidate.record : candidate;
      if (record) {
        usedIds.add(record.id);
        items.unshift({
          kind: 'library',
          candidate: candidate.record ? candidate : { record, unusedMain: [], missing: [], score: 95 },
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

    // 3. Ensure other top ranked candidates are available for user exploration
    (rankedCandidates || []).slice(0, 4).forEach((cand) => {
      if (cand.record && !usedIds.has(cand.record.id)) {
        usedIds.add(cand.record.id);
        items.push({
          kind: 'library',
          candidate: cand,
          aiMeta: null
        });
      }
    });

    // 4. Ensure generic recipe option is always available
    if (!usedIds.has('generic')) {
      items.push({ kind: 'generic', aiMeta: null });
    }

    return {
      success: true,
      analysis: {
        understood: result.understood || {},
        analysisZh: result.analysisZh || '',
        analysisEn: result.analysisEn || '',
        reasonZh: result.reasonZh || '',
        reasonEn: result.reasonEn || '',
        missingStillRequired: result.missingStillRequired || [],
        unusedFromUser: result.unusedFromUser || []
      },
      items,
      active: 0,
      provider: aiConfig.provider,
      model: aiConfig.model
    };
  }

  return {
    STORAGE_KEY,
    DEFAULT_CONFIG,
    PRESET_MODELS,
    DEFAULT_ENDPOINTS,
    loadConfig,
    saveConfig,
    isConfigured,
    cleanJsonText,
    buildPrompts,
    callClaude,
    callOpenAI,
    testConnection,
    analyzeAndRank
  };
});
