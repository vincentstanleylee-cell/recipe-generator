const DEFAULT_CF_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const FALLBACK_CF_MODELS = [
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  '@cf/qwen/qwen3.8-27b',
  '@cf/google/gemma-4-26b-a4b-it',
  '@cf/meta/llama-4-scout-17b-16e-instruct'
];
const MAX_BODY_BYTES = 65536;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-api-key',
  'Access-Control-Max-Age': '86400'
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS
    }
  });
}

async function readBoundedJson(request) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_BODY_BYTES) {
    throw new Error('Request payload exceeds maximum allowed size (64 KB).');
  }
  if (!request.body) return {};
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new Error('Request payload exceeds maximum allowed size (64 KB).');
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const raw = new TextDecoder('utf-8').decode(merged);
  return raw ? JSON.parse(raw) : {};
}

function extractWorkersAiText(result) {
  if (typeof result === 'string') return result;
  if (!result || typeof result !== 'object') return '';
  if (typeof result.response === 'string') return result.response;
  if (result.response && typeof result.response === 'object') return JSON.stringify(result.response);
  if (Array.isArray(result.choices) && result.choices[0] && result.choices[0].message) {
    const content = result.choices[0].message.content;
    if (typeof content === 'string') return content;
    if (content && typeof content === 'object') return JSON.stringify(content);
  }
  if (typeof result.result === 'string') return result.result;
  return JSON.stringify(result);
}

async function runCloudflareChef(env, requestedModel, systemPrompt, userMessages, temperature, maxTokens) {
  if (!env || !env.AI) {
    throw new Error('Workers AI binding (env.AI) is not configured.');
  }
  const preferred = requestedModel && requestedModel.startsWith('@cf/')
    ? requestedModel
    : DEFAULT_CF_MODEL;
  const candidateModels = [preferred, ...FALLBACK_CF_MODELS.filter((m) => m !== preferred)];

  const messages = [];
  if (systemPrompt) {
    messages.push({ role: 'system', content: String(systemPrompt) });
  }
  for (const msg of (Array.isArray(userMessages) ? userMessages : [])) {
    if (msg && msg.role && msg.content) {
      messages.push({ role: String(msg.role), content: String(msg.content) });
    }
  }

  let lastError = null;
  for (const modelId of candidateModels) {
    try {
      const output = await env.AI.run(modelId, {
        messages,
        temperature: typeof temperature === 'number' ? temperature : 0.1,
        max_tokens: Math.min(4096, Math.max(256, Number(maxTokens) || 3200))
      });
      const text = extractWorkersAiText(output);
      if (text && text.trim()) {
        return { text, model: modelId };
      }
    } catch (err) {
      lastError = err;
      console.error(JSON.stringify({
        message: 'Workers AI model attempt failed',
        model: modelId,
        error: err instanceof Error ? err.message : String(err)
      }));
    }
  }
  throw lastError || new Error('All Cloudflare Workers AI models failed to respond.');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (request.method === 'GET' && url.pathname === '/api/health') {
      return jsonResponse({
        status: 'ok',
        service: 'tonight-recipe-ai',
        hasServerKey: false,
        hasCloudflareChef: true,
        defaultProvider: 'cloudflare',
        defaultModel: DEFAULT_CF_MODEL,
        availableModels: FALLBACK_CF_MODELS
      });
    }

    if (request.method === 'POST' && url.pathname === '/api/ai') {
      const startedAt = Date.now();
      try {
        const payload = await readBoundedJson(request);
        const provider = payload.provider || 'cloudflare';
        const system = typeof payload.system === 'string' ? payload.system : '';
        const messages = Array.isArray(payload.messages) ? payload.messages : [];

        if (provider === 'cloudflare') {
          const { text, model } = await runCloudflareChef(
            env,
            payload.model,
            system,
            messages,
            payload.temperature,
            payload.max_tokens
          );
          console.log(JSON.stringify({
            message: 'AI chef generation succeeded',
            provider: 'cloudflare',
            model,
            durationMs: Date.now() - startedAt
          }));
          return jsonResponse({
            provider: 'cloudflare',
            model,
            text,
            content: [{ type: 'text', text }],
            choices: [{ message: { role: 'assistant', content: text } }]
          });
        }

        return jsonResponse({
          error: { message: 'Use direct provider endpoint or local tools/server.js proxy for user-supplied API keys.' }
        }, 400);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        console.error(JSON.stringify({
          message: 'AI request failed',
          path: url.pathname,
          error: errMsg,
          durationMs: Date.now() - startedAt
        }));
        return jsonResponse({ error: { message: errMsg } }, 500);
      }
    }

    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    return jsonResponse({ error: { message: 'Not Found' } }, 404);
  }
};
