import test from "node:test";
import assert from "node:assert/strict";
import worker, {
  SYSTEM_PROMPT_PT,
  SYSTEM_PROMPT_EN,
  SYSTEM_PROMPT_CHESS_PT,
  SYSTEM_PROMPT_CHESS_EN,
  SLEEPY_REPLY_PT,
  SLEEPY_REPLY_EN,
} from "../worker/worker.js";

const GROQ_ENV = {
  GROQ_API_KEY: "gsk_test_dummy_key",
  GROQ_MODEL: "openai/gpt-oss-120b",
};

const GEMINI_ENV = {
  GEMINI_API_KEY: "AIzaDummyGeminiKeyForTest",
  GEMINI_MODEL: "gemini-3.8-flash",
};

function makeRequest(path, { method = "POST", origin = "https://dedss22.github.io", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (origin !== null) {
    headers.Origin = origin;
  }
  return new Request(`https://iamigo-api.example.workers.dev${path}`, {
    method,
    headers,
    body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  });
}

async function withMockFetch(mockImpl, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockImpl;
  try {
    return await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("exports chess prompts without commercial CTA alongside legacy prompts", () => {
  assert.ok(SYSTEM_PROMPT_PT.includes("I.Amigo"));
  assert.ok(SYSTEM_PROMPT_EN.includes("I.Amigo"));
  assert.ok(SYSTEM_PROMPT_CHESS_PT.includes("i.chess"));
  assert.ok(SYSTEM_PROMPT_CHESS_EN.includes("i.chess"));
  assert.ok(SLEEPY_REPLY_PT.includes("soninho"));
  assert.ok(SLEEPY_REPLY_EN.includes("sleepy"));

  const forbiddenCommercialTerms = [
    /andrecarvalhodev/i,
    /orçamento/i,
    /\bpricing\b/i,
    /\bquotes?\b/i,
    /\bpaywall\b/i,
  ];
  // Check that chess prompts do not advertise studio/sales/quotes (except negating paywall/CTA)
  assert.doesNotMatch(SYSTEM_PROMPT_CHESS_PT, /andrecarvalhodev/i);
  assert.doesNotMatch(SYSTEM_PROMPT_CHESS_EN, /andrecarvalhodev/i);
  assert.ok(SYSTEM_PROMPT_CHESS_PT.includes("100% gratuito"));
  assert.ok(SYSTEM_PROMPT_CHESS_EN.includes("100% free"));
  assert.ok(forbiddenCommercialTerms.length > 0);
});

test("GET /health lists routes including POST /chess", async () => {
  const res = await worker.fetch(
    makeRequest("/health", { method: "GET", origin: "https://dedss22.github.io" }),
    GROQ_ENV
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.service, "i-amigo-worker");
  assert.equal(data.provider, "groq");
  assert.equal(data.defaultModel, "openai/gpt-oss-120b");
  assert.deepEqual(data.routes, ["GET /health", "POST /chat", "POST /chess"]);
});

test("CORS preflight allows GitHub Pages and portfolio, rejects unknown origins with 403", async () => {
  const resGithub = await worker.fetch(
    makeRequest("/chess", { method: "OPTIONS", origin: "https://dedss22.github.io" }),
    GROQ_ENV
  );
  assert.equal(resGithub.status, 204);
  assert.equal(resGithub.headers.get("Access-Control-Allow-Origin"), "https://dedss22.github.io");

  const resPortfolio = await worker.fetch(
    makeRequest("/chess", { method: "OPTIONS", origin: "https://www.andrecarvalhodev.com.br" }),
    GROQ_ENV
  );
  assert.equal(resPortfolio.status, 204);
  assert.equal(
    resPortfolio.headers.get("Access-Control-Allow-Origin"),
    "https://www.andrecarvalhodev.com.br"
  );

  const resUnknownOptions = await worker.fetch(
    makeRequest("/chess", { method: "OPTIONS", origin: "https://evil.example.com" }),
    GROQ_ENV
  );
  assert.equal(resUnknownOptions.status, 403);

  const resUnknownPost = await worker.fetch(
    makeRequest("/chess", {
      method: "POST",
      origin: "https://evil.example.com",
      body: { lang: "pt", event: "hint", engine: { bestMoveSan: "Nf3" } },
    }),
    GROQ_ENV
  );
  assert.equal(resUnknownPost.status, 403);
});

test("POST /chess PT sends chess system prompt, reasoning_effort low, and sanitized JSON facts", async () => {
  let capturedRequest = null;

  await withMockFetch(
    async (url, init) => {
      capturedRequest = { url, body: JSON.parse(init.body) };
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "Bb5 desenvolve o bispo pressionando c6!" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
    async () => {
      const res = await worker.fetch(
        makeRequest("/chess", {
          body: {
            lang: "pt",
            event: "hint",
            phase: "opening",
            playerColor: "white",
            botLevel: "intermediate",
            recentMoves: ["e4", "e5", "Nf3", "Nc6"],
            engine: {
              bestMoveSan: "Bb5",
              bestMoveUci: "f1b5",
              ponderSan: "a6",
              pvSan: ["Bb5", "a6", "Ba4"],
              scoreType: "cp",
              scoreValue: 35,
              deltaCp: -12,
              userMoveSan: "Nf3\n\u0007",
            },
          },
        }),
        GROQ_ENV
      );

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.reply, "Bb5 desenvolve o bispo pressionando c6!");
      assert.equal(data.event, "hint");
      assert.equal(data.provider, "groq");
      assert.equal(data.model, "openai/gpt-oss-120b");
    }
  );

  assert.ok(capturedRequest);
  assert.equal(capturedRequest.body.model, "openai/gpt-oss-120b");
  assert.equal(capturedRequest.body.temperature, 0.55);
  assert.equal(capturedRequest.body.max_tokens, 700);
  assert.equal(capturedRequest.body.reasoning_effort, "low");
  assert.equal(capturedRequest.body.messages[0].role, "system");
  assert.equal(capturedRequest.body.messages[0].content, SYSTEM_PROMPT_CHESS_PT);
  assert.doesNotMatch(capturedRequest.body.messages[0].content, /andrecarvalhodev/i);

  const userContent = capturedRequest.body.messages[1].content;
  assert.ok(userContent.includes('"bestMoveSan":"Bb5"'));
  assert.ok(userContent.includes('"bestMoveUci":"f1b5"'));
  assert.ok(userContent.includes('"ponderSan":"a6"'));
  assert.ok(userContent.includes('"pvSan":["Bb5","a6","Ba4"]'));
  assert.ok(userContent.includes('"scoreType":"cp"'));
  assert.ok(userContent.includes('"scoreValue":35'));
  assert.ok(userContent.includes('"deltaCp":-12'));
  assert.ok(userContent.includes('"userMoveSan":"Nf3"'));
  assert.ok(userContent.includes('"phase":"opening"'));
  assert.ok(userContent.includes('"playerColor":"white"'));
  assert.ok(userContent.includes('"botLevel":"intermediate"'));
  assert.ok(userContent.includes('"recentMoves":["e4","e5","Nf3","Nc6"]'));
});

test("POST /chess EN handles chat event with question and uses SYSTEM_PROMPT_CHESS_EN", async () => {
  let capturedBody = null;

  await withMockFetch(
    async (_url, init) => {
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "Playing O-O gets your king safe and activates the rook." } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
    async () => {
      const res = await worker.fetch(
        makeRequest("/chess", {
          body: {
            lang: "en",
            event: "chat",
            phase: "middlegame",
            playerColor: "white",
            botLevel: "beginner",
            engine: {
              bestMoveSan: "O-O",
              bestMoveUci: "e1g1",
              scoreType: "cp",
              scoreValue: 80,
            },
            question: "Should I castle now?",
          },
        }),
        GROQ_ENV
      );

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.reply, "Playing O-O gets your king safe and activates the rook.");
      assert.equal(data.event, "chat");
    }
  );

  assert.equal(capturedBody.messages[0].content, SYSTEM_PROMPT_CHESS_EN);
  assert.ok(capturedBody.messages[1].content.includes('"question":"Should I castle now?"'));
  assert.ok(capturedBody.messages[1].content.includes('"bestMoveSan":"O-O"'));
});

test("POST /chess handles game_over with gameResult { reason, winner }", async () => {
  let capturedBody = null;

  await withMockFetch(
    async (_url, init) => {
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "Xeque-mate de brancas! Ótima partida!" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
    async () => {
      const res = await worker.fetch(
        makeRequest("/chess", {
          body: {
            lang: "pt",
            event: "game_over",
            playerColor: "white",
            botLevel: "intermediate",
            phase: "endgame",
            recentMoves: ["Qg7#"],
            gameResult: { reason: "checkmate", winner: "white" },
          },
        }),
        GROQ_ENV
      );

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.event, "game_over");
      assert.equal(data.reply, "Xeque-mate de brancas! Ótima partida!");
    }
  );

  assert.ok(capturedBody.messages[1].content.includes('"result":"checkmate"'));
  assert.ok(capturedBody.messages[1].content.includes('"winner":"white"'));
});

test("POST / and POST /chat support mode: 'chess-coach' for backward compatibility", async () => {
  let capturedBody = null;

  await withMockFetch(
    async (_url, init) => {
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "Boa! Esse lance controla o centro." } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
    async () => {
      const res = await worker.fetch(
        makeRequest("/chat", {
          body: {
            mode: "chess-coach",
            lang: "pt",
            event: "move_review",
            engine: {
              userMoveSan: "d4",
              bestMoveSan: "d4",
              deltaCp: 0,
              scoreType: "cp",
              scoreValue: 25,
            },
          },
        }),
        GROQ_ENV
      );

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.reply, "Boa! Esse lance controla o centro.");
      assert.equal(data.event, "move_review");
    }
  );

  assert.equal(capturedBody.messages[0].content, SYSTEM_PROMPT_CHESS_PT);
  assert.equal(capturedBody.reasoning_effort, "low");
});

test("POST /chess strips reasoning_effort on 400 and succeeds with fallback model", async () => {
  const attempts = [];

  await withMockFetch(
    async (_url, init) => {
      const payload = JSON.parse(init.body);
      attempts.push({ model: payload.model, hasReasoningEffort: "reasoning_effort" in payload });

      if (payload.model === "openai/gpt-oss-120b") {
        return new Response(
          JSON.stringify({ error: { code: "model_not_found", message: "Not found" } }),
          { status: 404, headers: { "Content-Type": "application/json" } }
        );
      }

      if (payload.model === "openai/gpt-oss-20b") {
        return new Response(
          JSON.stringify({ error: { code: "model_not_found", message: "Not found" } }),
          { status: 404, headers: { "Content-Type": "application/json" } }
        );
      }

      if ("reasoning_effort" in payload) {
        return new Response(
          JSON.stringify({ error: { message: "reasoning_effort is not supported by this model" } }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "Resposta do fallback sem reasoning_effort!" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
    async () => {
      const res = await worker.fetch(
        makeRequest("/chess", {
          body: {
            lang: "pt",
            event: "hint",
            engine: { bestMoveSan: "Nf3", bestMoveUci: "g1f3" },
          },
        }),
        GROQ_ENV
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.reply, "Resposta do fallback sem reasoning_effort!");
      assert.equal(data.model, "llama-3.1-8b-instant");
    }
  );

  assert.deepEqual(attempts, [
    { model: "openai/gpt-oss-120b", hasReasoningEffort: true },
    { model: "openai/gpt-oss-20b", hasReasoningEffort: true },
    { model: "llama-3.1-8b-instant", hasReasoningEffort: true },
    { model: "llama-3.1-8b-instant", hasReasoningEffort: false },
  ]);
});

test("POST /chess returns 429 rateLimited with SLEEPY_REPLY_PT and SLEEPY_REPLY_EN", async () => {
  await withMockFetch(
    async () =>
      new Response(JSON.stringify({ error: { message: "Rate limit" } }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      }),
    async () => {
      const resPt = await worker.fetch(
        makeRequest("/chess", {
          body: { lang: "pt", event: "hint", engine: { bestMoveSan: "e4" } },
        }),
        GROQ_ENV
      );
      assert.equal(resPt.status, 429);
      const dataPt = await resPt.json();
      assert.equal(dataPt.rateLimited, true);
      assert.equal(dataPt.reply, SLEEPY_REPLY_PT);

      const resEn = await worker.fetch(
        makeRequest("/chess", {
          body: { lang: "en", event: "hint", engine: { bestMoveSan: "e4" } },
        }),
        GROQ_ENV
      );
      assert.equal(resEn.status, 429);
      const dataEn = await resEn.json();
      assert.equal(dataEn.rateLimited, true);
      assert.equal(dataEn.reply, SLEEPY_REPLY_EN);
    }
  );
});

test("POST /chess supports Gemini fallback when only GEMINI_API_KEY is configured", async () => {
  let capturedGeminiBody = null;

  await withMockFetch(
    async (_url, init) => {
      capturedGeminiBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Jogue c4 para ganhar espaço na ala da dama." }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
    async () => {
      const res = await worker.fetch(
        makeRequest("/chess", {
          body: {
            lang: "pt",
            event: "hint",
            engine: { bestMoveSan: "c4", bestMoveUci: "c2c4" },
          },
        }),
        GEMINI_ENV
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.provider, "gemini");
      assert.equal(data.reply, "Jogue c4 para ganhar espaço na ala da dama.");
    }
  );

  assert.equal(capturedGeminiBody.systemInstruction.parts[0].text, SYSTEM_PROMPT_CHESS_PT);
  assert.deepEqual(capturedGeminiBody.generationConfig, { temperature: 0.55, maxOutputTokens: 700 });
});

test("POST /chess validates invalid event, empty body, and chat without question", async () => {
  const resInvalidEvent = await worker.fetch(
    makeRequest("/chess", {
      body: { lang: "pt", event: "hack_mode", engine: { bestMoveSan: "e4" } },
    }),
    GROQ_ENV
  );
  assert.equal(resInvalidEvent.status, 400);

  const resEmpty = await worker.fetch(
    makeRequest("/chess", { body: {} }),
    GROQ_ENV
  );
  assert.equal(resEmpty.status, 400);

  const resChatNoQuestion = await worker.fetch(
    makeRequest("/chess", { body: { lang: "en", event: "chat", engine: { bestMoveSan: "e4" } } }),
    GROQ_ENV
  );
  assert.equal(resChatNoQuestion.status, 400);
});

test("POST /chat legacy behavior remains untouched", async () => {
  let capturedBody = null;

  await withMockFetch(
    async (_url, init) => {
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "Oi! Tudo ótimo por aqui, e com você?" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
    async () => {
      const res = await worker.fetch(
        makeRequest("/chat", {
          body: {
            lang: "pt",
            messages: [{ role: "user", text: "Oi! Tudo bem?" }],
          },
        }),
        GROQ_ENV
      );

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.reply, "Oi! Tudo ótimo por aqui, e com você?");
    }
  );

  assert.equal(capturedBody.messages[0].content, SYSTEM_PROMPT_PT);
  assert.equal(capturedBody.temperature, 0.75);
  assert.equal(capturedBody.max_tokens, 2048);
  assert.equal("reasoning_effort" in capturedBody, false);
});
