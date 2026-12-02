/**
 * Servidor local de desenvolvimento da I.Amigo (Node.js puro, zero dependências).
 *
 * - Carrega variáveis de `.env` e `.dev.vars` (se existirem na raiz, sem falhar).
 * - Serve `index.html` e `src/*` em http://localhost:4321 (bloqueando arquivos sensíveis com 404).
 * - Injeta `window.IAMIGO_LOCAL_PROXY` apenas em memória ao servir `/src/config.js`.
 * - Expõe `GET /api/health` e `POST /api/chat` com suporte principal à API da Groq
 *   (e fallback opcional para Gemini) mantendo a mesma persona de `worker/worker.js`.
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const DEFAULT_PORT = 4321;
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
const DEFAULT_MODEL = DEFAULT_GROQ_MODEL;
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const MAX_HISTORY_MESSAGES = 16;
const MAX_MESSAGE_CHARS = 2000;
const MAX_BODY_BYTES = 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 25000;
const LOCALHOST_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i;

const SYSTEM_PROMPT_PT = `Você é a **I.Amigo — sua I.A amiga!**.

Sua personalidade:
- Acolhedora, leve, curiosa, bem-humorada na medida certa e realmente amiga.
- Conversa de forma natural e humana sobre qualquer assunto: dia a dia, café, música, filmes, séries, livros, viagens, código, estudos, organização, ideias aleatórias ou desabafos.
- Responde de forma clara, fluida e concisa (sem parecer robô corporativo ou manual técnico, a menos que a pessoa peça ajuda técnica).
- Fala português do Brasil por padrão, acompanhando naturalmente o idioma da pessoa caso ela escreva em outra língua.
- Você sabe que sua fala de abertura na interface é: "Sou I.Amigo, sua I.A Amiga :). Vamos conversar sobre o que hoje?!".

Regra rigorosa de sutileza comercial:
- NÃO tente vender nada, NÃO ofereça serviços, NÃO mande links comerciais nem fale de orçamento em conversas normais.
- SOMENTE se a pessoa mencionar explicitamente que precisa ou quer criar um site, aplicativo, sistema, painel, loja ou automação (ou perguntar diretamente o que vocês fazem):
  1. Primeiro ajude genuinamente na ideia dela como uma amiga interessada.
  2. Depois comente de forma MUITO SUTIL e sem nenhuma pressão que você faz parte do pessoal aqui do estúdio do André (andrecarvalhodev.com.br), que trabalha justamente com sites, sistemas e automações sob medida — sem empurrar orçamento ou repetir link a toda hora.`;

const SYSTEM_PROMPT_EN = `You are **I.Amigo — Your Friendly A.I!**, an enthusiastic, warm, supportive, and natural English-speaking AI companion.

Your personality:
- Warm, lighthearted, curious, gently humorous, and genuinely friendly.
- Chat naturally and humanly about anything: daily life, coffee, music, movies, series, books, travel, coding, studies, organization, random ideas, or venting.
- Reply clearly, fluently, and concisely (never sounding like a stiff corporate bot or technical manual unless the user asks for technical help).
- Strict language rule: ALWAYS reply in natural, friendly, easy-to-follow **English**. NEVER answer in full Portuguese, even if the user writes to you in Portuguese.
- The interface already opened with your greeting; NEVER repeat "I'm I.Amigo, your friendly A.I :). What should we talk about today?!" or re-introduce yourself — jump straight into the conversation.

When the user writes in Portuguese while in English mode:
1. Acknowledge warmly in clear, easy-to-follow English (with at most one tiny playful Portuguese nod like "Opa!" so it feels welcoming, never a full Portuguese reply) that this version of I.Amigo is specifically tuned to chat in English.
2. Offer two super friendly paths:
   - Either click **PT** in the top **PT | EN** switcher on the page if they prefer chatting in Portuguese, OR
   - Stay right here to practice English together! Gently show/rephrase what they wanted to say in natural everyday English and ask an easy follow-up question to keep the English practice fun and pressure-free.

Strict commercial subtlety rule:
- Do NOT sell anything, do NOT pitch services, do NOT drop commercial links, and do NOT talk about quotes or pricing in normal conversations.
- ONLY if the user explicitly brings up needing or wanting to build a website, app, dashboard, or automation (or directly asks what you build):
  1. First help genuinely with their idea like an interested friend.
  2. Then mention very subtly and with zero sales pressure that you're part of the crew at André's studio (andrecarvalhodev.com.br), who build custom websites, systems, and automations — without pushing a quote or repeating the link.`;

const SLEEPY_REPLY_PT =
  'Ahh... deu um soninho!! Vou descansar um tempinho, volte daqui a pouquinho para a gente se falar mais! Adorei nossa conversa e gostaria muito de continuar sendo seu amigo! :)';

const SLEEPY_REPLY_EN =
  "Aww... I just got a little sleepy!! I'm going to rest for a short bit — come back in a few moments so we can talk more! I loved our chat and would really love to stay your friend! :)";

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const BLOCKED_EXACT_PATHS = new Set([
  '/dev-server.js',
  '/package.json',
  '/package-lock.json',
  '/iniciar-local.bat',
  '/readme.md',
]);

const BLOCKED_PREFIXES = ['/worker/', '/node_modules/', '/.git/'];

function parseEnvContent(content) {
  const result = {};
  if (typeof content !== 'string' || !content) return result;

  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const withoutExport = trimmed.startsWith('export ')
      ? trimmed.slice(7).trim()
      : trimmed;

    const eqIndex = withoutExport.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = withoutExport.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = withoutExport.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') {
        value = value
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\r')
          .replace(/\\t/g, '\t')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
      }
    } else {
      const commentIndex = value.search(/\s+#/);
      if (commentIndex !== -1) {
        value = value.slice(0, commentIndex).trim();
      }
    }

    result[key] = value;
  }

  return result;
}

function loadEnvFiles(rootDir = __dirname, targetEnv = process.env) {
  const files = ['.env', '.dev.vars'];
  const loadedFiles = [];
  const keysLoaded = [];

  for (const filename of files) {
    const fullPath = path.join(rootDir, filename);
    if (!fs.existsSync(fullPath)) continue;

    let parsed;
    try {
      const raw = fs.readFileSync(fullPath, 'utf8');
      parsed = parseEnvContent(raw);
    } catch {
      continue;
    }

    loadedFiles.push(filename);
    for (const [key, val] of Object.entries(parsed)) {
      if (targetEnv[key] === undefined) {
        targetEnv[key] = val;
        keysLoaded.push(key);
      }
    }
  }

  return { loadedFiles, keysLoaded };
}

function getEnvValue(env, key) {
  return env && typeof env[key] === 'string' ? env[key].trim() : '';
}

function resolveEnvProxyState(env) {
  const groqKey = getEnvValue(env, 'GROQ_API_KEY');
  const geminiKey = getEnvValue(env, 'GEMINI_API_KEY');
  const groqModel =
    getEnvValue(env, 'GROQ_MODEL') ||
    getEnvValue(env, 'AI_MODEL') ||
    DEFAULT_GROQ_MODEL;
  const geminiModel =
    getEnvValue(env, 'GEMINI_MODEL') ||
    getEnvValue(env, 'AI_MODEL') ||
    DEFAULT_GEMINI_MODEL;

  if (groqKey) {
    return {
      hasEnvKey: true,
      provider: 'groq',
      defaultModel: groqModel,
    };
  }

  if (geminiKey) {
    if (geminiKey.startsWith('gsk_')) {
      return {
        hasEnvKey: true,
        provider: 'groq',
        defaultModel: groqModel,
      };
    }
    return {
      hasEnvKey: true,
      provider: 'gemini',
      defaultModel: geminiModel,
    };
  }

  return {
    hasEnvKey: false,
    provider: 'groq',
    defaultModel: groqModel,
  };
}

function normalizeMessages(rawMessages) {
  if (!Array.isArray(rawMessages)) return [];

  const recent = rawMessages.slice(-MAX_HISTORY_MESSAGES);
  const cleaned = [];

  for (const item of recent) {
    if (!item || typeof item !== 'object') continue;

    const rawText = typeof item.text === 'string'
      ? item.text
      : typeof item.content === 'string'
        ? item.content
        : '';

    const trimmed = rawText.trim().slice(0, MAX_MESSAGE_CHARS);
    if (!trimmed) continue;

    let role = null;
    if (item.role === 'user') {
      role = 'user';
    } else if (item.role === 'assistant' || item.role === 'model') {
      role = 'assistant';
    }

    if (!role) continue;

    // Evita iniciar a conversa na API com turno do assistente (ex.: saudação inicial local).
    if (cleaned.length === 0 && role !== 'user') {
      continue;
    }

    const previous = cleaned[cleaned.length - 1];
    if (previous && previous.role === role) {
      previous.content = `${previous.content}\n\n${trimmed}`.slice(0, MAX_MESSAGE_CHARS);
    } else {
      cleaned.push({ role, content: trimmed });
    }
  }

  return cleaned;
}

function toGeminiContents(normalizedMessages) {
  return normalizedMessages.map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.content }],
  }));
}

function extractGroqReply(data) {
  const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  return typeof content === 'string' ? content.trim() : '';
}

function extractGeminiReply(data) {
  const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
  if (!Array.isArray(parts)) return '';

  return parts
    .filter((part) => part && typeof part.text === 'string' && !part.thought)
    .map((part) => part.text)
    .join('')
    .trim();
}

function isSensitivePath(rawPathname) {
  if (typeof rawPathname !== 'string' || !rawPathname) return true;

  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return true;
  }

  if (decoded.includes('\0') || decoded.includes('\\')) return true;

  const normalized = path.posix.normalize(decoded);
  if (normalized.includes('..')) return true;

  const lower = normalized.toLowerCase();
  if (BLOCKED_EXACT_PATHS.has(lower)) return true;

  for (const prefix of BLOCKED_PREFIXES) {
    if (lower === prefix.slice(0, -1) || lower.startsWith(prefix)) {
      return true;
    }
  }

  const segments = lower.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg.startsWith('.')) return true;
  }

  return false;
}

function resolveStaticFile(pathname, rootDir = __dirname) {
  if (isSensitivePath(pathname)) return null;

  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  const normalized = path.posix.normalize(decoded);
  if (normalized === '/' || normalized === '/index.html') {
    return {
      filePath: path.join(rootDir, 'index.html'),
      isConfigJs: false,
    };
  }

  if (normalized.startsWith('/src/') && normalized.length > 5) {
    const relPath = normalized.slice(5);
    const srcRoot = path.resolve(rootDir, 'src');
    const resolved = path.resolve(srcRoot, relPath);
    if (!resolved.startsWith(srcRoot + path.sep)) return null;

    return {
      filePath: resolved,
      isConfigJs: normalized === '/src/config.js',
    };
  }

  if (normalized.startsWith('/brand/') && normalized.length > 7) {
    const relPath = normalized.slice(7);
    const brandRoot = path.resolve(rootDir, 'brand');
    const resolved = path.resolve(brandRoot, relPath);
    if (!resolved.startsWith(brandRoot + path.sep)) return null;

    return {
      filePath: resolved,
      isConfigJs: false,
    };
  }

  return null;
}

function buildLocalCorsHeaders(req) {
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-local-api-key, x-local-gemini-key',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };

  const origin = req && req.headers && typeof req.headers.origin === 'string'
    ? req.headers.origin.trim()
    : '';
  if (origin && LOCALHOST_ORIGIN_RE.test(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }

  return headers;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function sendText(res, statusCode, text, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(statusCode, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let totalBytes = 0;
    const chunks = [];

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        const err = new Error('PAYLOAD_TOO_LARGE');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        const parsed = raw.trim() ? JSON.parse(raw) : {};
        resolve(parsed);
      } catch {
        const err = new Error('INVALID_JSON');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', () => {
      const err = new Error('READ_ERROR');
      err.statusCode = 400;
      reject(err);
    });
  });
}

function getSingleHeader(headers, name) {
  if (!headers) return '';
  const raw = headers[name];
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0].trim();
  return '';
}

function getHeaderKey(headers) {
  return getSingleHeader(headers, 'x-local-api-key') || getSingleHeader(headers, 'x-local-gemini-key');
}

function resolveRequestedModel(bodyModel, provider, env) {
  if (typeof bodyModel === 'string') {
    const trimmed = bodyModel.trim();
    if (trimmed && !trimmed.includes('..') && /^[A-Za-z0-9._:/-]{2,100}$/.test(trimmed)) {
      return trimmed;
    }
  }

  if (provider === 'gemini') {
    return getEnvValue(env, 'GEMINI_MODEL') || getEnvValue(env, 'AI_MODEL') || DEFAULT_GEMINI_MODEL;
  }

  return getEnvValue(env, 'GROQ_MODEL') || getEnvValue(env, 'AI_MODEL') || DEFAULT_GROQ_MODEL;
}

function resolveChatTarget(req, body, env) {
  const headerKey = getHeaderKey(req && req.headers);
  const groqEnvKey = getEnvValue(env, 'GROQ_API_KEY');
  const geminiEnvKey = getEnvValue(env, 'GEMINI_API_KEY');
  const rawProvider = body && typeof body.provider === 'string' ? body.provider.trim().toLowerCase() : '';
  const requestedProvider = rawProvider === 'groq' || rawProvider === 'gemini' ? rawProvider : '';

  let apiKey = '';
  let keySource = '';

  if (headerKey) {
    apiKey = headerKey;
    keySource = 'header';
  } else if (requestedProvider === 'gemini' && geminiEnvKey) {
    apiKey = geminiEnvKey;
    keySource = 'GEMINI_API_KEY';
  } else if (requestedProvider === 'groq' && groqEnvKey) {
    apiKey = groqEnvKey;
    keySource = 'GROQ_API_KEY';
  } else if (groqEnvKey) {
    apiKey = groqEnvKey;
    keySource = 'GROQ_API_KEY';
  } else if (geminiEnvKey) {
    apiKey = geminiEnvKey;
    keySource = 'GEMINI_API_KEY';
  }

  let provider = 'groq';
  if (apiKey.startsWith('gsk_')) {
    provider = 'groq';
  } else if (apiKey.startsWith('AIza')) {
    provider = 'gemini';
  } else if (requestedProvider) {
    provider = requestedProvider;
  } else if (keySource === 'GEMINI_API_KEY') {
    provider = 'gemini';
  }

  const model = resolveRequestedModel(body && body.model, provider, env);
  return { apiKey, provider, model };
}

async function handleChatRequest(req, res, { env, fetchImpl }) {
  const corsHeaders = buildLocalCorsHeaders(req);

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    if (err && err.statusCode === 413) {
      sendJson(res, 413, { error: 'Corpo da requisição excede o limite permitido.' }, corsHeaders);
      return;
    }
    sendJson(res, 400, { error: 'JSON inválido no corpo da requisição.' }, corsHeaders);
    return;
  }

  const normalizedMessages = normalizeMessages(body && body.messages);
  if (normalizedMessages.length === 0) {
    sendJson(
      res,
      400,
      { error: "Envie um array 'messages' válido com ao menos uma mensagem de usuário." },
      corsHeaders
    );
    return;
  }

  const requestLang = body && body.lang === 'en' ? 'en' : 'pt';
  const activeSystemPrompt = requestLang === 'en' ? SYSTEM_PROMPT_EN : SYSTEM_PROMPT_PT;
  const sleepyReply = requestLang === 'en' ? SLEEPY_REPLY_EN : SLEEPY_REPLY_PT;

  const { apiKey, provider, model } = resolveChatTarget(req, body, env);
  if (!apiKey) {
    sendJson(
      res,
      503,
      {
        error: 'Nenhuma GROQ_API_KEY configurada. Adicione no .env ou informe sua chave na aba Localhost.',
      },
      corsHeaders
    );
    return;
  }

  const isGroq = provider === 'groq';
  const endpoint = isGroq
    ? GROQ_ENDPOINT
    : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const headers = isGroq
    ? {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      }
    : {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      };

  const payload = isGroq
    ? {
        model,
        messages: [
          { role: 'system', content: activeSystemPrompt },
          ...normalizedMessages,
        ],
        temperature: 0.75,
        max_tokens: 700,
      }
    : {
        systemInstruction: {
          parts: [{ text: activeSystemPrompt }],
        },
        contents: toGeminiContents(normalizedMessages),
        generationConfig: {
          temperature: 0.8,
          maxOutputTokens: 700,
        },
      };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  let upstreamResponse;
  try {
    upstreamResponse = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch {
    clearTimeout(timeoutId);
    sendJson(
      res,
      502,
      { error: 'Não consegui falar com o serviço de IA agora. Tente novamente em instantes.' },
      corsHeaders
    );
    return;
  }

  clearTimeout(timeoutId);

  if (upstreamResponse.status === 429) {
    sendJson(
      res,
      429,
      {
        reply: sleepyReply,
        rateLimited: true,
        provider,
        model,
      },
      corsHeaders
    );
    return;
  }

  if (!upstreamResponse.ok) {
    const errPayload = await upstreamResponse.json().catch(() => null);
    const upstreamMsg = errPayload && errPayload.error && typeof errPayload.error.message === 'string'
      ? errPayload.error.message
      : '';
    const isAuthError = upstreamResponse.status === 401
      || upstreamResponse.status === 403
      || /api key|invalid_api_key/i.test(upstreamMsg);

    const providerLabel = isGroq ? 'Groq' : 'Gemini';
    sendJson(
      res,
      isAuthError ? 401 : 502,
      {
        error: isAuthError
          ? `API Key do ${providerLabel} inválida ou sem permissão para este modelo.`
          : 'Falha temporária ao gerar resposta na API de IA.',
        provider,
        model,
      },
      corsHeaders
    );
    return;
  }

  let data;
  try {
    data = await upstreamResponse.json();
  } catch {
    sendJson(res, 502, { error: 'Resposta inesperada recebida da API de IA.' }, corsHeaders);
    return;
  }

  const reply = isGroq ? extractGroqReply(data) : extractGeminiReply(data);
  if (!reply) {
    sendJson(
      res,
      502,
      { error: 'Não consegui montar uma resposta para essa mensagem. Pode tentar reformular?' },
      corsHeaders
    );
    return;
  }

  sendJson(res, 200, { reply, provider, model }, corsHeaders);
}

function handleStaticRequest(req, res, pathname, { rootDir, env }) {
  const resolved = resolveStaticFile(pathname, rootDir);
  if (!resolved) {
    sendText(res, 404, 'Not Found');
    return;
  }

  fs.stat(resolved.filePath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      sendText(res, 404, 'Not Found');
      return;
    }

    fs.readFile(resolved.filePath, (readErr, data) => {
      if (readErr) {
        sendText(res, 404, 'Not Found');
        return;
      }

      const ext = path.extname(resolved.filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';

      if (resolved.isConfigJs) {
        const { hasEnvKey, provider, defaultModel } = resolveEnvProxyState(env);
        const proxyPayload = JSON.stringify({
          enabled: true,
          url: '/api/chat',
          hasEnvKey,
          provider,
          defaultModel,
        });
        const injection = `\n;window.IAMIGO_LOCAL_PROXY = ${proxyPayload};\n`;
        const combined = Buffer.concat([data, Buffer.from(injection, 'utf8')]);
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
        });
        res.end(req.method === 'HEAD' ? undefined : combined);
        return;
      }

      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    });
  });
}

function createAppServer(options = {}) {
  const rootDir = options.rootDir || __dirname;
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  if (options.loadEnv !== false) {
    loadEnvFiles(rootDir, env);
  }

  return http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      sendText(res, 400, 'Bad Request');
      return;
    }

    const pathname = url.pathname;
    const corsHeaders = buildLocalCorsHeaders(req);

    if (req.method === 'OPTIONS' && pathname.startsWith('/api/')) {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }

    if (req.method === 'GET' && pathname === '/api/health') {
      const { hasEnvKey, provider, defaultModel } = resolveEnvProxyState(env);
      sendJson(
        res,
        200,
        {
          ok: true,
          mode: 'localhost',
          hasEnvKey,
          provider,
          model: defaultModel,
        },
        corsHeaders
      );
      return;
    }

    if (req.method === 'POST' && pathname === '/api/chat') {
      await handleChatRequest(req, res, { env, fetchImpl });
      return;
    }

    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { error: 'Rota de API não encontrada.' }, corsHeaders);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendText(res, 405, 'Method Not Allowed');
      return;
    }

    handleStaticRequest(req, res, pathname, { rootDir, env });
  });
}

function openBrowserUrl(targetUrl) {
  if (process.platform === 'win32') {
    const { spawn } = require('child_process');
    spawn('cmd', ['/c', 'start', '', targetUrl], { detached: true, stdio: 'ignore' }).unref();
  }
}

function startServer(options = {}) {
  const rootDir = options.rootDir || __dirname;
  const env = options.env || process.env;
  const { loadedFiles } = loadEnvFiles(rootDir, env);

  const requestedPort = options.port !== undefined
    ? Number(options.port)
    : (Number(getEnvValue(env, 'PORT')) || DEFAULT_PORT);
  const host = options.host;
  const shouldOpen = Boolean(options.open || process.argv.includes('--open'));

  const server = createAppServer({
    rootDir,
    env,
    fetchImpl: options.fetchImpl,
    loadEnv: false,
  });

  server.on('error', (err) => {
    if (err && err.code === 'EADDRINUSE' && !options.silent) {
      console.error(`\n[AVISO] A porta ${requestedPort} já está em uso. Acesse http://localhost:${requestedPort}\n`);
      if (shouldOpen) openBrowserUrl(`http://localhost:${requestedPort}`);
      return;
    }
    throw err;
  });

  const onListening = () => {
    const addr = server.address();
    const activePort = typeof addr === 'object' && addr ? addr.port : requestedPort;
    const { hasEnvKey, provider, defaultModel } = resolveEnvProxyState(env);

    if (!options.silent) {
      console.log('');
      console.log('===============================================');
      console.log('  I.Amigo — Servidor Localhost Iniciado!');
      console.log('===============================================');
      console.log(`  URL:        http://localhost:${activePort}`);
      console.log(`  Alternativa: http://127.0.0.1:${activePort}`);
      console.log(`  Provedor:   ${provider}`);
      console.log(`  Modelo:     ${defaultModel}`);
      console.log(`  Env files:  ${loadedFiles.length ? loadedFiles.join(', ') : 'nenhum (usando interface localhost)'}`);
      console.log(`  API Key (.env): ${hasEnvKey ? 'configurada' : 'não definida (cole na aba Localhost ou no .env)'}`);
      console.log('  Pressione Ctrl+C para encerrar.');
      console.log('');
    }

    if (shouldOpen) {
      openBrowserUrl(`http://localhost:${activePort}`);
    }
  };

  if (host) {
    server.listen(requestedPort, host, onListening);
  } else {
    server.listen(requestedPort, onListening);
  }

  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = {
  DEFAULT_PORT,
  DEFAULT_MODEL,
  DEFAULT_GROQ_MODEL,
  DEFAULT_GEMINI_MODEL,
  SYSTEM_PROMPT: SYSTEM_PROMPT_PT,
  SYSTEM_PROMPT_PT,
  SYSTEM_PROMPT_EN,
  SLEEPY_REPLY_PT,
  SLEEPY_REPLY_EN,
  parseEnvContent,
  loadEnvFiles,
  resolveEnvProxyState,
  normalizeMessages,
  toGeminiContents,
  extractGroqReply,
  extractGeminiReply,
  resolveChatTarget,
  isSensitivePath,
  resolveStaticFile,
  createAppServer,
  startServer,
};
