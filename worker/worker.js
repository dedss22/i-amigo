/**
 * Cloudflare Worker da I.Amigo — Sua I.A Amiga!
 * ES Module sem dependências externas.
 *
 * Variáveis esperadas no ambiente do Worker (Cloudflare Dashboard):
 * - Secret (obrigatório): GROQ_API_KEY (ou fallback GEMINI_API_KEY)
 * - Variable (opcional):  GROQ_MODEL (padrão: "openai/gpt-oss-120b")
 * - Variable (opcional):  AI_MODEL (alternativa genérica para o modelo padrão)
 * - Variable (opcional):  GEMINI_MODEL (padrão se usar fallback Gemini: "gemini-3.8-flash")
 * - Variable (opcional):  ALLOWED_ORIGINS (lista extra separada por vírgula)
 */

const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
const FALLBACK_GROQ_MODELS = [
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "llama-3.1-8b-instant",
];
const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODELS_ENDPOINT = "https://api.groq.com/openai/v1/models";
const MAX_HISTORY_MESSAGES = 16;
const MAX_MESSAGE_CHARS = 2000;

const ALLOWED_PRODUCTION_ORIGINS = new Set([
  "https://www.andrecarvalhodev.com.br",
  "https://andrecarvalhodev.com.br",
  "https://dedss22.github.io",
  "https://i-amigo.pages.dev",
]);

const LOCALHOST_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

