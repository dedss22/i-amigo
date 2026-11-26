(() => {
  'use strict';

  const STORAGE_KEY_WORKER = 'iamigo_worker_url';

  const DEFAULT_CONFIG = {
    workerUrl: '',
    brandName: 'I.Amigo',
    tagline: 'Sua I.A Amiga!',
    initialGreeting: 'Sou I.Amigo, sua I.A Amiga :). Vamos conversar sobre o que hoje?!',
    contactUrl: 'https://www.andrecarvalhodev.com.br/contact.html',
    portfolioUrl: 'https://www.andrecarvalhodev.com.br'
  };

  const rawConfig = (typeof window !== 'undefined' && window.IAMIGO_CONFIG) || {};
  const config = {
    workerUrl: typeof rawConfig.workerUrl === 'string' ? rawConfig.workerUrl.trim() : DEFAULT_CONFIG.workerUrl,
    brandName: rawConfig.brandName || DEFAULT_CONFIG.brandName,
    tagline: rawConfig.tagline || DEFAULT_CONFIG.tagline,
    initialGreeting: rawConfig.initialGreeting || DEFAULT_CONFIG.initialGreeting,
    contactUrl: rawConfig.contactUrl || DEFAULT_CONFIG.contactUrl,
    portfolioUrl: rawConfig.portfolioUrl || DEFAULT_CONFIG.portfolioUrl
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
  const closeModalBtnEl = document.getElementById('btn-close-modal');
  const workerUrlInputEl = document.getElementById('worker-url-input');
  const workerStatusEl = document.getElementById('worker-modal-status');
  const saveWorkerBtnEl = document.getElementById('btn-save-worker');
  const testWorkerBtnEl = document.getElementById('btn-test-worker');
  const clearWorkerBtnEl = document.getElementById('btn-clear-worker');

  // Conversation State
  const state = {
    messages: [],
    isBusy: false,
    hasUserInteracted: false,
    lastFocusedBeforeModal: null,
    memory: {
      userName: null,
      lastTopic: null,
      usedReplyIds: [],
      projectLinkShown: false
    }
  };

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

  function updateModeBadge() {
    const activeUrl = getActiveWorkerUrl();
    const isOnline = Boolean(activeUrl);

    modeBadgeEl.classList.toggle('iamigo-badge--online', isOnline);
    modeBadgeEl.classList.toggle('iamigo-badge--local', !isOnline);
    modeBadgeTextEl.textContent = isOnline ? 'Gemini Flash Online' : 'Modo Amigo Local';
    modeBadgeEl.title = isOnline
      ? 'Conectado via Cloudflare Worker'
      : 'Conversando localmente no navegador';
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

  async function requestWorkerReply(history) {
    const workerUrl = getActiveWorkerUrl();
    if (!workerUrl) return null;

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 18000);

    try {
      const payload = {
        messages: history.slice(-16).map((msg) => ({
          role: msg.role,
          content: msg.content
        }))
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

      if (response.status === 429) {
        return null;
      }

      const data = await response.json().catch(() => null);
      if (!response.ok || !data || data.rateLimited || typeof data.reply !== 'string' || !data.reply.trim()) {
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
    const workerUrl = getActiveWorkerUrl();

    if (workerUrl) {
      replyObj = await requestWorkerReply(state.messages);
    }

    if (!replyObj) {
      const simulatedWait = 460 + Math.floor(Math.random() * 210);
      await delay(simulatedWait);
      replyObj = generateLocalReply(text);
    }

    typingNode.remove();

    state.messages.push({ role: 'assistant', content: replyObj.text });
    createMessageBubble('assistant', replyObj.text, {
      includeContactLink: Boolean(replyObj.includeContactLink)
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

  function openWorkerModal() {
    state.lastFocusedBeforeModal = document.activeElement;
    workerUrlInputEl.value = safeGetStorage(STORAGE_KEY_WORKER) || config.workerUrl || '';
    setModalStatus('');
    modalBackdropEl.hidden = false;
    modalBackdropEl.setAttribute('aria-hidden', 'false');
    workerUrlInputEl.focus();
  }

  function closeWorkerModal() {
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
    if (/^AIza[0-9A-Za-z_-]{10,}/.test(trimmed)) {
      return {
        valid: false,
        error: 'Ops! Isso parece uma API Key do Google. Nunca cole chaves aqui — use apenas a URL https://... do Worker.'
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
        setModalStatus('URL salva! Modo Gemini Flash Online ativado.', 'ok');
      } else {
        setModalStatus('Modo Amigo Local ativado.', 'ok');
      }
    });

    clearWorkerBtnEl.addEventListener('click', () => {
      workerUrlInputEl.value = '';
      safeSetStorage(STORAGE_KEY_WORKER, '');
      updateModeBadge();
      setModalStatus('Voltou para o Modo Amigo Local.', 'ok');
    });

    testWorkerBtnEl.addEventListener('click', testWorkerHealth);
  }

  function init() {
    if (brandNameEl) brandNameEl.textContent = config.brandName;
    if (brandTaglineEl) brandTaglineEl.textContent = config.tagline;

    updateModeBadge();
    bindEvents();
    resetConversation();
  }

  init();
})();
