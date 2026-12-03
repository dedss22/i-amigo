<p align="center">
  <img src="./brand/logo.svg" alt="I.Amigo" width="360" />
</p>

# I.Amigo — Sua I.A Amiga!

Assistente conversacional leve, acolhedora e direta ao ponto: ela já abre direto no chat com uma vibe amigável para conversar sobre qualquer assunto — dia a dia, música, filmes, café, estudos, código ou ideias — e só menciona de forma bem sutil que faz parte do estúdio do André (`andrecarvalhodev.com.br`) caso a pessoa pergunte ou traga a ideia de criar um site, sistema, app ou automação.

---

## Como testar agora em Localhost (2 formas fáceis)

> **Pré-requisito:** [Node.js 18+](https://nodejs.org) (zero instalação de pacotes `npm`!). O arquivo `.env` já está protegido no `.gitignore` para nunca vazar sua chave no GitHub.

### Passo 0 — Pegue sua API Key grátis da Groq (`gsk_...`)
1. Acesse [`https://console.groq.com/keys`](https://console.groq.com/keys) e faça login.
2. Clique em **Create API Key**, dê um nome (ex.: `i-amigo`) e copie a chave (`gsk_...`).
   *(O modelo padrão usado é o `openai/gpt-oss-120b`, rápido e gratuito no Free Tier da Groq, com fallback automático para `openai/gpt-oss-20b` / `llama-3.1-8b-instant`.)*

### Forma 1 — Direto pela interface (sem criar `.env`)
1. Rode `node dev-server.js` (ou dê **2 cliques** em [`iniciar-local.bat`](./iniciar-local.bat) no Windows).
2. Abra `http://localhost:4321` no navegador.
3. Clique em **Conectar API** no topo -> aba **Teste rápido (Localhost)** e cole sua API Key da Groq (`gsk_...`).
   *(A chave fica salva apenas na aba atual do navegador em `sessionStorage`, nunca vai para o repositório e nunca aparece no site publicado. O proxy local também aceita chave `AIza...` do Gemini como fallback.)*

### Forma 2 — Usando arquivo `.env`
1. Copie [`.env.example`](./.env.example) para `.env` na raiz do projeto.
2. Abra o `.env` e cole sua chave em `GROQ_API_KEY=gsk_...`.
3. Rode `node dev-server.js` (ou `npm start` / `iniciar-local.bat`) e acesse `http://localhost:4321`.

> Em ambos os casos, se não houver chave configurada, a I.Amigo continua funcionando normalmente em **Modo Amigo Local**.

---

## Estrutura do projeto

- `index.html`, `src/styles.css`, `src/iamigo.js` — Interface do chat, **Modo Amigo Local** e aba de teste rápido exclusiva para `localhost`.
- `src/config.js` — Configuração pública do frontend (onde entra **apenas** a URL pública do Cloudflare Worker para produção).
- `dev-server.js` — Servidor local em Node.js puro (porta `4321`), lê `.env`/`.dev.vars`, protege arquivos sensíveis com `404` e expõe `/api/health` e `/api/chat` (Groq padrão + fallback Gemini).
- `.env.example`, `package.json`, `iniciar-local.bat` — Modelo de variáveis locais (`GROQ_API_KEY`, `GROQ_MODEL`, `PORT`), atalhos `npm start`/`npm run dev` e inicializador rápido para Windows.
- `worker/worker.js` — Proxy seguro em Cloudflare Workers (ES Module sem dependências) que protege sua chave e conversa com a API da Groq (com fallback opcional para Gemini se só houver `GEMINI_API_KEY`).
- `worker/wrangler.toml` — Configuração do Worker (`iamigo-api`) caso queira publicar via Wrangler CLI.

---

## Como ativar a IA online grátis com Groq + Cloudflare Worker

> Você pode testar tudo primeiro sem configurar nada (o **Modo Amigo Local** já responde na hora). Quando quiser ligar a **I.Amigo Online com Groq** grátis em produção, siga os 3 passos abaixo.

### Passo 1 — Gerar a API Key grátis na Groq

1. Acesse [console.groq.com/keys](https://console.groq.com/keys) e faça login.
2. Crie uma nova chave e copie o valor (`gsk_...`).
3. Guarde em um local seguro (**nunca** cole essa chave no frontend nem faça commit dela no Git).

---

### Passo 2 — Criar o Worker `iamigo-api` no Cloudflare Dashboard

> Criar um Worker novo na sua conta Cloudflare é totalmente isolado e **não afeta nenhum outro projeto ou site seu**.

1. Acesse o [Cloudflare Dashboard](https://dash.cloudflare.com/) -> menu **Compute (Workers)** -> **Workers & Pages**.
2. Clique em **Create** -> **Create Worker** (ou **Start with Hello World!**).
3. Dê o nome **`iamigo-api`** e clique em **Deploy**.
4. Clique em **Edit code**, apague o código de exemplo e cole todo o conteúdo de [`worker/worker.js`](./worker/worker.js).
5. Clique em **Deploy** para salvar o código.
6. Agora cadastre sua chave da Groq com segurança como **Secret**:
   - Vá na aba **Settings** do Worker `iamigo-api`.
   - Abra **Variables and Secrets** -> clique em **Add**.
   - Em **Type**, selecione **Secret** (obrigatório para não expor a chave!).
   - Em **Variable name**, digite `GROQ_API_KEY`.
   - Em **Value**, cole a API Key `gsk_...` gerada na Groq e clique em **Deploy / Save**.
7. *(Opcional)* Se quiser trocar o modelo padrão (`openai/gpt-oss-120b`) ou liberar outro domínio no CORS, adicione variáveis do tipo **Text** chamadas `GROQ_MODEL` (ex.: `openai/gpt-oss-20b` ou `llama-3.1-8b-instant`) ou `ALLOWED_ORIGINS` (separadas por vírgula). *(O Worker também aceita fallback `GEMINI_API_KEY` caso não exista `GROQ_API_KEY`.)*
8. Teste se o Worker responde abrindo `https://iamigo-api.<seu-subdominio>.workers.dev/health` no navegador — deve retornar:
   ```json
   {
     "ok": true,
     "service": "i-amigo-worker",
     "provider": "groq",
     "defaultModel": "openai/gpt-oss-120b"
   }
   ```

*(Alternativa via terminal com Wrangler, se preferir)*:
```bash
cd worker
npx wrangler secret put GROQ_API_KEY
npx wrangler deploy
```

---

### Passo 3 — Ligar a URL no `src/config.js` e publicar grátis

1. Abra [`src/config.js`](./src/config.js) e coloque a URL pública do seu Worker em `workerUrl`:
   ```js
   workerUrl: "https://iamigo-api.seuuser.workers.dev",
   ```
   > **Atenção:** aqui vai **somente** a URL `.workers.dev`, **nunca** a `GROQ_API_KEY`.
2. Publique o frontend gratuitamente usando uma destas opções:
   - **GitHub Pages:** envie o repositório para o GitHub e ative em **Settings -> Pages -> Deploy from a branch (`main` / root)**.
   - **Cloudflare Pages:** em **Workers & Pages -> Create -> Pages**, conecte o repositório (sem comando de build, diretório raiz `.`).

Pronto! Ao abrir o site publicado, o selo no topo mudará para **IA Online (Worker)** e o chat passará a conversar direto pela sua API da Groq protegida no Worker.

---

## Contrato da API do Worker (`worker/worker.js`)

- `GET /health` -> `200 OK`
  ```json
  {
    "ok": true,
    "service": "i-amigo-worker",
    "provider": "groq",
    "defaultModel": "openai/gpt-oss-120b",
    "routes": ["GET /health", "POST /chat", "POST /chess"]
  }
  ```
- `POST /` ou `POST /chat`
  - Request:
    ```json
    {
      "messages": [
        { "role": "user", "text": "Oi! Tudo bem?" }
      ],
      "lang": "pt"
    }
    ```
    *(Aceita `role`: `"user"`, `"assistant"` ou `"model"`, e texto no campo `text` ou `content`. O campo opcional `lang` aceita `"pt"` (padrão) ou `"en"` para ativar a persona dedicada exclusivamente ao inglês, inclusive na mensagem de limite `429`. Também aceita `"mode": "chess-coach"` para compatibilidade retroativa com o Coach de xadrez.)*
  - Response `200 OK`:
    ```json
    {
      "reply": "Oi! Tudo ótimo por aqui...",
      "provider": "groq",
      "model": "openai/gpt-oss-120b"
    }
    ```
  - Response `429 Too Many Requests` (quando o Free Tier atingir limite temporário):
    ```json
    {
      "reply": "...",
      "rateLimited": true,
      "provider": "groq",
      "model": "openai/gpt-oss-120b"
    }
    ```
- `POST /chess` (Coach de xadrez do **i.chess**, gratuito e sem CTA comercial)
  - Request:
    ```json
    {
      "lang": "pt",
      "event": "hint",
      "phase": "opening",
      "playerColor": "white",
      "botLevel": "intermediate",
      "recentMoves": ["e4", "e5", "Nf3", "Nc6"],
      "engine": {
        "bestMoveSan": "Bb5",
        "bestMoveUci": "f1b5",
        "ponderSan": "a6",
        "pvSan": ["Bb5", "a6", "Ba4"],
        "scoreType": "cp",
        "scoreValue": 32,
        "deltaCp": 0,
        "userMoveSan": "Nf3"
      },
      "question": "Por que esse lance é bom?"
    }
    ```
    *(Aceita `lang`: `"pt"` | `"en"`, `event`: `"hint"` | `"move_review"` | `"game_over"` | `"chat"`, além de campos da engine aninhados em `engine` ou na raiz.)*
  - Response `200 OK`:
    ```json
    {
      "reply": "Bb5 desenvolve o bispo pressionando o cavalo...",
      "event": "hint",
      "provider": "groq",
      "model": "openai/gpt-oss-120b"
    }
    ```
  - Testes locais do Worker: `node --test tests/chess-worker.test.mjs`