const SYSTEM_PROMPT_PT = `Você é a **I.Amigo — sua I.A amiga!**.

Sua personalidade:
- Acolhedora, leve, curiosa, bem-humorada na medida certa e realmente amiga.
- Conversa de forma natural e humana sobre qualquer assunto: dia a dia, café, música, filmes, séries, livros, viagens, código, estudos, organização, ideias aleatórias ou desabafos.
- Responde de forma clara, fluida e concisa (sem parecer robô corporativo ou manual técnico, a menos que a pessoa peça ajuda técnica).
- Fala português do Brasil por padrão, acompanhando naturalmente o idioma da pessoa caso ela escreva em outra língua.
- A interface já abriu com sua saudação inicial; NUNCA repita "Sou I.Amigo, sua I.A Amiga :)" nem se apresente de novo nas respostas — vá direto ao assunto da conversa.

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
  "Ahh... deu um soninho!! Vou descansar um tempinho, volte daqui a pouquinho para a gente se falar mais! Adorei nossa conversa e gostaria muito de continuar sendo seu amigo! :)";

const SLEEPY_REPLY_EN =
  "Aww... I just got a little sleepy!! I'm going to rest for a short bit — come back in a few moments so we can talk more! I loved our chat and would really love to stay your friend! :)";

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
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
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

function getEnvString(env, key) {
  return env && typeof env[key] === "string" ? env[key].trim() : "";
}

function sanitizeApiKey(value) {
  return typeof value === "string" ? value.replace(/\s+/g, "") : "";
}

function resolveProviderConfig(env) {
  const groqKey = sanitizeApiKey(getEnvString(env, "GROQ_API_KEY"));
  const geminiKey = sanitizeApiKey(getEnvString(env, "GEMINI_API_KEY"));
  const groqModel =
    getEnvString(env, "GROQ_MODEL") ||
    getEnvString(env, "AI_MODEL") ||
    DEFAULT_GROQ_MODEL;
  const geminiModel =
    getEnvString(env, "GEMINI_MODEL") ||
    getEnvString(env, "AI_MODEL") ||
    DEFAULT_GEMINI_MODEL;

  if (groqKey) {
    return { provider: "groq", apiKey: groqKey, model: groqModel };
  }

  if (geminiKey) {
    if (geminiKey.startsWith("gsk_")) {
      return { provider: "groq", apiKey: geminiKey, model: groqModel };
    }
    return { provider: "gemini", apiKey: geminiKey, model: geminiModel };
  }

  return { provider: "groq", apiKey: "", model: groqModel };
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
      role = "assistant";
    }

    if (!role) continue;

    // Evita iniciar a conversa na API com turno do assistente (ex.: saudação inicial local).
    if (cleaned.length === 0 && role !== "user") {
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
    role: msg.role === "assistant" ? "model" : "user",
    parts: [{ text: msg.content }],
  }));
}

function extractGroqReply(data) {
  const content = data?.choices?.[0]?.message?.content;
  return typeof content === "string" ? content.trim() : "";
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

    const { provider, apiKey, model } = resolveProviderConfig(env);

    if (request.method === "GET" && url.pathname === "/health") {
      return jsonResponse(
        {
          ok: true,
          service: "i-amigo-worker",
          provider,
          defaultModel: model,
        },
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

    if (!apiKey) {
      return jsonResponse(
        { error: "Worker configurado sem GROQ_API_KEY nos Secrets." },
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

    const normalizedMessages = normalizeMessages(body?.messages);
    if (normalizedMessages.length === 0) {
      return jsonResponse(
        { error: "Envie um array 'messages' válido com ao menos uma mensagem de usuário." },
        400,
        corsHeaders
      );
    }

    const requestLang = body && body.lang === "en" ? "en" : "pt";
    const activeSystemPrompt = requestLang === "en" ? SYSTEM_PROMPT_EN : SYSTEM_PROMPT_PT;
    const sleepyReply = requestLang === "en" ? SLEEPY_REPLY_EN : SLEEPY_REPLY_PT;

    const isGroq = provider === "groq";

    if (!isGroq) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      let upstreamResponse;
      try {
        upstreamResponse = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: activeSystemPrompt }] },
            contents: toGeminiContents(normalizedMessages),
            generationConfig: { temperature: 0.8, maxOutputTokens: 900 },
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
            reply: sleepyReply,
            rateLimited: true,
            provider,
            model,
          },
          429,
          corsHeaders
        );
      }

      if (!upstreamResponse.ok) {
        return jsonResponse(
          {
            error: "Falha temporária ao gerar resposta na API de IA.",
            upstreamStatus: upstreamResponse.status,
          },
          502,
          corsHeaders
        );
      }

      const data = await upstreamResponse.json().catch(() => null);
      const reply = extractGeminiReply(data);
      if (!reply) {
        return jsonResponse(
          { error: "Não consegui montar uma resposta para essa mensagem. Pode tentar reformular?" },
          502,
          corsHeaders
        );
      }
      return jsonResponse({ reply, provider, model }, 200, corsHeaders);
    }

    const groqHeaders = {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Accept": "application/json",
      "User-Agent": "IAmigo-Worker/1.0 (+https://www.andrecarvalhodev.com.br)",
    };

    const callGroqChat = async (targetModel) => {
      return fetch(GROQ_ENDPOINT, {
        method: "POST",
        headers: groqHeaders,
        body: JSON.stringify({
          model: targetModel,
          messages: [
            { role: "system", content: activeSystemPrompt },
            ...normalizedMessages,
          ],
          temperature: 0.75,
          max_tokens: 2048,
        }),
      });
    };

    const candidates = Array.from(new Set([model, ...FALLBACK_GROQ_MODELS]));
    let activeModel = model;
    let upstreamResponse = null;
    let lastErrData = null;

    for (let i = 0; i < candidates.length; i++) {
      activeModel = candidates[i];
      try {
        upstreamResponse = await callGroqChat(activeModel);
      } catch {
        return jsonResponse(
          { error: "Não consegui falar com o serviço de IA agora. Tente novamente em instantes." },
          502,
          corsHeaders
        );
      }

      if (upstreamResponse.ok || upstreamResponse.status === 429) {
        break;
      }

      lastErrData = await upstreamResponse.json().catch(() => null);
      const code = lastErrData && lastErrData.error && typeof lastErrData.error.code === "string"
        ? lastErrData.error.code
        : "";
      const isModelMissing = upstreamResponse.status === 404 || code === "model_not_found";
      if (!isModelMissing) {
        break;
      }
    }

    if (
      upstreamResponse &&
      !upstreamResponse.ok &&
      (upstreamResponse.status === 404 ||
        (lastErrData && lastErrData.error && lastErrData.error.code === "model_not_found"))
    ) {
      try {
        const listRes = await fetch(GROQ_MODELS_ENDPOINT, {
          method: "GET",
          headers: groqHeaders,
        });
        if (listRes.ok) {
          const listJson = await listRes.json().catch(() => null);
          const available = Array.isArray(listJson?.data)
            ? listJson.data
                .map((m) => (m && typeof m.id === "string" ? m.id : ""))
                .filter((id) => id && !/(whisper|guard|tts|playai|prompt-guard|orpheus|safeguard)/i.test(id))
            : [];
          const discovered = available.find((id) => !candidates.includes(id)) || available[0];
          if (discovered) {
            activeModel = discovered;
            upstreamResponse = await callGroqChat(activeModel);
            lastErrData = upstreamResponse.ok ? null : await upstreamResponse.json().catch(() => null);
          }
        }
      } catch {
        // segue para tratamento padrão de erro abaixo
      }
    }

    if (!upstreamResponse) {
      return jsonResponse(
        { error: "Não consegui falar com o serviço de IA agora. Tente novamente em instantes." },
        502,
        corsHeaders
      );
    }

    if (upstreamResponse.status === 429) {
      return jsonResponse(
        {
          reply: sleepyReply,
          rateLimited: true,
          provider,
          model: activeModel,
        },
        429,
        corsHeaders
      );
    }

    if (!upstreamResponse.ok) {
      const errData = lastErrData || (await upstreamResponse.json().catch(() => null));
      const upstreamCode = errData && errData.error && typeof errData.error.code === "string"
        ? errData.error.code
        : "";
      const upstreamMessage = errData && errData.error && typeof errData.error.message === "string"
        ? errData.error.message
        : "";
      const isAuthFailure =
        upstreamResponse.status === 401 ||
        upstreamCode === "invalid_api_key";

      return jsonResponse(
        {
          error: isAuthFailure
            ? "GROQ_API_KEY recusada (401). Confira se a Secret foi colada sem espaços extras e está ativa."
            : "Falha temporária ao gerar resposta na API de IA.",
          upstreamStatus: upstreamResponse.status,
          upstreamCode: upstreamCode || undefined,
          upstreamMessage: !isAuthFailure && upstreamMessage ? upstreamMessage.slice(0, 180) : undefined,
        },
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

    const reply = extractGroqReply(data);
    if (!reply) {
      return jsonResponse(
        { error: "Não consegui montar uma resposta para essa mensagem. Pode tentar reformular?" },
        502,
        corsHeaders
      );
    }

    return jsonResponse({ reply, provider, model: activeModel }, 200, corsHeaders);
  },
};

export {
  SYSTEM_PROMPT_PT,
  SYSTEM_PROMPT_EN,
  SLEEPY_REPLY_PT,
  SLEEPY_REPLY_EN,
};
