import { $, api, cria, dataLonga, diaEMes, mascara, montaCalendario, ocupado, protecao, vespera } from "./comum.js";

const robo = protecao($("robo"), "painel");
let agenda;
let recebido = "";
let dia = null;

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
  $("titulo-dia").textContent = `${dia === agenda.hoje ? "Hoje, " : ""}${dataLonga(dia)}`;
  $("contagem").textContent = clientes.length > 1 ? `${clientes.length} clientes marcados`
    : `${clientes.length || "Nenhum"} cliente marcado`;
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
}

/** Botão que pede confirmação antes de agir. */
function botaoComPergunta(rotulo, confirma, acao) {
  const caixa = cria("div");
  const pede = cria("button", { class: "botao", type: "button", onclick: () => {
    const sim = cria("button", { class: "botao", type: "button" }, confirma);
    sim.addEventListener("click", () => ocupado(sim, () => tenta(acao)));
    caixa.replaceChildren(sim, " ", cria("button", { class: "botao", type: "button", onclick: () => caixa.replaceChildren(pede) }, "Voltar"));
    sim.focus();
  } }, rotulo);
  caixa.append(pede);
  return caixa;
}

function itemCliente(a) {
  const telefone = mascara(a.telefone);
  return cria("li", {},
    cria("span", { class: "relogio" }, a.inicio.slice(11)),
    cria("div", { class: "texto" },
      cria("b", {}, a.nome),
      `${a.servico}, até\u00a0${a.fim.slice(11)}`, cria("br"),
      cria("a", { href: `https://wa.me/55${a.telefone}`, target: "_blank", rel: "noreferrer", "aria-label": `Chamar ${a.nome} no WhatsApp, ${telefone}` }, telefone)),
    botaoComPergunta("Cancelar", "Sim, cancelar", () => api("painel/cancelar", { id: a.id })));
}

function itemBloqueio(b) {
  const inteiro = b.inicio.endsWith("00:00") && b.fim.endsWith("00:00");
  const [de, ate] = [b.inicio.slice(0, 10), vespera(b.fim)];
  const quando = !inteiro ? `Das ${b.inicio.slice(11)} às ${b.fim.slice(11)}`
    : de === ate ? "Dia inteiro" : `De ${diaEMes(de)} a ${diaEMes(ate)}`;
  return cria("li", {},
    cria("div", { class: "texto fechado" }, cria("b", {}, b.motivo ? `Fechado: ${b.motivo}` : "Fechado"), quando),
    botaoComPergunta("Liberar", "Sim, liberar", () => api("painel/liberar", { id: b.id })));
}

async function carrega() {
  const nova = await api("painel/agenda");
  const texto = JSON.stringify(nova);
  if (texto === recebido) return; // nada mudou: não mexe na tela
  recebido = texto;
  agenda = nova;
  if (agenda.dias.includes(dia)) mostraDia();
  else escolheDia(agenda.dias[0]);
  mostraDias();
}

function mostraEntrada(aberta) {
  $("entrada").hidden = aberta;
  $("painel").hidden = !aberta;
  $("sair").hidden = !aberta;
  if (!aberta) { recebido = ""; $("senha").value = ""; robo.prepara(); }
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

async function tenta(acao) {
  $("erro").textContent = "";
  try {
    await acao();
    await carrega();
  } catch (erro) {
    if (erro.status === 401) mostraEntrada(false);
    else $("erro").textContent = erro.message;
  }
}

$("entrar").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("entrar-erro").textContent = "";
  await ocupado(e.submitter, async () => {
    try {
      await robo.envia("painel/entrar", { senha: $("senha").value });
      await abre();
    } catch (erro) { $("entrar-erro").textContent = erro.message; }
  });
});

$("sair").addEventListener("click", async () => {
  await api("painel/sair", {}).catch(() => {});
  mostraEntrada(false);
});

$("inteiro").addEventListener("change", () => {
  const inteiro = $("inteiro").checked;
  $("horas").hidden = inteiro;
  $("campo-ate").hidden = !inteiro;
  $("inicio").required = $("fim").required = !inteiro;
});
$("de").addEventListener("change", () => { if ($("ate").value < $("de").value) $("ate").value = $("de").value; });

$("bloquear").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("bloquear-erro").textContent = $("bloquear-ok").textContent = "";
  const inteiro = $("inteiro").checked;
  await ocupado(e.submitter, async () => {
    try {
      const { jaMarcados } = await api("painel/bloquear", {
        de: $("de").value,
        motivo: $("motivo").value,
        ...(inteiro ? { ate: $("ate").value } : { inicio: $("inicio").value, fim: $("fim").value }),
      });
      $("motivo").value = "";
      $("bloquear-ok").textContent = jaMarcados
        ? `Agenda fechada. Atenção: ${jaMarcados === 1 ? "1 cliente já estava marcado e continua" : `${jaMarcados} clientes já estavam marcados e continuam`} na agenda.`
        : "Agenda fechada nesse período.";
      await carrega();
    } catch (erro) { $("bloquear-erro").textContent = erro.message; }
  });
});

// Horários novos aparecem sozinhos.
setInterval(() => {
  if (document.visibilityState === "visible" && !$("painel").hidden) carrega().catch(() => {});
}, 60_000);

abre();
