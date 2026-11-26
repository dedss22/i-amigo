/**
 * Configuração pública do frontend da I.Amigo.
 *
 * IMPORTANTE (SEGURANÇA):
 * - Coloque aqui APENAS a URL pública do seu Cloudflare Worker
 *   (exemplo: "https://iamigo-api.seuuser.workers.dev").
 * - NUNCA coloque sua API Key do Gemini neste arquivo ou em qualquer código
 *   do navegador. A chave fica guardada com segurança como Secret lá no Worker!
 * - Enquanto `workerUrl` estiver vazio (""), a I.Amigo funciona em Modo Amigo Local.
 */
window.IAMIGO_CONFIG = {
  workerUrl: "",
  brandName: "I.Amigo",
  tagline: "Sua I.A Amiga!",
  initialGreeting: "Sou I.Amigo, sua I.A Amiga :). Vamos conversar sobre o que hoje?!",
  contactUrl: "https://www.andrecarvalhodev.com.br/contact.html",
  portfolioUrl: "https://www.andrecarvalhodev.com.br"
};
