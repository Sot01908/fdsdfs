import { dataPorExtenso, diaDaSemana, formato, somaDias, somaMeses } from "./horarios.js";
import { maiuscula } from "./nomes.js";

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

// ---------- Datas e horas ----------

/** Troca espaço e hífen por versões que não quebram, para "8 de janeiro", "de 2027" e "sexta-feira" ficarem inteiros na linha. */
const semQuebra = (f) => (data) => f(data)
  .replace(/ de (?!\d)/g, "\u00a0de\u00a0").replace(/ de (?=\d)/, " de\u00a0").replace("-", "\u2011");
export const dataLonga = semQuebra((data) => dataPorExtenso(data));
export const diaEMes = semQuebra(formato({ day: "numeric", month: "long" }));
const mesEAno = formato({ month: "long", year: "numeric" });
export const nomeDoMes = (mes) => mesEAno(`${mes}-01`);
export const vespera = (data) => somaDias(data.slice(0, 10), -1);

/** Volta ao espaço e ao hífen comuns, para o texto que sai do site, como o das mensagens do WhatsApp. */
export const textoPuro = (texto) => texto.replaceAll("\u00a0", " ").replaceAll("\u2011", "-");

export const horas = (n) => `${n} ${n === 1 ? "hora" : "horas"}`;

/** "18:30" vira "18h30" e "09:00" vira "9h". */
export const horaCurta = (hora) => `${Number(hora.slice(0, 2))}h${hora.slice(3) === "00" ? "" : hora.slice(3)}`;

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/**
 * Um mês do calendário, de domingo a sábado, com as setas e a lista dos meses abertos.
 * `celula` desenha cada dia. As semanas que já passaram ficam de fora, para os horários não descerem à toa.
 */
export function montaCalendario({ hoje, ultimoMes, expediente }, mes, celula) {
  const meses = [];
  for (let m = hoje.slice(0, 7); m <= ultimoMes; m = somaMeses(m, 1)) meses.push(m);
  if ($("mes").options[0]?.value !== meses[0]) {
    $("mes").replaceChildren(...meses.map((m) => cria("option", { value: m }, maiuscula(nomeDoMes(m)))));
  }
  $("mes").value = mes;
  for (const [id, passo] of [["mes-antes", -1], ["mes-depois", 1]]) {
    const destino = somaMeses(mes, passo);
    $(id).value = destino;
    $(id).disabled = !meses.includes(destino);
    $(id).setAttribute("aria-label", `Ver ${nomeDoMes(destino)}`);
  }

  const topo = DIAS.map((nome, d) => {
    const periodos = expediente[d];
    return cria("div", { class: "semana", "aria-hidden": "true" },
      cria("b", {}, nome.slice(0, 3)),
      cria("small", {}, periodos ? `${horaCurta(periodos[0][0])}–${horaCurta(periodos[periodos.length - 1][1])}` : "fechado"));
  });
  const domingo = somaDias(hoje, -diaDaSemana(hoje));
  const inicio = domingo > `${mes}-01` ? domingo : `${mes}-01`;
  const dias = [];
  for (let data = inicio; data.startsWith(mes); data = somaDias(data, 1)) {
    const numero = cria("b", {}, String(Number(data.slice(8))));
    dias.push(data < hoje ? cria("div", { class: "dia parado", "aria-hidden": "true" }, numero) : celula(data, numero));
  }
  dias[0].style.gridColumnStart = diaDaSemana(inicio) + 1;
  $("dias").replaceChildren(...topo, ...dias);
  confereLargura();
}

/** Com a letra do celular muito grande, as palavras não cabem em sete colunas: ficam só os números, inteiros. */
function confereLargura() {
  const { classList, children } = $("dias");
  classList.remove("so-numeros");
  classList.toggle("so-numeros", [...children].some((c) => c.scrollWidth > c.clientWidth));
}

/** As setas e a lista guardam em `value` o mês que abrem. */
export function aoMudarMes(acao) {
  $("mes").addEventListener("change", () => acao($("mes").value));
  for (const id of ["mes-antes", "mes-depois"]) $(id).addEventListener("click", () => acao($(id).value));
  new ResizeObserver(confereLargura).observe($("mes").parentElement); // ao aparecer na tela e ao virar o celular
}

export function listaExpediente(expediente) {
  return DIAS.flatMap((nome, d) => [
    cria("dt", {}, nome),
    cria("dd", {}, expediente[d]?.map(([a, b]) => `${horaCurta(a)} às ${horaCurta(b)}`).join(" e ") ?? "fechado"),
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
