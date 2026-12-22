import {
  $, api, aplicaMascara, botaoDe, cria, dataLonga, diaEMes, guardado, horas, mascara, montaCalendario, ocupado, protecao, textoPuro,
  vespera,
} from "./comum.js";

const robo = protecao($("robo"), "painel");
let agenda;
let desenhado = "";
let dia = null;

const hora = (quando) => quando.slice(11);
const ehInteiro = (b) => b.inicio.endsWith("00:00") && b.fim.endsWith("00:00");
const doDia = (lista, data) => lista.filter((x) => x.inicio < `${data} 24:00` && x.fim > `${data} 00:00`);

function mostraDias() {
  montaCalendario($("dias"), agenda.expediente, agenda.dias.map((data) => ({ data })), ({ data }, mes) => {
    const total = doDia(agenda.agendamentos, data).length;
    const fechado = agenda.bloqueios.some((b) => b.inicio <= `${data} 00:00` && b.fim > `${data} 24:00`);
    const clientes = total === 1 ? "1 cliente" : total ? `${total} clientes` : "";
    const texto = clientes || (fechado ? "fechado" : "livre");
    const estado = `${data === agenda.hoje ? "hoje" : ""} ${fechado ? "parado" : ""}`;
    return cria("label", { class: `opcao dia ${estado}` },
      cria("input", {
        type: "radio", name: "dia", value: data, checked: data === dia, "aria-label": `${dataLonga(data)}, ${texto}`,
        onchange: () => escolheDia(data),
      }),
      cria("b", {}, String(Number(data.slice(8))), ...(mes ? [cria("i", {}, ` ${mes}`)] : [])),
      cria("small", {}, texto));
  });
}

function mostraDia() {
  const clientes = doDia(agenda.agendamentos, dia);
  const bloqueios = doDia(agenda.bloqueios, dia);
  const atendidos = clientes.filter(jaSaiu).length;
  $("titulo-dia").textContent = `${dia === agenda.hoje ? "Hoje, " : ""}${dataLonga(dia)}`;
  $("contagem").textContent = (clientes.length > 1 ? `${clientes.length} clientes marcados` : `${clientes.length || "Nenhum"} cliente marcado`)
    + (atendidos ? `, ${atendidos} já ${atendidos === 1 ? "atendido" : "atendidos"}` : "");
  $("dia-antes").disabled = dia === agenda.dias[0];
  $("dia-depois").disabled = dia === agenda.dias[agenda.dias.length - 1];
  $("lista").replaceChildren(
    ...[...bloqueios.map((b) => [b.inicio, itemBloqueio(b)]), ...clientes.map((a) => [a.inicio, itemCliente(a)])]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([, el]) => el),
  );
}

function escolheDia(data) {
  dia = data;
  $("de").value = $("ate").value = data;
  mostraDia();
  // No celular, os clientes do dia ficam acima do calendário.
  if ($("agenda").getBoundingClientRect().top < 0) $("agenda").scrollIntoView();
}

const andaDia = (passo) => () => {
  escolheDia(agenda.dias[agenda.dias.indexOf(dia) + passo]);
  document.querySelector(`#dias input[value="${dia}"]`).checked = true;
};
$("dia-antes").addEventListener("click", andaDia(-1));
$("dia-depois").addEventListener("click", andaDia(1));

/** Botão que pede confirmação antes de agir. */
function botaoComPergunta(rotulo, confirma, acao, lugarDoErro) {
  const caixa = cria("div", { class: "acoes" });
  const pede = cria("button", { class: "botao", type: "button", onclick: () => {
    const sim = cria("button", { class: "botao", type: "button" }, confirma);
    sim.addEventListener("click", () => ocupado(sim, () => tenta(acao, lugarDoErro)));
    caixa.replaceChildren(sim, cria("button", { class: "botao", type: "button", onclick: () => caixa.replaceChildren(pede) }, "Voltar"));
    sim.focus();
  } }, rotulo);
  caixa.append(pede);
  return caixa;
}

const jaEntrou = (a) => a.inicio <= agenda.agora;
const jaSaiu = (a) => a.fim <= agenda.agora;
const temWhatsApp = (telefone) => telefone.length === 11; // fixo tem 10 números

/** Abre a conversa no WhatsApp, com o recado já escrito se houver um. No fixo, faz a ligação. */
const contato = (telefone, recado = "") => (temWhatsApp(telefone)
  ? { href: `https://wa.me/55${telefone}${recado && `?text=${encodeURIComponent(recado)}`}`, target: "_blank", rel: "noreferrer" }
  : { href: `tel:+55${telefone}` });

function linkDoTelefone({ nome, telefone }) {
  const numero = mascara(telefone);
  return cria("a", {
    ...contato(telefone), "aria-label": `${temWhatsApp(telefone) ? "WhatsApp de" : "Ligar para"} ${nome}, ${numero}`,
  }, numero);
}

