/**
 * Configuração pública do frontend da I.Amigo.
 *
 * IMPORTANTE (SEGURANÇA):
 * - Coloque aqui APENAS a URL pública do seu Cloudflare Worker
 *   (exemplo: "https://iamigo-api.seuuser.workers.dev").
 * - NUNCA coloque sua GROQ_API_KEY (gsk_...) ou qualquer chave de API neste arquivo
 *   ou em qualquer código do navegador. A chave fica guardada com segurança como
 *   Secret lá no Cloudflare Worker!
 * - Enquanto `workerUrl` estiver vazio (""), a I.Amigo funciona em Modo Amigo Local
 *   (ou usa o proxy local do `dev-server.js` / aba Teste rápido em localhost).
 */
window.IAMIGO_CONFIG = {
  workerUrl: "https://i-amigo.andrebalbino2.workers.dev",
  brandName: "I.Amigo",
  tagline: "Sua I.A Amiga!",
  initialGreeting: "Sou I.Amigo, sua I.A Amiga :). Vamos conversar sobre o que hoje?!",
  contactUrl: "https://www.andrecarvalhodev.com.br/contact.html",
  portfolioUrl: "https://www.andrecarvalhodev.com.br"
};
