/**
 * Cloudflare Worker da I.Amigo — Sua I.A Amiga!
 * ES Module sem dependências externas.
 *
 * Variáveis esperadas no ambiente do Worker (Cloudflare Dashboard):
 * - Secret (obrigatório): GEMINI_API_KEY
 * - Variable (opcional):  GEMINI_MODEL (padrão: "gemini-3.8-flash")
 * - Variable (opcional):  ALLOWED_ORIGINS (lista extra separada por vírgula)
 */

const DEFAULT_MODEL = "gemini-3.8-flash";
const MAX_HISTORY_MESSAGES = 16;
const MAX_MESSAGE_CHARS = 2000;

const ALLOWED_PRODUCTION_ORIGINS = new Set([
  "https://www.andrecarvalhodev.com.br",
  "https://andrecarvalhodev.com.br",
  "https://dedss22.github.io",
  "https://i-amigo.pages.dev",
]);

const LOCALHOST_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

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

function isOriginAllowed(origin, env) {
  if (!origin) return false;
  if (ALLOWED_PRODUCTION_ORIGINS.has(origin)) return true;
  if (LOCALHOST_ORIGIN_RE.test(origin)) return true;

  if (env && typeof env.ALLOWED_ORIGINS === "string" && env.ALLOWED_ORIGINS.trim()) {
    const extras = env.ALLOWED_ORIGINS.split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (extras.includes(origin)) return true;
  }

  return false;
}

function buildCorsHeaders(origin, isAllowed) {
  const headers = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };

  if (origin && isAllowed) {
    headers["Access-Control-Allow-Origin"] = origin;
  }

  return headers;
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function normalizeMessages(rawMessages) {
  if (!Array.isArray(rawMessages)) return [];

  const recent = rawMessages.slice(-MAX_HISTORY_MESSAGES);
  const cleaned = [];

  for (const item of recent) {
    if (!item || typeof item !== "object") continue;

    const rawText = typeof item.text === "string"
      ? item.text
      : typeof item.content === "string"
        ? item.content
        : "";

    const trimmed = rawText.trim().slice(0, MAX_MESSAGE_CHARS);
    if (!trimmed) continue;

    let role = null;
    if (item.role === "user") {
      role = "user";
    } else if (item.role === "assistant" || item.role === "model") {
      role = "model";
    }

    if (!role) continue;

    // Evita iniciar a conversa na API do Gemini com turno "model" (ex.: saudação inicial local).
    if (cleaned.length === 0 && role !== "user") {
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
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";

  return parts
    .filter((part) => part && typeof part.text === "string" && !part.thought)
    .map((part) => part.text)
    .join("")
    .trim();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const hasOrigin = origin.length > 0;
    const originAllowed = isOriginAllowed(origin, env);
    const corsHeaders = buildCorsHeaders(origin, originAllowed);

    if (request.method === "OPTIONS") {
      if (hasOrigin && !originAllowed) {
        return jsonResponse({ error: "Origem não autorizada." }, 403, { Vary: "Origin" });
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (hasOrigin && !originAllowed) {
      return jsonResponse({ error: "Origem não autorizada." }, 403, { Vary: "Origin" });
    }

    if (request.method === "GET" && url.pathname === "/health") {
      return jsonResponse(
        { ok: true, service: "i-amigo-worker" },
        200,
        hasOrigin ? corsHeaders : {}
      );
    }

    if (request.method !== "POST" || (url.pathname !== "/" && url.pathname !== "/chat")) {
      return jsonResponse(
        { error: "Rota não encontrada. Use GET /health ou POST /chat." },
        404,
        corsHeaders
      );
    }

    const apiKey = typeof env?.GEMINI_API_KEY === "string" ? env.GEMINI_API_KEY.trim() : "";
    if (!apiKey) {
      return jsonResponse(
        { error: "Worker configurado sem GEMINI_API_KEY nos Secrets." },
        503,
        corsHeaders
      );
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "JSON inválido no corpo da requisição." }, 400, corsHeaders);
    }

    const contents = normalizeMessages(body?.messages);
    if (contents.length === 0) {
      return jsonResponse(
        { error: "Envie um array 'messages' válido com ao menos uma mensagem de usuário." },
        400,
        corsHeaders
      );
    }

    const model = (typeof env?.GEMINI_MODEL === "string" && env.GEMINI_MODEL.trim())
      ? env.GEMINI_MODEL.trim()
      : DEFAULT_MODEL;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    let upstreamResponse;
    try {
      upstreamResponse = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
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
      });
    } catch {
      return jsonResponse(
        { error: "Não consegui falar com o serviço de IA agora. Tente novamente em instantes." },
        502,
        corsHeaders
      );
    }

    if (upstreamResponse.status === 429) {
      return jsonResponse(
        {
          reply: "Ops! Muita gente batendo papo comigo ao mesmo tempo no plano gratuito agora. Tenta de novo em alguns segundinhos?",
          rateLimited: true,
          model,
        },
        429,
        corsHeaders
      );
    }

    if (!upstreamResponse.ok) {
      return jsonResponse(
        { error: "Falha temporária ao gerar resposta na API de IA." },
        502,
        corsHeaders
      );
    }

    let data;
    try {
      data = await upstreamResponse.json();
    } catch {
      return jsonResponse(
        { error: "Resposta inesperada recebida da API de IA." },
        502,
        corsHeaders
      );
    }

    const reply = extractGeminiReply(data);
    if (!reply) {
      return jsonResponse(
        { error: "Não consegui montar uma resposta para essa mensagem. Pode tentar reformular?" },
        502,
        corsHeaders
      );
    }

    return jsonResponse({ reply, model }, 200, corsHeaders);
  },
};