function itemCliente(a) {
  return cria("li", { class: jaSaiu(a) ? "passou" : "" },
    cria("span", { class: "relogio" }, hora(a.inicio)),
    cria("div", { class: "texto" },
      cria("b", {}, a.nome),
      `${a.servico}, até\u00a0${hora(a.fim)}`,
      ...(a.telefone ? [cria("br"), linkDoTelefone(a)] : [])),
    jaEntrou(a)
      ? botaoComPergunta("Faltou", "Sim, faltou", () => api("painel/cancelar", { id: a.id }))
      : botaoComPergunta("Cancelar", "Sim, cancelar", () => cancela([a])));
}

function itemBloqueio(b) {
  const [de, ate] = [b.inicio.slice(0, 10), vespera(b.fim)];
  const quando = !ehInteiro(b) ? `Das ${hora(b.inicio)} às ${hora(b.fim)}`
    : de === ate ? "Dia inteiro" : `De ${diaEMes(de)} a ${diaEMes(ate)}`;
  return cria("li", {},
    cria("div", { class: "texto fechado" }, cria("b", {}, b.motivo ? `Fechado: ${b.motivo}` : "Fechado"), quando),
    botaoComPergunta("Liberar", "Sim, liberar", () => api("painel/liberar", { id: b.id })));
}

/** O que muda a tela. A hora fica de fora: senão, a cada minuto a tela se refaria e fecharia uma pergunta aberta. */
const resumoDaTela = ({ agora, livres, ...resto }) =>
  JSON.stringify([resto, resto.agendamentos.filter((a) => a.inicio <= agora).length, resto.agendamentos.filter((a) => a.fim <= agora).length]);

async function carrega() {
  agenda = await api("painel/agenda");
  $("sem-internet").textContent = "";
  const resumo = resumoDaTela(agenda);
  if (resumo === desenhado) return;
  desenhado = resumo;
  if (agenda.dias.includes(dia)) mostraDia();
  else escolheDia(agenda.dias[0]);
  mostraDias();
  mostraFechamentos();
  mostraAvisar();
  mostraZap();
}

// ---------- Marcar quem ligou ou chegou sem hora ----------

const OUTRO = "outro";

function abreNovo() {
  $("novo-dia").textContent = dataLonga(dia);
  $("novo-servico").replaceChildren(...agenda.servicos.map((s) => cria("option", { value: s.id }, s.nome)));
  $("novo-nome").value = $("novo-telefone").value = $("novo-erro").textContent = "";
  $("novo-hora").replaceChildren();
  // Quem chegou sem hora costuma sentar agora: já vem a hora atual, sem os minutos quebrados.
  $("novo-outra").value = dia === agenda.hoje ? `${agenda.agora.slice(11, 15)}${agenda.agora[15] < "5" ? 0 : 5}` : "";
  mostraLivres();
  $("novo").showModal();
}

function mostraLivres() {
  const campo = $("novo-hora");
  const antes = campo.value;
  const livres = agenda.livres[dia][$("novo-servico").value];
  campo.replaceChildren(...livres.map((h) => cria("option", { value: h }, h)), cria("option", { value: OUTRO }, "Outra hora"));
  if (antes === OUTRO || livres.includes(antes)) campo.value = antes;
  mostraOutra();
}

const mostraOutra = () => { $("campo-outra").hidden = $("novo-hora").value !== OUTRO; };

$("abrir-novo").addEventListener("click", abreNovo);
$("fechar-novo").addEventListener("click", () => $("novo").close());
$("novo-servico").addEventListener("change", mostraLivres);
$("novo-hora").addEventListener("change", mostraOutra);
aplicaMascara($("novo-telefone"));

$("marcar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const escolhida = $("novo-hora").value;
  await ocupado(botaoDe(e), () => tenta(async () => {
    await api("painel/marcar", {
      data: dia,
      hora: escolhida === OUTRO ? $("novo-outra").value : escolhida,
      servico: $("novo-servico").value,
      nome: $("novo-nome").value,
      telefone: $("novo-telefone").value,
    });
    $("novo").close();
  }, $("novo-erro")));
});

// ---------- Cancelar e avisar ----------

/** Quem foi cancelado e ainda não sabe. Fica guardado na aba porque, ao voltar do WhatsApp, o celular pode recarregar a página. */
const avisar = guardado("sessionStorage", "avisar");
const guardados = () => avisar.le() ?? [];
const semEste = (id) => guardados().filter((a) => a.id !== id);
const faltaAvisar = () => guardados().filter((a) => !agenda.agendamentos.some((b) => b.id === a.id));

