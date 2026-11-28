(() => {
  'use strict';

  const STORAGE_KEY_WORKER = 'iamigo_worker_url';
  const STORAGE_KEY_LOCAL_KEY = 'iamigo_local_api_key';
  const STORAGE_KEY_LOCAL_MODEL = 'iamigo_local_api_model';
  const LEGACY_STORAGE_KEY_LOCAL_KEY = 'iamigo_local_gemini_key';
  const LEGACY_STORAGE_KEY_LOCAL_MODEL = 'iamigo_local_gemini_model';
  const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
  const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
  const DEFAULT_LOCAL_MODEL = DEFAULT_GROQ_MODEL;
  const SLEEPY_RATE_LIMIT_REPLY_PT = 'Ahh... deu um soninho!! Vou descansar um tempinho, volte daqui a pouquinho para a gente se falar mais! Adorei nossa conversa e gostaria muito de continuar sendo seu amigo! :)';
  const SLEEPY_RATE_LIMIT_REPLY_EN = "Aww... I just got a little sleepy!! I'm going to rest for a short bit — come back in a few moments so we can talk more! I loved our chat and would really love to stay your friend! :)";

  const isLocalhost = typeof window !== 'undefined' &&
    /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);

  const IAMIGO_SYSTEM_PROMPT_PT = `Você é a **I.Amigo — sua I.A amiga!**.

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

  const IAMIGO_SYSTEM_PROMPT_EN = `You are **I.Amigo — Your Friendly A.I!**, an enthusiastic, warm, supportive, and natural English-speaking AI companion.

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

  const DEFAULT_CONFIG = {
    workerUrl: '',
    brandName: 'I.Amigo',
    tagline: 'Sua I.A Amiga!',
    initialGreeting: 'Sou I.Amigo, sua I.A Amiga :). Vamos conversar sobre o que hoje?!',
    contactUrl: 'https://www.andrecarvalhodev.com.br/contact.html',
    portfolioUrl: 'https://www.andrecarvalhodev.com.br',
    lang: 'pt'
  };

  const rawConfig = (typeof window !== 'undefined' && window.IAMIGO_CONFIG) || {};
  const config = {
    workerUrl: typeof rawConfig.workerUrl === 'string' ? rawConfig.workerUrl.trim() : DEFAULT_CONFIG.workerUrl,
    brandName: rawConfig.brandName || DEFAULT_CONFIG.brandName,
    tagline: rawConfig.tagline || DEFAULT_CONFIG.tagline,
    initialGreeting: rawConfig.initialGreeting || DEFAULT_CONFIG.initialGreeting,
    contactUrl: rawConfig.contactUrl || DEFAULT_CONFIG.contactUrl,
    portfolioUrl: rawConfig.portfolioUrl || DEFAULT_CONFIG.portfolioUrl,
    lang: rawConfig.lang === 'en' ? 'en' : DEFAULT_CONFIG.lang
  };

  // DOM References
  const brandNameEl = document.getElementById('brand-name');
  const brandTaglineEl = document.getElementById('brand-tagline');
  const modeBadgeEl = document.getElementById('mode-badge');
  const modeBadgeTextEl = document.getElementById('mode-badge-text');
  const messagesEl = document.getElementById('chat-messages');
  const quickChipsEl = document.getElementById('quick-chips');
  const chatFormEl = document.getElementById('chat-form');
  const chatInputEl = document.getElementById('chat-input');
  const sendBtnEl = document.getElementById('btn-send');
  const newChatBtnEl = document.getElementById('btn-new-chat');
  const openModalBtnEl = document.getElementById('btn-worker-modal');
  const modalBackdropEl = document.getElementById('worker-modal');
  const modalSubtitleEl = document.getElementById('worker-modal-subtitle');
  const closeModalBtnEl = document.getElementById('btn-close-modal');
  const modalTabsEl = document.getElementById('modal-tabs');
  const tabLocalhostEl = document.getElementById('tab-localhost');
  const tabWorkerEl = document.getElementById('tab-worker');
  const panelLocalhostEl = document.getElementById('panel-localhost');
  const panelWorkerEl = document.getElementById('panel-worker');
  const footerLocalhostEl = document.getElementById('footer-localhost');
  const footerWorkerEl = document.getElementById('footer-worker');
  const localApiKeyInputEl = document.getElementById('local-api-key-input');
  const toggleLocalKeyBtnEl = document.getElementById('btn-toggle-local-key');
  const localModelInputEl = document.getElementById('local-model-input');
  const localProxyHintEl = document.getElementById('local-proxy-hint');
  const saveLocalKeyBtnEl = document.getElementById('btn-save-local-key');
  const clearLocalKeyBtnEl = document.getElementById('btn-clear-local-key');
  const workerUrlInputEl = document.getElementById('worker-url-input');
  const workerStatusEl = document.getElementById('worker-modal-status');
  const saveWorkerBtnEl = document.getElementById('btn-save-worker');
  const testWorkerBtnEl = document.getElementById('btn-test-worker');
  const clearWorkerBtnEl = document.getElementById('btn-clear-worker');

  // Conversation State
  const state = {
    lang: config.lang,
    messages: [],
    isBusy: false,
    hasUserInteracted: false,
    lastFocusedBeforeModal: null,
    activeModalTab: 'worker',
    memory: {
      userName: null,
      lastTopic: null,
      usedReplyIds: [],
      projectLinkShown: false
    }
  };

  function getActiveSystemPrompt(lang = state.lang) {
    return lang === 'en' ? IAMIGO_SYSTEM_PROMPT_EN : IAMIGO_SYSTEM_PROMPT_PT;
  }

  function getSleepyRateLimitReply(lang = state.lang) {
    return lang === 'en' ? SLEEPY_RATE_LIMIT_REPLY_EN : SLEEPY_RATE_LIMIT_REPLY_PT;
  }

  function safeGetStorage(key) {
    try {
      return window.localStorage.getItem(key) || '';
    } catch {
      return '';
    }
  }

  function safeSetStorage(key, value) {
    try {
      if (value) {
        window.localStorage.setItem(key, value);
      } else {
        window.localStorage.removeItem(key);
      }
      return true;
    } catch {
      return false;
    }
  }

  function getActiveWorkerUrl() {
    const stored = safeGetStorage(STORAGE_KEY_WORKER).trim();
    if (stored) return stored;
    return config.workerUrl || '';
  }

  function detectProviderFromKey(apiKey, model = '') {
    const trimmedKey = String(apiKey || '').trim();
    if (/^AIza/.test(trimmedKey)) return 'gemini';
    if (/^gsk_/i.test(trimmedKey)) return 'groq';
    const trimmedModel = String(model || '').trim();
    if (/^gemini-/i.test(trimmedModel)) return 'gemini';
    return 'groq';
  }

  function getDefaultModelForProvider(provider) {
    return provider === 'gemini' ? DEFAULT_GEMINI_MODEL : DEFAULT_GROQ_MODEL;
  }

  function getLocalSessionApiKey() {
    if (!isLocalhost) return '';
    try {
      return (window.sessionStorage.getItem(STORAGE_KEY_LOCAL_KEY) || '').trim();
    } catch {
      return '';
    }
  }

  function setLocalSessionApiKey(value) {
    if (!isLocalhost) return false;
    try {
      const trimmed = String(value || '').trim();
      if (trimmed) {
        window.sessionStorage.setItem(STORAGE_KEY_LOCAL_KEY, trimmed);
      } else {
        window.sessionStorage.removeItem(STORAGE_KEY_LOCAL_KEY);
        window.sessionStorage.removeItem(LEGACY_STORAGE_KEY_LOCAL_KEY);
      }
      return true;
    } catch {
      return false;
    }
  }

  function getLocalSessionModel() {
    if (!isLocalhost) return DEFAULT_LOCAL_MODEL;
    try {
      const stored = (window.sessionStorage.getItem(STORAGE_KEY_LOCAL_MODEL) || '').trim();
      if (stored) return stored;
      const sessionKey = getLocalSessionApiKey();
      return getDefaultModelForProvider(detectProviderFromKey(sessionKey));
    } catch {
      return DEFAULT_LOCAL_MODEL;
    }
  }

  function setLocalSessionModel(value) {
    if (!isLocalhost) return false;
    try {
      const trimmed = String(value || '').trim();
      if (trimmed) {
        window.sessionStorage.setItem(STORAGE_KEY_LOCAL_MODEL, trimmed);
      } else {
        window.sessionStorage.removeItem(STORAGE_KEY_LOCAL_MODEL);
        window.sessionStorage.removeItem(LEGACY_STORAGE_KEY_LOCAL_MODEL);
      }
      return true;
    } catch {
      return false;
    }
  }

  function getLocalProxyConfig() {
    if (!isLocalhost) return null;
    const proxy = typeof window !== 'undefined' ? window.IAMIGO_LOCAL_PROXY : null;
    if (!proxy || proxy.enabled !== true) return null;
    const provider = proxy.provider === 'gemini' ? 'gemini' : 'groq';
    const defaultModel = typeof proxy.defaultModel === 'string' && proxy.defaultModel.trim()
      ? proxy.defaultModel.trim()
      : getDefaultModelForProvider(provider);
    return {
      enabled: true,
      url: typeof proxy.url === 'string' && proxy.url.trim() ? proxy.url.trim() : '/api/chat',
      hasEnvKey: Boolean(proxy.hasEnvKey),
      provider,
      defaultModel
    };
  }

  function getActiveConnection() {
    const workerUrl = getActiveWorkerUrl();
    if (workerUrl) {
      return { mode: 'worker', url: workerUrl };
    }

    if (isLocalhost) {
      const proxy = getLocalProxyConfig();
      const sessionKey = getLocalSessionApiKey();
      if (sessionKey) {
        const model = getLocalSessionModel();
        return {
          mode: 'localhost-session',
          key: sessionKey,
          model,
          provider: detectProviderFromKey(sessionKey, model),
          proxy
        };
      }
      if (proxy && proxy.hasEnvKey) {
        return {
          mode: 'localhost-env',
          url: proxy.url,
          provider: proxy.provider,
          model: proxy.defaultModel
        };
      }
    }

    return { mode: 'local' };
  }

  function updateModeBadge() {
    const connection = getActiveConnection();
    const isOnline = connection.mode !== 'local';

    modeBadgeEl.classList.toggle('iamigo-badge--online', isOnline);
    modeBadgeEl.classList.toggle('iamigo-badge--local', !isOnline);

    if (connection.mode === 'worker') {
      modeBadgeTextEl.textContent = 'IA Online (Worker)';
      modeBadgeEl.title = 'Conectado via Cloudflare Worker';
    } else if (connection.mode === 'localhost-session') {
      modeBadgeTextEl.textContent = connection.provider === 'gemini'
        ? 'Gemini Online (Localhost)'
        : 'Groq Online (Localhost)';
      modeBadgeEl.title = 'Conectado em localhost via chave temporária desta aba (sessionStorage)';
    } else if (connection.mode === 'localhost-env') {
      modeBadgeTextEl.textContent = connection.provider === 'gemini'
        ? 'Gemini Flash (Localhost .env)'
        : 'Groq Llama (Localhost .env)';
      modeBadgeEl.title = 'Conectado automaticamente via dev-server.js (.env local)';
    } else {
      modeBadgeTextEl.textContent = 'Modo Amigo Local';
      modeBadgeEl.title = 'Conversando localmente no navegador';
    }
  }

  function normalizeText(text) {
    return String(text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function pickFreshVariant(category, variants) {
    for (let i = 0; i < variants.length; i += 1) {
      const id = `${category}:${i}`;
      if (!state.memory.usedReplyIds.includes(id)) {
        state.memory.usedReplyIds.push(id);
        if (state.memory.usedReplyIds.length > 24) {
          state.memory.usedReplyIds.shift();
        }
        return variants[i];
      }
    }
    const fallbackIndex = Math.floor(Math.random() * variants.length);
    return variants[fallbackIndex];
  }

  function extractUserName(originalText, normText) {
    if (/\b(meu nome e|me chamo|pode me chamar de)\b/.test(normText)) {
      const match = originalText.match(/(?:meu nome é|meu nome e|me chamo|pode me chamar de)\s+([A-Za-zÀ-ÖØ-öø-ÿ]{2,20})/i);
      if (match && match[1]) {
        const candidate = match[1];
        const blocked = ['um', 'uma', 'de', 'que', 'muito', 'bem', 'mal'];
        if (!blocked.includes(normalizeText(candidate))) {
          state.memory.userName = candidate.charAt(0).toUpperCase() + candidate.slice(1);
          return state.memory.userName;
        }
      }
    }
    return null;
  }

  function detectProjectIntent(norm) {
    const creationOrNeed = /\b(criar|fazer|montar|desenvolver|construir|lancar|preciso|quero|pensando em|tirar.*papel|ideia de projeto|pro meu negocio|para meu negocio|para o meu negocio|meu negocio|orcamento|contratar)\b/.test(norm);
    const digitalArtifact = /\b(site|website|landing|portfolio|sistema|painel|dashboard|loja virtual|ecommerce|e-commerce|automacao|app|aplicativo|plataforma|projeto digital|sistema web)\b/.test(norm);
    const explicitIdeaPhrase = /\b(tirar uma ideia de projeto do papel|ideia de projeto|criar um site|fazer um site|site ou sistema)\b/.test(norm);

    return explicitIdeaPhrase || (creationOrNeed && digitalArtifact);
  }

  function withName(sentence) {
    if (!state.memory.userName) {
      return sentence.charAt(0).toUpperCase() + sentence.slice(1);
    }
    return `${state.memory.userName}, ${sentence.charAt(0).toLowerCase() + sentence.slice(1)}`;
  }

  function generateLocalReply(userText) {
    const norm = normalizeText(userText);
    const newName = extractUserName(userText, norm);

    if (newName && norm.split(' ').length <= 6) {
      state.memory.lastTopic = 'greeting';
      return {
        text: `Prazer falar com você, ${newName}! Muito bom te conhecer. E me conta: o que tá passando pela sua cabeça hoje?`
      };
    }

    // 1. Golden Rule: ONLY trigger subtle project mention if user explicitly mentions building a site/system/app/automation/project
    if (detectProjectIntent(norm)) {
      state.memory.lastTopic = 'project';
      const firstTime = !state.memory.projectLinkShown;
      state.memory.projectLinkShown = true;

      if (firstTime) {
        const opener = pickFreshVariant('project-first', [
          'Que massa ter uma ideia assim ganhando forma! Me conta um pouquinho melhor: o que você imagina que esse projeto resolve no dia a dia ou pra quem ele vai ser?',
          'Adoro quando uma ideia começa a sair da cabeça e virar plano! Qual é a parte principal que você gostaria que funcionasse logo de cara nesse projeto?',
          'Isso dá uma conversa ótima! Se quiser ir lapidando comigo por aqui — público, funções essenciais, o que vale simplificar primeiro — eu topo total.'
        ]);
        const subtleNote = 'Inclusive, aqui a gente trabalha justamente construindo sites, sistemas e automações sob medida — se em algum momento quiser bater um papo com o André sobre isso, deixo o caminho ali sem compromisso.';
        return {
          text: `${opener}\n\n${subtleNote}`,
          includeContactLink: true
        };
      }

      return {
        text: pickFreshVariant('project-follow', [
          'Boa! Pensar no fluxo mais simples primeiro costuma destravar tudo. Qual detalhe dessa ideia ainda tá meio nebuloso pra você?',
          'Faz total sentido. Se a gente fosse desenhar a primeira versão bem enxuta disso, o que não poderia faltar de jeito nenhum?'
        ])
      };
    }

    // 2. Combined warm moment: Coffee + Music (natural friend talk, zero sales)
    const hasCoffee = /\b(cafe|cafezinho|espresso|cappuccino|cha)\b/.test(norm);
    const hasMusic = /\b(musica|musicas|som|ouvir|ouvindo|playlist|spotify|banda|cantor|rock|mpb|lofi|lo-fi|samba|jazz|podcast)\b/.test(norm);
    const hasGreeting = /\b(oi|ola|oie|e ai|eai|tudo bem|como voce ta|como vc ta|tudo certo|bom dia|boa tarde|boa noite|como foi o seu dia|como foi seu dia)\b/.test(norm);

    if (hasCoffee && hasMusic) {
      state.memory.lastTopic = 'music';
      return {
        text: pickFreshVariant('coffee-music', [
          withName('oi! Olha, café + música boa é praticamente o combo perfeito da paz. Por aqui tá tudo ótimo, bem tranquila e pronta pra prosa. O que tá tocando aí na sua caixa de som agora?'),
          'Que delícia de momento! Um café quentinho e música tocando já melhoram qualquer hora do dia. Tô ótima por aqui — me conta, tá ouvindo algo mais calmo ou animado hoje?'
        ])
      };
    }

    if (hasGreeting && norm.length <= 55 && !hasCoffee && !hasMusic) {
      state.memory.lastTopic = 'greeting';
      return {
        text: pickFreshVariant('greeting', [
          withName('por aqui o dia tá leve e bem gostoso! Fico feliz de conversar com você. Como tá sendo o seu dia por aí — corrido ou mais tranquilo?'),
          'Oi! Tudo ótimo por aqui, com energia boa pra bater papo. E do lado daí, como você tá hoje? Rolou alguma coisa legal ou só buscando um respiro?',
          'Tudo tranquilo por aqui! Adoro quando aparece alguém pra trocar ideia sem pressa. Me conta como anda a sua semana!'
        ])
      };
    }

    // 3. Coffee / Food / Cooking
    if (hasCoffee || /\b(comida|almoco|janta|fome|receita|cozinhar|bolo|pizza|chocolate|lanche|doce|pao)\b/.test(norm)) {
      state.memory.lastTopic = 'food';
      if (hasCoffee) {
        return {
          text: pickFreshVariant('coffee', [
            'Ah, um cafezinho muda tudo, né? Você é do time café puro sem açúcar ou prefere com leite e alguma coisa doce pra acompanhar?',
            'Café passado na hora tem até poder terapêutico! Tá fazendo uma pausa merecida ou tomando pra dar aquele gás?'
          ])
        };
      }
      return {
        text: pickFreshVariant('food', [
          'Assunto bom demais! Quando bate vontade de comer algo gostoso, você prefere ir pro fogão testar receita ou pedir algo prático mesmo?',
          'Falar de comida já abre o apetite! Tem algum prato que é o seu conforto oficial quando o dia pede um carinho?'
        ])
      };
    }

    // 4. Combined Music + Movie/Series (e.g. quick chip "Me indica uma música ou filme?")
    const hasEntertainment = /\b(filme|filmes|serie|series|cinema|netflix|anime|documentario|assistir)\b/.test(norm);
    if (hasMusic && hasEntertainment) {
      state.memory.lastTopic = 'entertainment';
      return {
        text: pickFreshVariant('music-movie', [
          'Adoro indicar coisa boa! De música, se quiser uma vibe gostosa e leve, vai de Tim Bernardes ou uma playlist de Bossa & Lo-Fi. E de filme, "Questão de Tempo" (leve e emocionante) ou "Chef" (gostoso de assistir com café). Qual clima você tá curtindo mais hoje: som pra relaxar ou história pra prender atenção?',
          'Bora escolher um combo! Na música, Liniker ou Jungle dão uma energia ótima; e em filme/série, "A Vida Secreta de Walter Mitty" é lindo e leve, enquanto "Ruptura" (Severance) prende do começo ao fim. Tá mais no clima de música ou de tela hoje?'
        ])
      };
    }

    // 5. Music
    if (hasMusic) {
      state.memory.lastTopic = 'music';
      return {
        text: pickFreshVariant('music', [
          'Adoro falar de música! Se quiser uma vibe leve pra acompanhar o dia, curto muito indicar um lo-fi brasileiro, MPB acústica tipo Tim Bernardes/Liniker, ou um jazz suave. Qual estilo combina mais com o seu humor hoje?',
          'Música boa salva qualquer humor! Hoje você tá mais na pegada de descobrir algo novo ou prefere revisitar aquelas faixas clássicas que você sabe cantar de olhos fechados?'
        ])
      };
    }

    // 5. Movies / Series / Books
    if (/\b(filme|filmes|serie|series|cinema|netflix|anime|documentario|assistir|livro|livros|ler|leitura)\b/.test(norm)) {
      state.memory.lastTopic = 'entertainment';
      if (/\b(livro|livros|ler|leitura)\b/.test(norm)) {
        return {
          text: pickFreshVariant('books', [
            'Ler é bom demais! Se você curtir algo envolvente e leve, "A Biblioteca da Meia-Noite" ou crônicas do Luis Fernando Verissimo funcionam super bem. Você costuma ler mais ficção ou não-ficção?',
            'Que hábito bom! Qual foi o último livro que te prendeu tanto que você nem viu a hora passar?'
          ])
        };
      }
      return {
        text: pickFreshVariant('movies', [
          'Pra filme ou série, depende muito da energia do momento! Se quiser algo leve e bonito, "Questão de Tempo" ou "Chef" são abraços em forma de filme; se quiser algo inteligente pra prender atenção, "Ruptura" (Severance) é incrível. Você prefere comédia, drama ou suspense hoje?',
          'Boa pedida! Hoje você tá querendo desligar a cabeça com algo divertido ou mergulhar numa história cheia de mistério?'
        ])
      };
    }

    // 6. Mood / Tired / Venting / Happy
    if (/\b(cansado|cansada|exausto|exausta|sono|corrido|correria|estresse|estressado|triste|ansioso|ansiosa|desabafo|dificil|pesado|desanimado|feliz|animado|animada|otimo|otima)\b/.test(norm)) {
      state.memory.lastTopic = 'mood';
      if (/\b(feliz|animado|animada|otimo|otima)\b/.test(norm)) {
        return {
          text: pickFreshVariant('mood-good', [
            'Que coisa boa ler isso! Dá até pra sentir a energia boa daqui. O que deixou o seu dia tão legal assim?',
            'Aí sim! Momento bom merece ser comemorado. Quer dividir o motivo dessa animação?'
          ])
        };
      }
      return {
        text: pickFreshVariant('mood-support', [
          'Puxa, sinto muito que o peso esteja grande aí... Às vezes a gente só precisa respirar fundo e não se cobrar de resolver tudo numa tarde só. Se quiser desabafar sobre o que tá pegando, tô aqui pra te ouvir sem julgamento.',
          'Tem dias que sugam mesmo a bateria da gente. Se puder, dá uma pausa de cinco minutinhos longe das telas, toma uma água e respira. Quer me contar o que deixou o dia tão puxado?'
        ])
      };
    }

    // 7. Travel / Beach / Nature / Bahia
    if (/\b(viagem|viajar|praia|bahia|porto seguro|trancoso|ferias|mar|sol|chuva|trilha|natureza)\b/.test(norm)) {
      state.memory.lastTopic = 'travel';
      return {
        text: pickFreshVariant('travel', [
          'Só de imaginar brisa do mar ou pé na areia já dá uma acalmada boa, né? Você é mais de praia tranquila, serra fria ou cidade cheia de cultura pra explorar?',
          'Viajar renova a alma! Tem algum lugar que você já visitou e moraria fácil, ou um destino que ainda tá no topo da sua lista?'
        ])
      };
    }

    // 8. Random Curiosity / Joke / Boredom
    if (/\b(curiosidade|aleatoria|aleatorio|duvida|piada|engracado|tedio|entediado|entediada|universo|espaco|bicho|animal)\b/.test(norm)) {
      state.memory.lastTopic = 'curiosity';
      return {
        text: pickFreshVariant('curiosity', [
          'Olha uma curiosidade aleatória deliciosa: os polvos têm três corações e sangue azul — e quando nadam, um dos corações simplesmente para de bater! Quer outra curiosidade maluca ou tem uma pergunta específica rondando sua cabeça?',
          'Sabia que o cheiro de terra molhada depois da chuva tem até nome? Chama-se "petricor", e nosso olfato é tão sensível a ele quanto o de um tubarão ao sangue no mar! Manda qualquer dúvida aleatória aí que a gente explora junto.',
          'Vai uma curiosidade espacial: em Vênus, um dia (uma rotação inteira dele) dura mais tempo que um ano inteiro dando a volta no Sol! E aí, qual assunto aleatório te deu curiosidade agora?'
        ])
      };
    }

    // 9. Study / Routine / Tech & Code (friendly peer talk, NO commercial pitch)
    if (/\b(estudo|estudar|aprender|faculdade|prova|rotina|organizar|foco|produtividade|codigo|programacao|python|javascript|tecnologia|ia|inteligencia artificial)\b/.test(norm)) {
      state.memory.lastTopic = 'study';
      return {
        text: pickFreshVariant('study', [
          'Curto muito esse assunto! Quando a cabeça tá cheia de coisas pra estudar ou organizar, quebrar em blocos curtos de 25 minutos ajuda demais a tirar a inércia. O que você tá aprendendo ou tentando destravar agora?',
          'Que bacana! É uma área cheia de coisa legal pra explorar. Você tá curtindo o processo ou empacou em alguma parte chata que quer trocar ideia pra clarear?'
        ])
      };
    }

    // 10. Identity
    if (/\b(quem e voce|quem e vc|seu nome|voce e humano|voce e robo|como funciona)\b/.test(norm)) {
      state.memory.lastTopic = 'identity';
      return {
        text: pickFreshVariant('identity', [
          'Sou a I.Amigo — uma I.A feita pra conversar de um jeito leve, humano e sem firula! Posso papear sobre seu dia, indicar filmes, tirar dúvidas aleatórias ou só fazer companhia.',
          'Eu sou a I.Amigo, sua companheira de papo por aqui! Gosto de conversar sobre qualquer coisa mesmo — desde café e música até ideias mirabolantes.'
        ])
      };
    }

    // 11. Thanks / Bye
    if (/\b(obrigado|obrigada|valeu|brigado|brigada|tchau|ate mais|ate logo)\b/.test(norm)) {
      state.memory.lastTopic = 'bye';
      return {
        text: pickFreshVariant('bye', [
          'Imagina! Sempre que quiser bater um papo leve ou só distrair a cabeça um pouco, tô bem aqui.',
          'Por nada! Foi ótimo conversar com você. Volta quando quiser pra gente continuar a prosa!'
        ])
      };
    }

    // 12. Short contextual follow-ups
    if (norm.length <= 28 && /\b(e voce|e vc|mais uma|outra|outro|conta mais|sim|claro|pode ser|quero)\b/.test(norm)) {
      if (state.memory.lastTopic === 'curiosity') {
        return {
          text: pickFreshVariant('curiosity-more', [
            'Mais uma então: as lontras marinhas dormem de mãos dadas na água pra correnteza não separar uma da outra!',
            'Lá vai outra: as bananas são tecnicamente bagas na botânica, enquanto os morangos não são! A natureza adora confundir a gente.'
          ])
        };
      }
      if (state.memory.lastTopic === 'music') {
        return {
          text: pickFreshVariant('music-more', [
            'Se quiser uma indicação certeira pra agora: tenta colocar o álbum "Acústico MTV" de alguma banda que você curte ou "Bossa Nova" instrumental — cria um clima super gostoso na hora!',
            'Outra boa: monta uma fila curtinha só com 5 músicas que te dão saudade boa. Nunca falha!'
          ])
        };
      }
    }

    // 13. Warm open-ended fallback
    state.memory.lastTopic = 'general';
    return {
      text: pickFreshVariant('general', [
        'Gostei de você trazer isso! Me conta um pouco mais do que te fez pensar nisso agora — tô curiosa pra saber seu ponto de vista.',
        'Olha, papo bom é assim mesmo, vai puxando outro! Como você tá se sentindo em relação a isso?',
        'Interessante! Se você pudesse escolher qualquer rumo pra essa história hoje, pra onde ela iria?',
        'Tô te acompanhando! Quer aprofundar mais nisso ou prefere mudar de assunto e falar de alguma coisa leve?'
      ])
    };
  }

  function autoResizeInput() {
    chatInputEl.style.height = 'auto';
    const nextHeight = Math.min(chatInputEl.scrollHeight, 140);
    chatInputEl.style.height = `${nextHeight}px`;
  }

  function updateSendButtonState() {
    const hasText = chatInputEl.value.trim().length > 0;
    sendBtnEl.disabled = !hasText || state.isBusy;
  }

  function scrollToBottom() {
    messagesEl.scrollTo({
      top: messagesEl.scrollHeight,
      behavior: 'smooth'
    });
  }

  function createMessageBubble(role, text, options = {}) {
    const row = document.createElement('article');
    row.className = `iamigo-msg iamigo-msg--${role}`;
    if (options.isInitial) {
      row.setAttribute('data-initial', 'true');
    }

    if (role === 'assistant') {
      const avatar = document.createElement('span');
      avatar.className = 'iamigo-msg-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      row.appendChild(avatar);
    }

    const bubble = document.createElement('div');
    bubble.className = 'iamigo-bubble';

    if (role === 'assistant' && options.fallbackNote) {
      const note = document.createElement('p');
      note.className = 'iamigo-fallback-note';
      note.textContent = options.fallbackNote;
      bubble.appendChild(note);
    }

    const paragraphs = String(text || '').split(/\n{2,}/).filter(Boolean);
    if (paragraphs.length === 0) {
      const p = document.createElement('p');
      p.textContent = text;
      bubble.appendChild(p);
    } else {
      paragraphs.forEach((block) => {
        const p = document.createElement('p');
        p.textContent = block.trim();
        bubble.appendChild(p);
      });
    }

    if (role === 'assistant' && options.includeContactLink) {
      const linkWrap = document.createElement('div');
      linkWrap.className = 'iamigo-subtle-link-wrap';

      const link = document.createElement('a');
      link.className = 'iamigo-subtle-link';
      link.href = config.contactUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Conversar com o André (sem compromisso) ↗';

      linkWrap.appendChild(link);
      bubble.appendChild(linkWrap);
    }

    row.appendChild(bubble);
    messagesEl.appendChild(row);
    scrollToBottom();
    return row;
  }

  function createTypingIndicator() {
    const row = document.createElement('div');
    row.className = 'iamigo-msg iamigo-msg--assistant';
    row.setAttribute('aria-label', 'I.Amigo está digitando');

    const avatar = document.createElement('span');
    avatar.className = 'iamigo-msg-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    row.appendChild(avatar);

    const bubble = document.createElement('div');
    bubble.className = 'iamigo-bubble';

    const dots = document.createElement('div');
    dots.className = 'iamigo-typing';
    dots.innerHTML =
      '<span class="iamigo-typing-dot"></span>' +
      '<span class="iamigo-typing-dot"></span>' +
      '<span class="iamigo-typing-dot"></span>';

    bubble.appendChild(dots);
    row.appendChild(bubble);
    messagesEl.appendChild(row);
    scrollToBottom();
    return row;
  }

  function setChipsVisible(visible) {
    if (!quickChipsEl) return;
    quickChipsEl.hidden = !visible;
  }

  async function requestWorkerReply(history, workerUrl) {
    if (!workerUrl) return null;

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 18000);

    try {
      const payload = {
        messages: history.slice(-16).map((msg) => ({
          role: msg.role,
          content: msg.content
        })),
        lang: state.lang
      };

      const response = await fetch(workerUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      window.clearTimeout(timeoutId);

      const data = await response.json().catch(() => null);

      if (response.status === 429 || data?.rateLimited) {
        return {
          text: (data && typeof data.reply === 'string' && data.reply.trim()) || getSleepyRateLimitReply(),
          includeContactLink: false,
          rateLimited: true
        };
      }

      if (!response.ok || !data || typeof data.reply !== 'string' || !data.reply.trim()) {
        return null;
      }

      return {
        text: data.reply.trim(),
        includeContactLink: false
      };
    } catch {
      window.clearTimeout(timeoutId);
      return null;
    }
  }

  function normalizeGeminiContents(history) {
    if (!Array.isArray(history)) return [];
    const recent = history.slice(-16);
    const cleaned = [];

    for (const item of recent) {
      if (!item || typeof item !== 'object') continue;
      const trimmed = String(item.content || '').trim().slice(0, 2000);
      if (!trimmed) continue;

      let role = null;
      if (item.role === 'user') role = 'user';
      else if (item.role === 'assistant' || item.role === 'model') role = 'model';
      if (!role) continue;

      if (cleaned.length === 0 && role !== 'user') continue;

      const previous = cleaned[cleaned.length - 1];
      if (previous && previous.role === role) {
        previous.parts[0].text = `${previous.parts[0].text}\n\n${trimmed}`.slice(0, 2000);
      } else {
        cleaned.push({ role, parts: [{ text: trimmed }] });
      }
    }

    return cleaned;
  }

  function extractGeminiReply(data) {
    const parts = data?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return '';

    return parts
      .filter((part) => part && typeof part.text === 'string' && !part.thought)
      .map((part) => part.text)
      .join('')
      .trim();
  }

  function classifyApiFailure(status, data) {
    if (status === 429 || data?.rateLimited) return 'rate-limit';
    if (status === 400 || status === 401 || status === 403) return 'auth';
    return 'generic';
  }

  function buildLocalApiFailureNotice(reason, provider = 'groq') {
    const providerLabel = provider === 'gemini' ? 'Gemini' : 'Groq';
    if (reason === 'auth') {
      return `Não consegui autenticar na API do ${providerLabel} com essa chave (confira em "Conectar API"). Segui no Modo Amigo Local pra não parar nosso papo:`;
    }
    if (reason === 'rate-limit') {
      return `O limite gratuito da API do ${providerLabel} foi atingido momentaneamente (429). Segui no Modo Amigo Local pra gente continuar:`;
    }
    if (reason === 'network') {
      return `Não consegui alcançar a API do ${providerLabel} agora (rede/conexão). Segui no Modo Amigo Local por enquanto:`;
    }
    return `A API do ${providerLabel} retornou uma falha temporária agora. Segui no Modo Amigo Local pra não interromper a conversa:`;
  }

  function normalizeGroqMessages(history, lang = state.lang) {
    const recent = Array.isArray(history) ? history.slice(-16) : [];
    const normalized = [];

    for (const msg of recent) {
      if (!msg || typeof msg !== 'object') continue;
      if (msg.role !== 'user' && msg.role !== 'assistant') continue;
      const content = String(msg.content || '').trim().slice(0, 2000);
      if (!content) continue;
      normalized.push({ role: msg.role, content });
    }

    return [
      { role: 'system', content: getActiveSystemPrompt(lang) },
      ...normalized
    ];
  }

  async function requestLocalProxyReply(history, proxyUrl, extraHeaders = {}, options = {}) {
    if (!isLocalhost || !proxyUrl) return { ok: false, reason: 'network' };

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 18000);

    try {
      const payload = {
        messages: history.slice(-16).map((msg) => ({
          role: msg.role,
          content: msg.content
        })),
        lang: options.lang === 'en' ? 'en' : state.lang
      };
      if (options.model) {
        payload.model = options.model;
      }
      if (options.provider) {
        payload.provider = options.provider;
      }

      const response = await fetch(proxyUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...extraHeaders
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      window.clearTimeout(timeoutId);

      const data = await response.json().catch(() => null);
      if (response.status === 429 || data?.rateLimited) {
        return { ok: false, reason: 'rate-limit' };
      }

      if (!response.ok || !data || typeof data.reply !== 'string' || !data.reply.trim()) {
        return { ok: false, reason: classifyApiFailure(response.status, data) };
      }

      return { ok: true, text: data.reply.trim() };
    } catch {
      window.clearTimeout(timeoutId);
      return { ok: false, reason: 'network' };
    }
  }

  async function requestDirectGroqReply(history, apiKey, model = DEFAULT_GROQ_MODEL) {
    if (!isLocalhost || !apiKey) return { ok: false, reason: 'auth' };

    const messages = normalizeGroqMessages(history);
    if (messages.length <= 1) return { ok: false, reason: 'generic' };

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 18000);
    const chosenModel = (model || DEFAULT_GROQ_MODEL).trim();

    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: chosenModel,
          messages,
          temperature: 0.75,
          max_tokens: 700
        }),
        signal: controller.signal
      });

      window.clearTimeout(timeoutId);

      const data = await response.json().catch(() => null);
      if (response.status === 429) {
        return { ok: false, reason: 'rate-limit' };
      }
      if (!response.ok) {
        return { ok: false, reason: classifyApiFailure(response.status, data) };
      }

      const reply = typeof data?.choices?.[0]?.message?.content === 'string'
        ? data.choices[0].message.content.trim()
        : '';
      if (!reply) {
        return { ok: false, reason: 'generic' };
      }

      return { ok: true, text: reply };
    } catch {
      window.clearTimeout(timeoutId);
      return { ok: false, reason: 'network' };
    }
  }

  async function requestDirectGeminiReply(history, apiKey, model = DEFAULT_GEMINI_MODEL) {
    if (!isLocalhost || !apiKey) return { ok: false, reason: 'auth' };

    const contents = normalizeGeminiContents(history);
    if (contents.length === 0) return { ok: false, reason: 'generic' };

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 18000);
    const chosenModel = (model || DEFAULT_GEMINI_MODEL).trim();
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(chosenModel)}:generateContent`;

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: getActiveSystemPrompt() }]
          },
          contents,
          generationConfig: {
            temperature: 0.8,
            maxOutputTokens: 700
          }
        }),
        signal: controller.signal
      });

      window.clearTimeout(timeoutId);

      const data = await response.json().catch(() => null);
      if (response.status === 429) {
        return { ok: false, reason: 'rate-limit' };
      }
      if (!response.ok) {
        return { ok: false, reason: classifyApiFailure(response.status, data) };
      }

      const reply = extractGeminiReply(data);
      if (!reply) {
        return { ok: false, reason: 'generic' };
      }

      return { ok: true, text: reply };
    } catch {
      window.clearTimeout(timeoutId);
      return { ok: false, reason: 'network' };
    }
  }

  function delay(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  async function handleSendMessage(rawText) {
    const text = String(rawText || '').trim();
    if (!text || state.isBusy) return;

    state.isBusy = true;
    if (!state.hasUserInteracted) {
      state.hasUserInteracted = true;
      setChipsVisible(false);
    }

    chatInputEl.value = '';
    autoResizeInput();
    updateSendButtonState();

    state.messages.push({ role: 'user', content: text });
    createMessageBubble('user', text);

    const typingNode = createTypingIndicator();

    let replyObj = null;
    let fallbackNote = '';
    const connection = getActiveConnection();

    if (connection.mode === 'worker') {
      replyObj = await requestWorkerReply(state.messages, connection.url);
    } else if (connection.mode === 'localhost-session') {
      let result;
      if (connection.proxy && connection.proxy.enabled) {
        result = await requestLocalProxyReply(
          state.messages,
          connection.proxy.url,
          { 'x-local-api-key': connection.key },
          { model: connection.model, provider: connection.provider }
        );
      } else if (connection.provider === 'gemini') {
        result = await requestDirectGeminiReply(state.messages, connection.key, connection.model);
      } else {
        result = await requestDirectGroqReply(state.messages, connection.key, connection.model);
      }

      if (result.ok) {
        replyObj = { text: result.text, includeContactLink: false };
      } else if (result.reason === 'rate-limit') {
        replyObj = { text: getSleepyRateLimitReply(), includeContactLink: false };
      } else {
        fallbackNote = buildLocalApiFailureNotice(result.reason, connection.provider);
      }
    } else if (connection.mode === 'localhost-env') {
      const result = await requestLocalProxyReply(
        state.messages,
        connection.url,
        {},
        { model: connection.model, provider: connection.provider }
      );
      if (result.ok) {
        replyObj = { text: result.text, includeContactLink: false };
      } else if (result.reason === 'rate-limit') {
        replyObj = { text: getSleepyRateLimitReply(), includeContactLink: false };
      } else {
        fallbackNote = buildLocalApiFailureNotice(result.reason, connection.provider);
      }
    }

    if (!replyObj) {
      const simulatedWait = 460 + Math.floor(Math.random() * 210);
      await delay(simulatedWait);
      replyObj = generateLocalReply(text);
    }

    typingNode.remove();

    state.messages.push({ role: 'assistant', content: replyObj.text });
    createMessageBubble('assistant', replyObj.text, {
      includeContactLink: Boolean(replyObj.includeContactLink),
      fallbackNote
    });

    state.isBusy = false;
    updateSendButtonState();
    chatInputEl.focus();
  }

  function resetConversation() {
    state.messages = [
      { role: 'assistant', content: config.initialGreeting }
    ];
    state.isBusy = false;
    state.hasUserInteracted = false;
    state.memory = {
      userName: null,
      lastTopic: null,
      usedReplyIds: [],
      projectLinkShown: false
    };

    messagesEl.innerHTML = '';
    createMessageBubble('assistant', config.initialGreeting, { isInitial: true });
    setChipsVisible(true);
    chatInputEl.value = '';
    autoResizeInput();
    updateSendButtonState();
    chatInputEl.focus();
  }

  // Modal helpers
  function setModalStatus(message, type = '') {
    workerStatusEl.textContent = message;
    workerStatusEl.className = 'iamigo-modal-status';
    if (type === 'error') workerStatusEl.classList.add('iamigo-modal-status--error');
    if (type === 'ok') workerStatusEl.classList.add('iamigo-modal-status--ok');
  }

  function syncModalEnvironmentVisibility() {
    if (!modalTabsEl || !panelLocalhostEl || !footerLocalhostEl) return;

    if (!isLocalhost) {
      modalTabsEl.hidden = true;
      panelLocalhostEl.hidden = true;
      panelLocalhostEl.setAttribute('aria-hidden', 'true');
      footerLocalhostEl.hidden = true;
      if (panelWorkerEl) {
        panelWorkerEl.hidden = false;
        panelWorkerEl.removeAttribute('aria-hidden');
      }
      if (footerWorkerEl) footerWorkerEl.hidden = false;
      if (modalSubtitleEl) {
        modalSubtitleEl.textContent = 'Opcional — para ativar o modo IA Online';
      }
      return;
    }

    modalTabsEl.hidden = false;
    panelLocalhostEl.removeAttribute('aria-hidden');
    if (modalSubtitleEl) {
      modalSubtitleEl.textContent = 'Teste rápido em localhost ou URL pública do Worker';
    }
  }

  function setActiveModalTab(tabName) {
    const resolvedTab = isLocalhost && tabName === 'localhost' ? 'localhost' : 'worker';
    state.activeModalTab = resolvedTab;

    const isLocalTab = resolvedTab === 'localhost';
    if (tabLocalhostEl) {
      tabLocalhostEl.setAttribute('aria-selected', isLocalTab ? 'true' : 'false');
    }
    if (tabWorkerEl) {
      tabWorkerEl.setAttribute('aria-selected', isLocalTab ? 'false' : 'true');
    }
    if (panelLocalhostEl) panelLocalhostEl.hidden = !isLocalTab;
    if (footerLocalhostEl) footerLocalhostEl.hidden = !isLocalTab;
    if (panelWorkerEl) panelWorkerEl.hidden = isLocalTab;
    if (footerWorkerEl) footerWorkerEl.hidden = isLocalTab;

    if (isLocalTab) {
      const proxy = getLocalProxyConfig();
      if (proxy && proxy.hasEnvKey && !getLocalSessionApiKey() && !getActiveWorkerUrl()) {
        setModalStatus('Chave .env detectada pelo dev-server.js! Já está pronta, ou cole outra chave abaixo.', 'ok');
      } else {
        setModalStatus('');
      }
    } else {
      setModalStatus('');
    }
  }

  function setLocalKeyVisibility(visible) {
    if (!localApiKeyInputEl || !toggleLocalKeyBtnEl) return;
    localApiKeyInputEl.type = visible ? 'text' : 'password';
    toggleLocalKeyBtnEl.textContent = visible ? 'Ocultar' : 'Mostrar';
    toggleLocalKeyBtnEl.setAttribute('aria-pressed', visible ? 'true' : 'false');
    toggleLocalKeyBtnEl.setAttribute('aria-label', visible ? 'Ocultar API Key' : 'Mostrar API Key');
  }

  function syncModelWithKeyPrefix(rawKey) {
    if (!localModelInputEl) return;
    const trimmedKey = String(rawKey || '').trim();
    const currentModel = localModelInputEl.value.trim();

    if (/^gsk_/i.test(trimmedKey)) {
      if (!currentModel || currentModel === DEFAULT_GEMINI_MODEL || /^gemini-/i.test(currentModel)) {
        localModelInputEl.value = DEFAULT_GROQ_MODEL;
      }
    } else if (/^AIza/.test(trimmedKey)) {
      if (!currentModel || currentModel === DEFAULT_GROQ_MODEL || /^llama-/i.test(currentModel)) {
        localModelInputEl.value = DEFAULT_GEMINI_MODEL;
      }
    }
  }

  function openWorkerModal() {
    state.lastFocusedBeforeModal = document.activeElement;
    syncModalEnvironmentVisibility();
    workerUrlInputEl.value = safeGetStorage(STORAGE_KEY_WORKER) || config.workerUrl || '';

    if (isLocalhost) {
      const proxy = getLocalProxyConfig();
      const sessionKey = getLocalSessionApiKey();
      if (localApiKeyInputEl) localApiKeyInputEl.value = sessionKey;
      setLocalKeyVisibility(false);

      if (localModelInputEl) {
        let storedModel = '';
        try {
          storedModel = (window.sessionStorage.getItem(STORAGE_KEY_LOCAL_MODEL) || '').trim();
        } catch {
          storedModel = '';
        }
        if (storedModel) {
          localModelInputEl.value = storedModel;
        } else if (sessionKey) {
          localModelInputEl.value = getLocalSessionModel();
        } else {
          localModelInputEl.value = (proxy && proxy.defaultModel) || DEFAULT_GROQ_MODEL;
        }
      }

      if (localProxyHintEl) {
        localProxyHintEl.innerHTML = proxy
          ? 'Proxy ativo via <code>dev-server.js</code> (<code>/api/chat</code>). Você também pode configurar um arquivo <code>.env</code>.'
          : 'Sem <code>dev-server.js</code>: a chamada vai direto para a API do Groq (ou Gemini) usando a chave desta aba.';
      }

      const initialTab = getActiveWorkerUrl() ? 'worker' : 'localhost';
      setActiveModalTab(initialTab);
      modalBackdropEl.hidden = false;
      modalBackdropEl.setAttribute('aria-hidden', 'false');

      if (initialTab === 'localhost' && localApiKeyInputEl) {
        localApiKeyInputEl.focus();
      } else {
        workerUrlInputEl.focus();
      }
    } else {
      setActiveModalTab('worker');
      modalBackdropEl.hidden = false;
      modalBackdropEl.setAttribute('aria-hidden', 'false');
      workerUrlInputEl.focus();
    }
  }

  function closeWorkerModal() {
    setLocalKeyVisibility(false);
    modalBackdropEl.hidden = true;
    modalBackdropEl.setAttribute('aria-hidden', 'true');
    if (state.lastFocusedBeforeModal && typeof state.lastFocusedBeforeModal.focus === 'function') {
      state.lastFocusedBeforeModal.focus();
    }
  }

  function validateWorkerUrlInput(value) {
    const trimmed = String(value || '').trim();
    if (!trimmed) {
      return { valid: true, url: '' };
    }
    if (/^gsk_/i.test(trimmed)) {
      return {
        valid: false,
        error: 'Ops! Isso parece uma API Key do Groq (gsk_...). Nunca cole chaves aqui — informe apenas a URL https://... do Worker.'
      };
    }
    if (/^AIza/.test(trimmed)) {
      return {
        valid: false,
        error: 'Ops! Isso parece uma API Key do Gemini (AIza...). Nunca cole chaves aqui — informe apenas a URL https://... do Worker.'
      };
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { valid: false, error: 'Use uma URL válida começando com https:// (ou http://localhost para testes locais).' };
      }
      return { valid: true, url: parsed.toString().replace(/\/+$/, '') };
    } catch {
      return { valid: false, error: 'URL inválida. Exemplo esperado: https://iamigo-api.seuuser.workers.dev' };
    }
  }

  async function saveAndTestLocalKey() {
    if (!isLocalhost || !localApiKeyInputEl) return;

    const rawKey = localApiKeyInputEl.value.trim();
    if (!rawKey) {
      setModalStatus('Cole sua API Key do Groq (gsk_...) ou Gemini (AIza...) para testar e salvar nesta aba.', 'error');
      localApiKeyInputEl.focus();
      return;
    }

    syncModelWithKeyPrefix(rawKey);
    const typedModel = localModelInputEl ? localModelInputEl.value.trim() : '';
    const provider = detectProviderFromKey(rawKey, typedModel);
    const providerLabel = provider === 'gemini' ? 'Gemini' : 'Groq';
    const rawModel = typedModel || getDefaultModelForProvider(provider);

    setLocalSessionApiKey(rawKey);
    setLocalSessionModel(rawModel);
    if (localModelInputEl) localModelInputEl.value = rawModel;
    updateModeBadge();

    setModalStatus(`Testando conexão com a API do ${providerLabel}...`);

    const proxy = getLocalProxyConfig();
    const testHistory = [{ role: 'user', content: 'Responda apenas: ok' }];
    let result;
    if (proxy && proxy.enabled) {
      result = await requestLocalProxyReply(
        testHistory,
        proxy.url,
        { 'x-local-api-key': rawKey },
        { model: rawModel, provider }
      );
    } else if (provider === 'gemini') {
      result = await requestDirectGeminiReply(testHistory, rawKey, rawModel);
    } else {
      result = await requestDirectGroqReply(testHistory, rawKey, rawModel);
    }

    if (result.ok) {
      if (getActiveWorkerUrl()) {
        setModalStatus('Chave validada e salva nesta aba! Obs.: há uma URL de Worker salva na outra aba com prioridade.', 'ok');
      } else {
        const badgeLabel = provider === 'gemini' ? 'Gemini Online (Localhost)' : 'Groq Online (Localhost)';
        setModalStatus(`Chave validada e salva nesta aba! Modo ${badgeLabel} ativo.`, 'ok');
      }
      return;
    }

    if (result.reason === 'auth') {
      setModalStatus(`Chave salva nesta aba, mas o ${providerLabel} recusou a autenticação. Confira a API Key e o modelo.`, 'error');
    } else if (result.reason === 'rate-limit') {
      setModalStatus(`Chave salva nesta aba! O ${providerLabel} retornou limite temporário (429) agora; se precisar, o chat cai no Modo Amigo Local.`, 'ok');
    } else if (result.reason === 'network') {
      setModalStatus('Chave salva nesta aba, mas não foi possível alcançar a API agora (rede). O chat tentará ao enviar ou usará o Modo Amigo Local.', 'error');
    } else {
      setModalStatus('Chave salva nesta aba, mas a resposta de teste falhou. Confira o nome do modelo ou tente enviar uma mensagem.', 'error');
    }
  }

  async function testWorkerHealth() {
    const check = validateWorkerUrlInput(workerUrlInputEl.value);
    if (!check.valid) {
      setModalStatus(check.error, 'error');
      return;
    }
    if (!check.url) {
      setModalStatus('Informe a URL do Worker primeiro para testar o /health.', 'error');
      return;
    }

    setModalStatus('Testando conexão com o Worker...');
    const healthUrl = `${check.url.replace(/\/chat$/, '')}/health`;

    try {
      const res = await fetch(healthUrl, { method: 'GET' });
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.ok) {
        setModalStatus('Worker online e respondendo corretamente!', 'ok');
      } else {
        setModalStatus(`Worker respondeu com status ${res.status}. Verifique o endpoint.`, 'error');
      }
    } catch {
      setModalStatus('Não foi possível alcançar o Worker (verifique a URL ou CORS).', 'error');
    }
  }

  function bindEvents() {
    chatInputEl.addEventListener('input', () => {
      autoResizeInput();
      updateSendButtonState();
    });

    chatInputEl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        if (!sendBtnEl.disabled) {
          handleSendMessage(chatInputEl.value);
        }
      }
    });

    chatFormEl.addEventListener('submit', (event) => {
      event.preventDefault();
      handleSendMessage(chatInputEl.value);
    });

    if (quickChipsEl) {
      quickChipsEl.addEventListener('click', (event) => {
        const chip = event.target.closest('.iamigo-chip');
        if (!chip) return;
        const prompt = chip.getAttribute('data-prompt') || chip.textContent;
        handleSendMessage(prompt);
      });
    }

    newChatBtnEl.addEventListener('click', resetConversation);
    openModalBtnEl.addEventListener('click', openWorkerModal);
    closeModalBtnEl.addEventListener('click', closeWorkerModal);

    if (tabLocalhostEl) {
      tabLocalhostEl.addEventListener('click', () => setActiveModalTab('localhost'));
    }
    if (tabWorkerEl) {
      tabWorkerEl.addEventListener('click', () => setActiveModalTab('worker'));
    }
    if (modalTabsEl) {
      modalTabsEl.addEventListener('keydown', (event) => {
        if (!isLocalhost) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          const nextTab = state.activeModalTab === 'localhost' ? 'worker' : 'localhost';
          setActiveModalTab(nextTab);
          if (nextTab === 'localhost' && tabLocalhostEl) tabLocalhostEl.focus();
          if (nextTab === 'worker' && tabWorkerEl) tabWorkerEl.focus();
        }
      });
    }

    if (toggleLocalKeyBtnEl && localApiKeyInputEl) {
      toggleLocalKeyBtnEl.addEventListener('click', () => {
        const currentlyHidden = localApiKeyInputEl.type === 'password';
        setLocalKeyVisibility(currentlyHidden);
      });
    }

    if (localApiKeyInputEl) {
      localApiKeyInputEl.addEventListener('input', () => {
        syncModelWithKeyPrefix(localApiKeyInputEl.value);
      });
    }

    if (saveLocalKeyBtnEl) {
      saveLocalKeyBtnEl.addEventListener('click', saveAndTestLocalKey);
    }

    if (clearLocalKeyBtnEl) {
      clearLocalKeyBtnEl.addEventListener('click', () => {
        if (!isLocalhost) return;
        if (localApiKeyInputEl) localApiKeyInputEl.value = '';
        setLocalKeyVisibility(false);
        setLocalSessionApiKey('');
        setLocalSessionModel('');
        const proxy = getLocalProxyConfig();
        if (localModelInputEl) localModelInputEl.value = (proxy && proxy.defaultModel) || DEFAULT_GROQ_MODEL;
        updateModeBadge();
        const connection = getActiveConnection();
        if (connection.mode === 'localhost-env') {
          setModalStatus('Chave desta aba removida. Usando chave do .env via dev-server.js.', 'ok');
        } else {
          setModalStatus('Chave removida desta aba.', 'ok');
        }
      });
    }

    modalBackdropEl.addEventListener('click', (event) => {
      if (event.target === modalBackdropEl) {
        closeWorkerModal();
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !modalBackdropEl.hidden) {
        closeWorkerModal();
      }
    });

    saveWorkerBtnEl.addEventListener('click', () => {
      const check = validateWorkerUrlInput(workerUrlInputEl.value);
      if (!check.valid) {
        setModalStatus(check.error, 'error');
        return;
      }

      safeSetStorage(STORAGE_KEY_WORKER, check.url);
      updateModeBadge();
      if (check.url) {
        setModalStatus('URL salva! Modo IA Online (Worker) ativado.', 'ok');
      } else {
        const connection = getActiveConnection();
        if (connection.mode === 'localhost-session' || connection.mode === 'localhost-env') {
          setModalStatus('URL do Worker limpa. Modo localhost ativo.', 'ok');
        } else {
          setModalStatus('Modo Amigo Local ativado.', 'ok');
        }
      }
    });

    clearWorkerBtnEl.addEventListener('click', () => {
      workerUrlInputEl.value = '';
      safeSetStorage(STORAGE_KEY_WORKER, '');
      updateModeBadge();
      const connection = getActiveConnection();
      if (connection.mode === 'localhost-session' || connection.mode === 'localhost-env') {
        setModalStatus('URL do Worker removida. Modo localhost ativo.', 'ok');
      } else {
        setModalStatus('Voltou para o Modo Amigo Local.', 'ok');
      }
    });

    testWorkerBtnEl.addEventListener('click', testWorkerHealth);
  }

  function init() {
    if (brandNameEl) brandNameEl.textContent = config.brandName;
    if (brandTaglineEl) brandTaglineEl.textContent = config.tagline;

    syncModalEnvironmentVisibility();
    updateModeBadge();
    bindEvents();
    resetConversation();
  }

  init();
})();
