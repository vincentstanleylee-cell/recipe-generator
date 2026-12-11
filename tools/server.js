'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const envFile = path.join(rootDir, '.env');
const CLOUDFLARE_WORKER_URL = 'https://tonight-recipe-ai.vincent-stanley-lee.workers.dev';

function readEnv() {
  const env = {};
  if (fs.existsSync(envFile)) {
    try {
      const content = fs.readFileSync(envFile, 'utf8');
      content.split(/\r?\n/).forEach((line) => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) return;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx !== -1) {
          const key = trimmed.slice(0, eqIdx).trim();
          const val = trimmed.slice(eqIdx + 1).trim();
          env[key] = val;
        }
      });
    } catch (_) {
      // Ignore reading error
    }
  }
  return env;
}

const env = readEnv();
const anthropicKey = process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY || env.ANTHROPIC_API_KEY || env.CLAUDE_API_KEY || env.RECIPE_AI_API_KEY || '';
const openaiKey = process.env.OPENAI_API_KEY || env.OPENAI_API_KEY || '';
const geminiKey = process.env.GEMINI_API_KEY || env.GEMINI_API_KEY || '';
const grokKey = process.env.XAI_API_KEY || process.env.GROK_API_KEY || env.XAI_API_KEY || env.GROK_API_KEY || '';

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-api-key');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;

  if (pathname === '/api/health') {
    const defaultProvider = anthropicKey
      ? 'claude'
      : openaiKey
        ? 'openai'
        : geminiKey
          ? 'gemini'
          : grokKey
            ? 'grok'
            : 'cloudflare';
    const defaultModel = defaultProvider === 'claude'
      ? 'claude-sonnet-4-5'
      : defaultProvider === 'openai'
        ? 'gpt-4.1-mini'
        : defaultProvider === 'gemini'
          ? 'gemini-2.5-flash'
          : defaultProvider === 'grok'
            ? 'grok-3-mini'
            : '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'ok',
      hasServerKey: Boolean(anthropicKey || openaiKey || geminiKey || grokKey),
      hasCloudflareChef: true,
      hasAnthropicKey: Boolean(anthropicKey),
      hasOpenaiKey: Boolean(openaiKey),
      hasGeminiKey: Boolean(geminiKey),
      hasGrokKey: Boolean(grokKey),
      defaultProvider,
      defaultModel
    }));
    return;
  }

  if (pathname === '/api/ai' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const provider = payload.provider || 'cloudflare';

        if (provider === 'cloudflare') {
          const cfRes = await fetch(`${CLOUDFLARE_WORKER_URL}/api/ai`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              provider: 'cloudflare',
              model: payload.model || '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
              temperature: payload.temperature ?? 0.1,
              max_tokens: payload.max_tokens || 3400,
              system: payload.system || '',
              messages: payload.messages || []
            })
          });
          const data = await cfRes.json();
          res.writeHead(cfRes.status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(data));
          return;
        }

        const key = payload.apiKey
          || (provider === 'claude' ? anthropicKey
            : provider === 'openai' ? openaiKey
              : provider === 'gemini' ? geminiKey
                : provider === 'grok' ? grokKey : '');

        if (!key) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'No API key provided on client or server.' } }));
          return;
        }

        if (provider === 'claude') {
          const requestedModel = payload.model || 'claude-sonnet-4-5';
          const candidateModels = [requestedModel, 'claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest']
            .filter((m, idx, arr) => arr.indexOf(m) === idx);
          let apiRes = null;
          for (const targetModel of candidateModels) {
            apiRes = await fetch('https://api.anthropic.com/v1/messages', {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                'x-api-key': key,
                'anthropic-version': '2023-06-01'
              },
              body: JSON.stringify({
                model: targetModel,
                max_tokens: payload.max_tokens || 4096,
                temperature: payload.temperature ?? 0,
                system: payload.system || '',
                messages: payload.messages || []
              })
            });
            if (apiRes.ok || apiRes.status !== 404) break;
          }
          const data = await apiRes.json();
          res.writeHead(apiRes.status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(data));
        } else if (provider === 'openai' || provider === 'grok') {
          const baseUrl = provider === 'grok' ? 'https://api.x.ai/v1/chat/completions' : 'https://api.openai.com/v1/chat/completions';
          const model = payload.model || (provider === 'grok' ? 'grok-3-mini' : 'gpt-4.1-mini');
          const messages = [];
          if (payload.system) messages.push({ role: 'system', content: payload.system });
          if (Array.isArray(payload.messages)) messages.push(...payload.messages);

          const apiRes = await fetch(baseUrl, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${key}`
            },
            body: JSON.stringify({
              model,
              temperature: payload.temperature ?? 0,
              response_format: { type: 'json_object' },
              messages
            })
          });
          const data = await apiRes.json();
          res.writeHead(apiRes.status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(data));
        } else if (provider === 'gemini') {
          const cleanModel = (payload.model || 'gemini-2.5-flash').replace(/^models\//, '');
          const userContent = (payload.messages || []).map((m) => m.content).join('\n');
          const apiRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(key)}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: payload.system ? { parts: [{ text: payload.system }] } : undefined,
              contents: [{ role: 'user', parts: [{ text: userContent }] }],
              generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
            })
          });
          const data = await apiRes.json();
          const text = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text) || '';
          res.writeHead(apiRes.status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ...data, text }));
        } else {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: `Unknown provider: ${provider}` } }));
        }
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: err.message } }));
      }
    });
    return;
  }

  let relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let filePath = path.join(distDir, relPath);

  if (!filePath.startsWith(distDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath).toLowerCase();
    const contentType = mimeTypes[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  }
});

const PORT = parseInt(process.env.PORT, 10) || 3000;
server.listen(PORT, () => {
  console.log(`Recipe Generator server running at http://localhost:${PORT}`);
  console.log(`Built-in Cloud AI Chef (Cloudflare Workers AI): ready (${CLOUDFLARE_WORKER_URL})`);
  console.log(`Optional .env keys — Claude: ${Boolean(anthropicKey)}, OpenAI: ${Boolean(openaiKey)}, Gemini: ${Boolean(geminiKey)}, Grok: ${Boolean(grokKey)}`);
});