async function cancela(clientes) {
  for (const a of clientes) {
    // Guarda antes de pedir: se a internet cair no meio, o horário pode ter sido cancelado mesmo assim.
    if (a.telefone) avisar.guarda([...semEste(a.id), a]);
    try { await api("painel/cancelar", { id: a.id }); } catch (erro) {
      if (!erro.caiu) avisar.guarda(semEste(a.id));
      throw erro;
    }
  }
}

function avisou(id) {
  avisar.guarda(semEste(id));
  mostraAvisar();
}

function mostraAvisar() {
  const lista = faltaAvisar();
  $("avisar").hidden = !lista.length;
  $("avisar-lista").replaceChildren(...lista.map((a) => {
    const quando = `${dataLonga(a.inicio)}, às\u00a0${hora(a.inicio)}`;
    const recado = `Oi, ${a.nome.split(" ")[0]}! Aqui é a Daiane, da Brooklyn Barbearia. Precisei cancelar seu horário de ${quando}. `
      + `Para escolher outro: ${agenda.site}`;
    const chama = temWhatsApp(a.telefone) ? "Avisar no WhatsApp" : "Ligar";
    return cria("li", {},
      cria("div", { class: "texto" }, cria("b", {}, a.nome), `Cancelado: ${quando}`),
      cria("div", { class: "acoes" },
        cria("a", { class: "botao", ...contato(a.telefone, textoPuro(recado)), "aria-label": `${chama}: ${a.nome}` }, chama),
        cria("button", { class: "botao", type: "button", "aria-label": `Já avisei: ${a.nome}`, onclick: () => avisou(a.id) }, "Já avisei")));
  }));
}

// ---------- Mensagens no WhatsApp ----------

const SITUACAO = {
  APPROVED: "Aprovada",
  PENDING: "Esperando a Meta aprovar",
  IN_APPEAL: "Esperando a Meta aprovar",
  REJECTED: "A Meta recusou o texto",
  PAUSED: "A Meta pausou, porque muita gente bloqueou ou denunciou",
  DISABLED: "A Meta desativou, porque muita gente bloqueou ou denunciou",
  MAIS_CARO: "A Meta considerou propaganda, que custa bem mais. Parada para não gastar",
};

/** Só aparece depois que as chaves do WhatsApp estão no Cloudflare. */
function mostraZap() {
  const zap = agenda.whatsapp;
  $("zap").hidden = !zap;
  if (!zap) return;
  const esperando = Object.values(zap.modelos).some((m) => SITUACAO[m] === SITUACAO.PENDING);
  $("zap-estado").textContent = !zap.ligado ? "Desligadas. Ninguém recebe nada."
    : zap.saindo ? `Ligadas, saindo do número ${zap.numero}.`
    : esperando && !zap.problema ? "Quase lá. A Meta costuma aprovar os textos em minutos, no máximo em um dia. Depois disso, as mensagens começam sozinhas."
    : "Paradas.";
  const { total, motivo } = zap.falhas;
  $("zap-problema").textContent = zap.problema
    || (total ? `${total === 1 ? "1 mensagem não saiu" : `${total} mensagens não saíram`} nas últimas 24 horas. ${motivo}` : "");
  $("zap-lista").replaceChildren(...[
    ["confirmacao", "Confirmação", "Assim que a pessoa marca"],
    ["lembrete", "Lembrete", `${horas(zap.lembrete)} antes do horário`],
    ["convite", "Convite", `${zap.convite} dias depois do corte, para quem pediu`],
  ].map(([tipo, nome, quando]) => cria("li", {},
    cria("div", { class: "texto" }, cria("b", {}, nome), quando,
      ...(zap.ligado ? [cria("br"), SITUACAO[zap.modelos[tipo]] ?? zap.modelos[tipo]] : [])))));
  $("zap-botao").textContent = zap.ligado ? "Desligar mensagens" : "Ligar mensagens";
}

$("zap-botao").addEventListener("click", async () => {
  const ligar = !agenda.whatsapp.ligado;
  await ocupado($("zap-botao"), () => tenta(() => api("painel/whatsapp", { ligar }), $("zap-erro")));
  mostraZap(); // `ocupado` devolve ao botão o texto antigo
});

function mostraEntrada(aberta) {
  $("abrindo").hidden = true;
  $("entrada").hidden = aberta;
  $("painel").hidden = !aberta;
  $("sair").hidden = !aberta;
  if (aberta) return;
  if ($("novo").open) $("novo").close();
  desenhado = "";
  $("senha").value = "";
  robo.prepara();
}

async function abre() {
  try {
    await carrega();
    mostraEntrada(true);
  } catch (erro) {
    mostraEntrada(false);
    if (erro.status !== 401) $("entrar-erro").textContent = erro.message;
  }
}

