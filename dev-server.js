/**
 * Servidor local de desenvolvimento da I.Amigo (Node.js puro, zero dependências).
 *
 * - Carrega variáveis de `.env` e `.dev.vars` (se existirem na raiz, sem falhar).
 * - Serve `index.html` e `src/*` em http://localhost:4321 (bloqueando arquivos sensíveis com 404).
 * - Injeta `window.IAMIGO_LOCAL_PROXY` apenas em memória ao servir `/src/config.js`.
 * - Expõe `GET /api/health` e `POST /api/chat` com a mesma persona de `worker/worker.js`.
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const DEFAULT_PORT = 4321;
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_MODEL = 'gemini-3.8-flash';
const MAX_HISTORY_MESSAGES = 16;
const MAX_MESSAGE_CHARS = 2000;
const MAX_BODY_BYTES = 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 25000;

const SYSTEM_PROMPT = `Você é a **I.Amigo — sua I.A amiga!**.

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
  const val = env && typeof env[key] === 'string' ? env[key].trim() : '';
  return val;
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
      role = 'model';
    }

    if (!role) continue;

    // Evita iniciar a conversa na API do Gemini com turno "model" (ex.: saudação inicial local).
    if (cleaned.length === 0 && role !== 'user') {
      continue;
    }

    const previous = cleaned[cleaned.length - 1];
    if (previous && previous.role === role) {
      previous.parts[0].text = `${previous.parts[0].text}\n\n${trimmed}`.slice(0, MAX_MESSAGE_CHARS);
    } else {
      cleaned.push({
        role,
        parts: [{ text: trimmed }],
      });
    }
  }

  return cleaned;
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

  return null;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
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

function resolveRequestedModel(bodyModel, env) {
  if (typeof bodyModel === 'string') {
    const trimmed = bodyModel.trim();
    if (trimmed && /^[A-Za-z0-9._-]{2,80}$/.test(trimmed)) {
      return trimmed;
    }
  }
  return getEnvValue(env, 'GEMINI_MODEL') || DEFAULT_MODEL;
}

function getHeaderKey(headers) {
  if (!headers) return '';
  const raw = headers['x-local-gemini-key'];
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0].trim();
  return '';
}

async function handleChatRequest(req, res, { env, fetchImpl }) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    if (err && err.statusCode === 413) {
      sendJson(res, 413, { error: 'Corpo da requisição excede o limite permitido.' });
      return;
    }
    sendJson(res, 400, { error: 'JSON inválido no corpo da requisição.' });
    return;
  }

  const contents = normalizeMessages(body && body.messages);
  if (contents.length === 0) {
    sendJson(res, 400, {
      error: "Envie um array 'messages' válido com ao menos uma mensagem de usuário.",
    });
    return;
  }

  const apiKey = getHeaderKey(req.headers) || getEnvValue(env, 'GEMINI_API_KEY');
  if (!apiKey) {
    sendJson(res, 503, {
      error: 'Nenhuma GEMINI_API_KEY configurada. Adicione no .env ou informe sua chave na aba Localhost.',
    });
    return;
  }

  const model = resolveRequestedModel(body && body.model, env);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  let upstreamResponse;
  try {
    upstreamResponse = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: SYSTEM_PROMPT }],
        },
        contents,
        generationConfig: {
          temperature: 0.8,
          maxOutputTokens: 700,
        },
      }),
      signal: controller.signal,
    });
  } catch {
    clearTimeout(timeoutId);
    sendJson(res, 502, {
      error: 'Não consegui falar com o serviço de IA agora. Tente novamente em instantes.',
    });
    return;
  }

  clearTimeout(timeoutId);

  if (upstreamResponse.status === 429) {
    sendJson(res, 429, {
      reply: 'Ops! Muita gente batendo papo comigo ao mesmo tempo no plano gratuito agora. Tenta de novo em alguns segundinhos?',
      rateLimited: true,
      model,
    });
    return;
  }

  if (!upstreamResponse.ok) {
    const errPayload = await upstreamResponse.json().catch(() => null);
    const upstreamMsg = errPayload && errPayload.error && typeof errPayload.error.message === 'string'
      ? errPayload.error.message
      : '';
    const isAuthError = upstreamResponse.status === 401
      || upstreamResponse.status === 403
      || /api key/i.test(upstreamMsg);

    sendJson(res, isAuthError ? 401 : 502, {
      error: isAuthError
        ? 'API Key do Gemini inválida ou sem permissão para este modelo.'
        : 'Falha temporária ao gerar resposta na API de IA.',
      model,
    });
    return;
  }

  let data;
  try {
    data = await upstreamResponse.json();
  } catch {
    sendJson(res, 502, { error: 'Resposta inesperada recebida da API de IA.' });
    return;
  }

  const reply = extractGeminiReply(data);
  if (!reply) {
    sendJson(res, 502, {
      error: 'Não consegui montar uma resposta para essa mensagem. Pode tentar reformular?',
    });
    return;
  }

  sendJson(res, 200, { reply, model });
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
        const hasEnvKey = Boolean(getEnvValue(env, 'GEMINI_API_KEY'));
        const injection = `\n;window.IAMIGO_LOCAL_PROXY = { enabled: true, url: "/api/chat", hasEnvKey: ${hasEnvKey} };\n`;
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

    if (req.method === 'GET' && pathname === '/api/health') {
      const envKey = getEnvValue(env, 'GEMINI_API_KEY');
      const model = getEnvValue(env, 'GEMINI_MODEL') || DEFAULT_MODEL;
      sendJson(res, 200, {
        ok: true,
        mode: 'localhost',
        hasEnvKey: Boolean(envKey),
        model,
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/chat') {
      await handleChatRequest(req, res, { env, fetchImpl });
      return;
    }

    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { error: 'Rota de API não encontrada.' });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendText(res, 405, 'Method Not Allowed');
      return;
    }

    handleStaticRequest(req, res, pathname, { rootDir, env });
  });
}

function startServer(options = {}) {
  const rootDir = options.rootDir || __dirname;
  const env = options.env || process.env;
  const { loadedFiles } = loadEnvFiles(rootDir, env);

  const requestedPort = options.port !== undefined
    ? Number(options.port)
    : (Number(getEnvValue(env, 'PORT')) || DEFAULT_PORT);
  const host = options.host || DEFAULT_HOST;

  const server = createAppServer({
    rootDir,
    env,
    fetchImpl: options.fetchImpl,
    loadEnv: false,
  });

  server.listen(requestedPort, host, () => {
    const addr = server.address();
    const activePort = typeof addr === 'object' && addr ? addr.port : requestedPort;
    const hasEnvKey = Boolean(getEnvValue(env, 'GEMINI_API_KEY'));
    const model = getEnvValue(env, 'GEMINI_MODEL') || DEFAULT_MODEL;

    if (!options.silent) {
      console.log('');
      console.log('===============================================');
      console.log('  I.Amigo — Servidor Localhost Iniciado!');
      console.log('===============================================');
      console.log(`  URL:        http://localhost:${activePort}`);
      console.log(`  Modelo:     ${model}`);
      console.log(`  Env files:  ${loadedFiles.length ? loadedFiles.join(', ') : 'nenhum (usando interface localhost)'}`);
      console.log(`  GEMINI_API_KEY (.env): ${hasEnvKey ? 'configurada' : 'não definida (cole na aba Localhost ou no .env)'}`);
      console.log('  Pressione Ctrl+C para encerrar.');
      console.log('');
    }
  });

  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = {
  DEFAULT_PORT,
  DEFAULT_MODEL,
  SYSTEM_PROMPT,
  parseEnvContent,
  loadEnvFiles,
  normalizeMessages,
  extractGeminiReply,
  isSensitivePath,
  resolveStaticFile,
  createAppServer,
  startServer,
};
