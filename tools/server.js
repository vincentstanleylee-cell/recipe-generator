'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const envFile = path.join(rootDir, '.env');

// Simple .env parser without external dependencies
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
  // CORS headers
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

  // Health / Config API
  if (pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'ok',
      hasServerKey: Boolean(anthropicKey || openaiKey),
      hasAnthropicKey: Boolean(anthropicKey),
      hasOpenaiKey: Boolean(openaiKey),
      defaultProvider: anthropicKey ? 'claude' : openaiKey ? 'openai' : 'claude',
      defaultModel: 'claude-sonnet-5.5-max'
    }));
    return;
  }

  // AI Proxy Endpoint
  if (pathname === '/api/ai' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const provider = payload.provider || 'claude';
        const model = payload.model || (provider === 'claude' ? 'claude-sonnet-5.5-max' : 'gpt-4o-mini');
        const key = payload.apiKey || (provider === 'claude' ? anthropicKey : openaiKey);

        if (!key) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'No API key provided on client or server.' } }));
          return;
        }

        if (provider === 'claude') {
          const anthropicUrl = 'https://api.anthropic.com/v1/messages';
          const apiRes = await fetch(anthropicUrl, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-api-key': key,
              'anthropic-version': '2023-06-01'
            },
            body: JSON.stringify({
              model,
              max_tokens: payload.max_tokens || 4096,
              temperature: payload.temperature ?? 0,
              system: payload.system || '',
              messages: payload.messages || []
            })
          });

          const data = await apiRes.json();
          res.writeHead(apiRes.status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(data));
        } else if (provider === 'openai') {
          const openaiUrl = 'https://api.openai.com/v1/chat/completions';
          const apiRes = await fetch(openaiUrl, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${key}`
            },
            body: JSON.stringify({
              model,
              temperature: payload.temperature ?? 0,
              response_format: { type: 'json_object' },
              messages: payload.messages || []
            })
          });

          const data = await apiRes.json();
          res.writeHead(apiRes.status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(data));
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

  // Static file serving from dist/
  let relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let filePath = path.join(distDir, relPath);

  // Prevent directory traversal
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
  console.log(`Claude API (Sonnet 5.5 Max): ${anthropicKey ? 'configured via env' : 'client key supported'}`);
  console.log(`ChatGPT API: ${openaiKey ? 'configured via env' : 'client key supported'}`);
});