async function tenta(acao, lugarDoErro = $("erro")) {
  lugarDoErro.textContent = "";
  try {
    await acao();
    await carrega();
  } catch (erro) {
    if (erro.status === 401) return mostraEntrada(false);
    lugarDoErro.textContent = erro.message;
    // Alguém pode ter marcado nesse meio-tempo: atualiza a agenda e os horários livres.
    if (erro.status === 409) await carrega().then(() => { if ($("novo").open) mostraLivres(); }).catch(() => {});
  }
}

$("entrar").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("entrar-erro").textContent = "";
  await ocupado(botaoDe(e), async () => {
    try {
      await robo.envia("painel/entrar", { senha: $("senha").value });
      await abre();
    } catch (erro) { $("entrar-erro").textContent = erro.message; }
  });
});

$("sair").addEventListener("click", async () => {
  avisar.apaga();
  await api("painel/sair", {}).catch(() => {});
  mostraEntrada(false);
});

// ---------- Fechar a agenda ----------

const anoSeOutro = (data) => (data.slice(0, 4) === agenda.hoje.slice(0, 4) ? "" : ` de ${data.slice(0, 4)}`);

/** Os fechamentos distantes não aparecem no calendário, que só vai até onde dá para marcar. */
function mostraFechamentos() {
  $("fechamentos").hidden = !agenda.bloqueios.length;
  $("fechamentos-lista").replaceChildren(...agenda.bloqueios.map((b) => {
    const [de, ate] = [b.inicio.slice(0, 10), ehInteiro(b) ? vespera(b.fim) : b.fim.slice(0, 10)];
    const quando = !ehInteiro(b) ? `${dataLonga(de)}${anoSeOutro(de)}, das ${hora(b.inicio)} às ${hora(b.fim)}`
      : de === ate ? `${dataLonga(de)}${anoSeOutro(de)}`
      : `${diaEMes(de)}${de.slice(0, 4) === ate.slice(0, 4) ? "" : anoSeOutro(de)} a ${diaEMes(ate)}${anoSeOutro(ate)}`;
    return cria("li", {},
      cria("div", { class: "texto" }, cria("b", {}, quando), b.motivo || "Sem motivo"),
      botaoComPergunta("Liberar", "Sim, liberar", () => api("painel/liberar", { id: b.id }), $("fechamentos-erro")));
  }));
}

/** Quem já estava marcado continua na agenda até a Daiane cancelar. */
function mostraFechou(clientes) {
  const quantos = clientes.length === 1 ? "1 cliente continua marcado" : `${clientes.length} clientes continuam marcados`;
  $("fechou").replaceChildren(
    cria("p", {}, clientes.length ? `Agenda fechada, mas ${quantos} nesse período:` : "Agenda fechada nesse período."),
    ...(clientes.length ? [
      cria("ul", { class: "lista" }, ...clientes.map((a) => cria("li", {},
        cria("div", { class: "texto" }, cria("b", {}, a.nome), `${dataLonga(a.inicio)}, às\u00a0${hora(a.inicio)}`)))),
      botaoComPergunta(clientes.length === 1 ? "Cancelar esse horário" : "Cancelar todos", "Sim, cancelar", async () => {
        await cancela(clientes.filter((a) => agenda.agendamentos.some((outro) => outro.id === a.id))); // algum pode já ter saído
        $("fechou").replaceChildren();
        if (guardados().length) $("agenda").scrollIntoView();
      }, $("bloquear-erro")),
    ] : []),
  );
}

$("inteiro").addEventListener("change", () => {
  const inteiro = $("inteiro").checked;
  $("horas").hidden = inteiro;
  $("campo-ate").hidden = !inteiro;
  $("inicio").required = $("fim").required = !inteiro;
});
$("de").addEventListener("change", () => { if ($("ate").value < $("de").value) $("ate").value = $("de").value; });

$("bloquear").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("fechou").replaceChildren();
  const inteiro = $("inteiro").checked;
  await ocupado(botaoDe(e), () => tenta(async () => {
    const { jaMarcados } = await api("painel/bloquear", {
      de: $("de").value,
      motivo: $("motivo").value,
      ...(inteiro ? { ate: $("ate").value } : { inicio: $("inicio").value, fim: $("fim").value }),
    });
    $("motivo").value = "";
    mostraFechou(jaMarcados);
  }, $("bloquear-erro")));
});

/** Horários novos aparecem sozinhos: a cada minuto, quando a Daiane volta para esta página e quando a internet volta. */
async function atualiza() {
  if (document.visibilityState !== "visible" || $("painel").hidden) return;
  try { await carrega(); } catch (erro) {
    if (erro.status === 401) return mostraEntrada(false);
    $("sem-internet").textContent = `Sem conexão. Esta é a agenda das ${hora(agenda.agora)}, e pode faltar horário novo.`;
  }
}
setInterval(atualiza, 60_000);
document.addEventListener("visibilitychange", atualiza);
for (const quando of ["online", "offline"]) addEventListener(quando, atualiza);

abre();
