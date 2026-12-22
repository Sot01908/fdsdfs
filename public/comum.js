export const $ = (id) => document.getElementById(id);

/** Cria um elemento. O texto entra sempre como texto, nunca como HTML. */
export function cria(tag, atributos = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [nome, valor] of Object.entries(atributos)) {
    if (nome.startsWith("on")) el.addEventListener(nome.slice(2), valor);
    else if (typeof valor === "boolean") el.toggleAttribute(nome, valor);
    else el.setAttribute(nome, valor);
  }
  el.append(...filhos);
  return el;
}

const SEM_CONEXAO = "Sem conexão. Verifique sua internet e tente de novo.";

/** Se a resposta não chegar inteira, o erro vem com `caiu`: o pedido pode ter sido atendido mesmo assim. */
export async function api(rota, corpo) {
  const limite = new AbortController();
  const relogio = setTimeout(() => limite.abort(), 30_000);
  let resposta, dados;
  try {
    resposta = await fetch(`/api/${rota}`, {
      signal: limite.signal,
      ...(corpo && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }),
    });
    dados = await resposta.json().catch((erro) => { if (resposta.ok) throw erro; return {}; });
  } catch {
    throw Object.assign(new Error(SEM_CONEXAO), { caiu: true });
  } finally {
    clearTimeout(relogio);
  }
  if (!resposta.ok) {
    throw Object.assign(new Error(dados.erro ?? "Algo deu errado. Tente de novo."), { status: resposta.status });
  }
  return dados;
}

/** Um valor guardado no navegador. Se ele não deixar guardar, vale só enquanto a página está aberta. */
export function guardado(onde, nome) {
  let atual = null;
  const tenta = (acao) => { try { return acao(window[onde]); } catch { return null; } };
  return {
    le: () => tenta((lugar) => JSON.parse(lugar.getItem(nome))) ?? atual,
    guarda(valor) { atual = valor; tenta((lugar) => lugar.setItem(nome, JSON.stringify(valor))); },
    apaga() { atual = null; tenta((lugar) => lugar.removeItem(nome)); },
  };
}

// ---------- Datas e horas ----------

