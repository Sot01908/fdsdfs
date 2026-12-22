// Proteção contra robôs (Cloudflare Turnstile).

const CONFERE = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Pergunta ao Cloudflare se a ficha que veio da página é de uma pessoa.
 * A ficha vale uma vez só, por cinco minutos, e só na ação e no endereço em que foi criada.
 * Se o Cloudflare falhar ou demorar, a resposta é não.
 */
export async function ehPessoa({ ficha, acao, site, ip, segredo }) {
  if (typeof ficha !== "string" || !ficha || ficha.length > 2048) return false;
  try {
    const resposta = await fetch(CONFERE, {
      method: "POST",
      body: new URLSearchParams({ secret: segredo, response: ficha, remoteip: ip }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resposta.ok) throw new Error(`siteverify respondeu ${resposta.status}`);
    const r = await resposta.json();
    // Só a chave de teste, usada no computador, não informa a ação e o endereço.
    const daqui = r.metadata?.result_with_testing_key === true || (r.action === acao && r.hostname === site);
    const aprovado = r.success === true && daqui;
    if (!aprovado) console.warn("Turnstile recusou", { acao, erros: r["error-codes"], veio: [r.action, r.hostname] });
    return aprovado;
  } catch (erro) {
    console.error("Turnstile não respondeu", erro);
    return false;
  }
}
