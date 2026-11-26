# I.Amigo — Sua I.A Amiga!

Assistente conversacional leve, acolhedora e direta ao ponto: ela já abre direto no chat com uma vibe amigável para conversar sobre qualquer assunto — dia a dia, música, filmes, café, estudos, código ou ideias — e só menciona de forma bem sutil que faz parte do estúdio do André (`andrecarvalhodev.com.br`) caso a pessoa pergunte ou traga a ideia de criar um site, sistema, app ou automação.

---

## Como testar agora em Localhost (2 formas fáceis)

> **Pré-requisito:** [Node.js 18+](https://nodejs.org) (zero instalação de pacotes `npm`!). O arquivo `.env` já está protegido no `.gitignore` para nunca vazar sua chave no GitHub.

### Forma 1 — Direto pela interface (sem criar `.env`)
1. Rode `node dev-server.js` (ou dê **2 cliques** em [`iniciar-local.bat`](./iniciar-local.bat) no Windows).
2. Abra `http://localhost:4321` no navegador.
3. Clique em **Conectar API** no topo -> aba **Teste rápido (Localhost)** e cole sua API Key do Google AI Studio (`AIza...`).
   *(A chave fica salva apenas na aba atual do navegador em `sessionStorage`, nunca vai para o repositório e nunca aparece no site publicado.)*

### Forma 2 — Usando arquivo `.env`
1. Copie [`.env.example`](./.env.example) para `.env` na raiz do projeto.
2. Abra o `.env` e cole sua chave em `GEMINI_API_KEY=...`.
3. Rode `node dev-server.js` (ou `npm start` / `iniciar-local.bat`) e acesse `http://localhost:4321`.

> Em ambos os casos, se não houver chave configurada, a I.Amigo continua funcionando normalmente em **Modo Amigo Local**.

---

## Estrutura do projeto

- `index.html`, `src/styles.css`, `src/iamigo.js` — Interface do chat, **Modo Amigo Local** e aba de teste rápido exclusiva para `localhost`.
- `src/config.js` — Configuração pública do frontend (onde entra **apenas** a URL pública do Cloudflare Worker para produção).
- `dev-server.js` — Servidor local em Node.js puro (porta `4321`), lê `.env`/`.dev.vars`, protege arquivos sensíveis com `404` e expõe `/api/health` e `/api/chat`.
- `.env.example`, `package.json`, `iniciar-local.bat` — Modelo de variáveis locais, atalhos `npm start`/`npm run dev` e inicializador rápido para Windows.
- `worker/worker.js` — Proxy seguro em Cloudflare Workers (ES Module sem dependências) que protege sua chave e conversa com a Gemini API Free Tier.
- `worker/wrangler.toml` — Configuração do Worker (`iamigo-api`) caso queira publicar via Wrangler CLI.

---

## Como ativar a IA online grátis (passo a passo)

> Você pode testar tudo primeiro sem configurar nada (o **Modo Amigo Local** já responde na hora). Quando quiser ligar o **Gemini Flash Online** grátis, siga os 3 passos abaixo.

### Passo 1 — Gerar a API Key Free Tier no Google AI Studio

1. Acesse [aistudio.google.com](https://aistudio.google.com) e faça login com sua conta Google.
2. No menu lateral, clique em **Get API key** -> **Create API key**.
3. Copie a chave gerada e guarde em um local seguro (**nunca** cole essa chave no frontend nem faça commit dela no Git).

---

### Passo 2 — Criar o Worker `iamigo-api` no Cloudflare Dashboard

> Criar um Worker novo na sua conta Cloudflare é totalmente isolado e **não afeta nenhum outro projeto ou site seu**.

1. Acesse o [Cloudflare Dashboard](https://dash.cloudflare.com/) -> menu **Compute (Workers)** -> **Workers & Pages**.
2. Clique em **Create** -> **Create Worker** (ou **Start with Hello World!**).
3. Dê o nome **`iamigo-api`** e clique em **Deploy**.
4. Clique em **Edit code**, apague o código de exemplo e cole todo o conteúdo de [`worker/worker.js`](./worker/worker.js).
5. Clique em **Deploy** para salvar o código.
6. Agora cadastre sua chave com segurança:
   - Vá na aba **Settings** do Worker `iamigo-api`.
   - Abra **Variables and Secrets** -> clique em **Add**.
   - Em **Type**, selecione **Secret** (muito importante!).
   - Em **Variable name**, digite `GEMINI_API_KEY`.
   - Em **Value**, cole a API Key gerada no Google AI Studio e clique em **Deploy / Save**.
7. *(Opcional)* Se quiser trocar o modelo padrão (`gemini-3.8-flash`) ou liberar outro domínio no CORS, adicione variáveis do tipo **Text** chamadas `GEMINI_MODEL` (ex.: `gemini-3.5-flash-lite` para maior limite diário no Free Tier) ou `ALLOWED_ORIGINS` (separadas por vírgula).
8. Teste se o Worker responde abrindo `https://iamigo-api.<seu-subdominio>.workers.dev/health` no navegador — deve retornar:
   ```json
   { "ok": true, "service": "i-amigo-worker" }
   ```

*(Alternativa via terminal com Wrangler, se preferir)*:
```bash
cd worker
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```

---

### Passo 3 — Ligar a URL no `src/config.js` e publicar grátis

1. Abra [`src/config.js`](./src/config.js) e coloque a URL pública do seu Worker em `workerUrl`:
   ```js
   workerUrl: "https://iamigo-api.seuuser.workers.dev",
   ```
   > **Atenção:** aqui vai **somente** a URL `.workers.dev`, **nunca** a `GEMINI_API_KEY`.
2. Publique o frontend gratuitamente usando uma destas opções:
   - **GitHub Pages:** envie o repositório para o GitHub e ative em **Settings -> Pages -> Deploy from a branch (`main` / root)**.
   - **Cloudflare Pages:** em **Workers & Pages -> Create -> Pages**, conecte o repositório (sem comando de build, diretório raiz `.`).

Pronto! Ao abrir o site publicado, o selo no topo mudará para **Gemini Flash Online** e o chat passará a conversar direto pela sua API protegida no Worker.

---

## Contrato da API do Worker (`worker/worker.js`)

- `GET /health` -> `200 OK`
  ```json
  { "ok": true, "service": "i-amigo-worker" }
  ```
- `POST /` ou `POST /chat`
  - Request:
    ```json
    {
      "messages": [
        { "role": "user", "text": "Oi! Tudo bem?" }
      ]
    }
    ```
    *(Aceita `role`: `"user"`, `"assistant"` ou `"model"`, e texto no campo `text` ou `content`.)*
  - Response `200 OK`:
    ```json
    { "reply": "Oi! Tudo ótimo por aqui...", "model": "gemini-3.8-flash" }
    ```
  - Response `429 Too Many Requests` (quando o Free Tier atingir limite temporário):
    ```json
    { "reply": "...", "rateLimited": true, "model": "gemini-3.8-flash" }
    ```