const formato = (opcoes) => {
  const f = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", ...opcoes });
  return (data) => f.format(new Date(`${data.slice(0, 10)}T00:00:00Z`));
};
/** Troca espaço e hífen por versões que não quebram, para "8 de janeiro" e "sexta-feira" ficarem inteiros na linha. */
const semQuebra = (f) => (data) => f(data).replaceAll(" de ", "\u00a0de\u00a0").replace("-", "\u2011");
export const dataLonga = semQuebra(formato({ weekday: "long", day: "numeric", month: "long" }));
export const diaEMes = semQuebra(formato({ day: "numeric", month: "long" }));
export const mesCurto = (data) => formato({ month: "short" })(data).replace(".", "");
export const diaDaSemana = (data) => new Date(`${data}T00:00:00Z`).getUTCDay();
export const vespera = (data) => new Date(Date.parse(`${data.slice(0, 10)}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);

/** Volta ao espaço e ao hífen comuns, para o texto que sai do site, como o das mensagens do WhatsApp. */
export const textoPuro = (texto) => texto.replaceAll("\u00a0", " ").replaceAll("\u2011", "-");

export const horas = (n) => `${n} ${n === 1 ? "hora" : "horas"}`;

/** "18:30" vira "18h30" e "09:00" vira "9h". */
export const horaCurta = (hora) => `${Number(hora.slice(0, 2))}h${hora.slice(3) === "00" ? "" : hora.slice(3)}`;

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** Cabeçalho e células do calendário: uma coluna para cada dia em que a barbearia abre. */
export function montaCalendario(alvo, expediente, dias, celula) {
  const abertos = Object.keys(expediente).map(Number).sort();
  alvo.style.setProperty("--colunas", abertos.length);
  const topo = abertos.map((d) => {
    const periodos = expediente[d];
    return cria("div", { class: "semana", "aria-hidden": "true" },
      cria("b", {}, DIAS[d].slice(0, 3)),
      `${horaCurta(periodos[0][0])}–${horaCurta(periodos[periodos.length - 1][1])}`);
  });
  const celulas = dias.map((dia, i) => {
    const data = dia.data;
    const mudouMes = i === 0 || dias[i - 1].data.slice(0, 7) !== data.slice(0, 7);
    const el = celula(dia, mudouMes ? mesCurto(data) : "");
    el.style.gridColumn = abertos.indexOf(diaDaSemana(data)) + 1;
    return el;
  });
  alvo.replaceChildren(...topo, ...celulas);
}

export function listaExpediente(expediente) {
  return Object.keys(expediente).sort().flatMap((d) => [
    cria("dt", {}, DIAS[d]),
    cria("dd", {}, expediente[d].map(([a, b]) => `${horaCurta(a)} às ${horaCurta(b)}`).join(" e ")),
  ]);
}

// ---------- Telefone ----------

/** Só os números, sem o zero de "035" nem o 55 do Brasil. */
function digitos(texto) {
  const n = texto.replace(/\D/g, "").replace(/^0+/, "");
  return n.length > 11 && n.startsWith("55") ? n.slice(2).replace(/^0+/, "") : n;
}

export function mascara(texto) {
  const n = digitos(texto).slice(0, 11);
  if (n.length < 3) return n;
  const meio = n.length > 10 ? 7 : 6;
  return `(${n.slice(0, 2)}) ${n.slice(2, meio)}${n.length > meio ? `-${n.slice(meio)}` : ""}`;
}

export function aplicaMascara(campo) {
  // Só mexe no texto quando o cursor está no fim, para não atrapalhar quem corrige no meio.
  campo.addEventListener("input", (e) => {
    const apagando = e.inputType?.startsWith("delete");
    if (!apagando && campo.selectionStart === campo.value.length) campo.value = mascara(campo.value);
  });
  campo.addEventListener("blur", () => { campo.value = mascara(campo.value); });
}

/** Confere nome e telefone antes de enviar. Devolve null e mostra o erro se faltar algo. */
export function leCliente(campoNome, campoTelefone, erro) {
  const nome = campoNome.value.trim();
  const telefone = digitos(campoTelefone.value);
  const faltaNome = nome.length < 2;
  const problema = problemaNoTelefone(telefone);
  campoNome.setAttribute("aria-invalid", faltaNome);
  campoTelefone.setAttribute("aria-invalid", Boolean(problema));
  if (faltaNome || problema) {
    erro.textContent = faltaNome ? "Escreva seu nome." : problema;
    (faltaNome ? campoNome : campoTelefone).focus();
    return null;
  }
  return { nome, telefone };
}

function problemaNoTelefone(n) {
  if (n.length < 10) return "Confira o telefone: precisa do DDD e do número.";
  // Fixo começa com 2 a 5. Com 10 números e outro começo, é um celular incompleto.
  if (n.length === 10 && n[2] > "5") return "Confira o telefone: celular tem 11 números, com o DDD e o 9 na frente.";
  return "";
}

/** Desliga o botão enquanto a ação roda, para um toque duplo não enviar duas vezes. */
export async function ocupado(botao, acao) {
  const rotulo = botao.textContent;
  botao.style.minWidth = `${botao.offsetWidth}px`; // o botão não encolhe quando o texto muda
  const demora = setTimeout(() => { botao.textContent = "Aguarde…"; }, 400);
  botao.disabled = true;
  try { return await acao(); } finally {
    clearTimeout(demora);
    botao.textContent = rotulo;
    botao.style.minWidth = "";
    botao.disabled = false;
  }
}

/** O botão que enviou o formulário. O Safari de antes de 2022 não conta qual foi. */
export const botaoDe = (envio) => envio.submitter ?? envio.target.querySelector("button:not([type=button])");

// O Safari de antes de 2022 também não sabe abrir janelas: nele, vira uma caixa por cima da página.
for (const janela of document.querySelectorAll("dialog")) {
  if (janela.showModal) continue;
  janela.classList.add("solta");
  janela.showModal = () => janela.setAttribute("open", "");
  janela.close = () => janela.removeAttribute("open");
}

// O iPhone só mostra o botão afundando ao toque se a página escutar o toque.
document.addEventListener("touchstart", () => {}, { passive: true });

// ---------- Proteção contra robôs (Cloudflare Turnstile) ----------

// Esta chave é pública; a secreta fica só no Cloudflare. No computador vale a de teste, que sempre aprova.
const CHAVE = ["localhost", "127.0.0.1"].includes(location.hostname) ? "1x00000000000000000000AA" : "0x4AAAAAAG7nUuBhKvJbnHCB";
const VERIFICADOR = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let verificador;
/** Baixa o verificador uma vez só, e só quando alguém começa a preencher. */
const baixaVerificador = () => verificador ??= new Promise((pronto, falha) => {
  document.head.append(cria("script", { src: VERIFICADOR, onload: () => (window.turnstile ? pronto() : falha()), onerror: falha }));
  setTimeout(falha, 20_000);
}).catch(() => {
  verificador = undefined;
  throw new Error(navigator.onLine
    ? "A verificação contra robôs não carregou. Confira a internet, desligue o bloqueador de anúncios ou abra o site em outro navegador."
    : SEM_CONEXAO);
});

/**
 * Protege um formulário. Quase ninguém percebe: a caixinha só aparece em `lugar` quando o Cloudflare desconfia.
 * `prepara` adianta a verificação enquanto a pessoa preenche. `envia` manda o pedido junto com a ficha,
 * que é a prova de que é uma pessoa e vale para um pedido só.
 */
export function protecao(lugar, acao) {
  let id, montando;
  let usada = false;
  let falhou = false;
  let pedeToque = false;
  let fila = Promise.resolve();

  const caixinha = (aberta) => { pedeToque = aberta; lugar.classList.toggle("aberta", aberta); };

  const monta = () => montando ??= baixaVerificador().then(() => {
    id = turnstile.render(lugar, {
      sitekey: CHAVE,
      action: acao,
      appearance: "interaction-only",
      size: lugar.clientWidth < 300 ? "compact" : "flexible",
      theme: "dark",
      language: "pt-br",
      "response-field": false,
      callback: () => { falhou = false; },
      "error-callback": () => { falhou = true; },
      "before-interactive-callback": () => caixinha(true),
      "after-interactive-callback": () => caixinha(false),
    });
  }).catch((erro) => { montando = undefined; throw erro; });

  const recomeca = () => {
    usada = falhou = false;
    caixinha(false);
    turnstile.reset(id);
  };

  // Se a internet caiu no meio da verificação, ela fica parada: recomeça assim que a internet volta.
  addEventListener("online", () => { if (id && !pedeToque && !turnstile.getResponse(id)) recomeca(); });

  async function pegaFicha() {
    await monta();
    if (usada) recomeca();
    let chances = 2;
    let mostrou = false;
    let travou = 20_000; // com sinal ruim, ela pode parar sem avisar; menos que isso atrapalha o 3G lento
    for (let espera = 0; espera < 40_000;) {
      const ficha = turnstile.getResponse(id);
      if (ficha) return ficha;
      if (falhou || espera >= travou) {
        if (chances-- === 0) break;
        recomeca();
        travou = Infinity;
      }
      if (pedeToque && !mostrou) {
        lugar.scrollIntoView({ block: "center" });
        mostrou = true;
      }
      if (!pedeToque) espera += 150; // com a caixinha na tela o tempo não corre: a pessoa marca sem pressa
      await new Promise((passa) => setTimeout(passa, 150));
    }
    throw new Error("A verificação de segurança não terminou. Confira a internet e toque de novo. Se não der, abra o site em outro navegador.");
  }

  async function manda(rota, corpo, repete) {
    const ficha = await pegaFicha();
    try {
      return await api(rota, { ...corpo, ficha });
    } catch (erro) {
      // 403 é ficha recusada. Ela pode ter vencido com o celular bloqueado, então tenta mais uma vez.
      if (erro.status !== 403 || !repete) throw erro;
    } finally {
      usada = true;
    }
    return manda(rota, corpo, false);
  }

  return {
    prepara() {
      monta().then(() => { if (usada) recomeca(); }).catch(() => {}); // se falhar aqui, `envia` tenta de novo e explica
    },
    envia(rota, corpo) {
      const pedido = fila.then(() => manda(rota, corpo, true));
      fila = pedido.catch(() => {});
      return pedido;
    },
  };
}
