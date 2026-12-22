import {
  $, api, aplicaMascara, botaoDe, cria, dataLonga, diaEMes, horas, leCliente, listaExpediente, mascara, montaCalendario, ocupado,
  protecao, vespera,
} from "./comum.js";
import { chaveDoNome } from "./nomes.js";

const reais = (v) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const duracao = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, "0") : ""}`);

let agenda;
const escolha = { servico: null, data: null, hora: null };
const roboMarcar = protecao($("robo-marcar"), "marcar");
const roboMeus = protecao($("robo-meus"), "meus");

// ---------- Clientes lembrados neste aparelho ----------

const mesmaPessoa = (a, b) => a.telefone === b.telefone && chaveDoNome(a.nome) === chaveDoNome(b.nome);

let naMemoria = null; // vale enquanto a página está aberta, se o navegador não deixar guardar
const tentaGuardar = (acao) => { try { return acao(); } catch { return null; } };
/** O último que marcou e, em `outros`, até quatro que marcaram antes no mesmo aparelho, como pai e filho. */
const lembrado = {
  le: () => tentaGuardar(() => JSON.parse(localStorage.getItem("cliente"))) ?? naMemoria,
  guarda(cliente) { naMemoria = cliente; tentaGuardar(() => localStorage.setItem("cliente", JSON.stringify(cliente))); },
  apaga() { naMemoria = null; tentaGuardar(() => localStorage.removeItem("cliente")); },
};

function lembra(novo) {
  const antes = lembrado.le();
  const outros = antes ? [antes, ...(antes.outros ?? [])].filter((p) => !mesmaPessoa(p, novo)) : [];
  lembrado.guarda({ ...novo, outros: outros.slice(0, 4).map(({ nome, telefone }) => ({ nome, telefone })) });
  preencheDados(novo);
}

function preencheDados({ nome, telefone, convite = false }) {
  for (const prefixo of ["", "login-"]) {
    $(`${prefixo}nome`).value = nome;
    $(`${prefixo}telefone`).value = mascara(telefone);
  }
  $("convite").checked = convite;
}

// ---------- Escolhas ----------

const servicoAtual = () => agenda.servicos.find((s) => s.id === escolha.servico);
const livresEm = (dia) => dia.livres[escolha.servico];

function opcao(classe, nome, valor, marcado, rotulo, aoEscolher, ...conteudo) {
  return cria("label", { class: `opcao ${classe}` },
    cria("input", { type: "radio", name: nome, value: valor, checked: marcado, "aria-label": rotulo, onchange: aoEscolher }),
    ...conteudo);
}

function mostraServicos() {
  $("servicos").replaceChildren(...agenda.servicos.map((s) =>
    opcao("servico", "servico", s.id, s.id === escolha.servico, `${s.nome}, ${duracao(s.minutos)}, ${reais(s.preco)}`,
      () => { escolha.servico = s.id; ajustaDia(); mostraDias(); mostraHoras(); },
      cria("b", {}, s.nome), cria("small", {}, duracao(s.minutos)), cria("span", {}, reais(s.preco)))));
}

/** Mantém o dia escolhido se ele ainda serve; senão vai para o primeiro com vaga. */
function ajustaDia() {
  const dia = agenda.dias.find((d) => d.data === escolha.data);
  if (!dia || !livresEm(dia).length) escolha.data = agenda.dias.find((d) => livresEm(d).length)?.data ?? null;
}

function mostraDias() {
  montaCalendario($("dias"), agenda.expediente, agenda.dias, (dia, mes) => {
    const vago = livresEm(dia).length > 0;
    const estado = vago ? "" : dia.fechado ? ", fechado" : ", sem horário";
    const el = opcao(vago ? "dia" : "dia parado", "dia", dia.data, dia.data === escolha.data, dataLonga(dia.data) + estado,
      () => { escolha.data = dia.data; escolha.hora = null; mostraHoras(); },
      cria("b", {}, String(Number(dia.data.slice(8)))));
    if (mes) el.append(cria("small", {}, mes));
    el.querySelector("input").disabled = !vago;
    return el;
  });
}

const TURNOS = [["Manhã", "00:00", "12:59"], ["Tarde", "13:00", "17:59"], ["Noite", "18:00", "23:59"]];

function mostraHoras() {
  const dia = agenda.dias.find((d) => d.data === escolha.data);
  const vagas = dia ? livresEm(dia) : [];
  if (!vagas.includes(escolha.hora)) escolha.hora = null;

  $("titulo-horas").textContent = dia ? `Horários de ${dataLonga(dia.data)}` : "Horários";
  $("horas").replaceChildren(...(dia
    ? TURNOS.map(([nome, de, ate]) => [nome, vagas.filter((h) => h >= de && h <= ate)])
      .filter(([, lista]) => lista.length)
      .map(([nome, lista]) => cria("div", { class: "turno" },
        cria("p", {}, nome),
        cria("div", {}, ...lista.map((h) =>
          opcao("hora", "hora", h, h === escolha.hora, `${h}, ${nome.toLowerCase()}`, () => { escolha.hora = h; mostraResumo(); }, h)))))
    : [cria("p", {}, "Não há horário livre para esse serviço nas próximas semanas. Tente outro serviço.")]));
  mostraResumo();
}

function mostraResumo() {
  $("erro").textContent = $("erro-hora").textContent = "";
  $("resumo").textContent = escolha.hora
    ? `${servicoAtual().nome}, ${dataLonga(escolha.data)}, às\u00a0${escolha.hora}. ${reais(servicoAtual().preco)}`
    : "";
  $("zap-convite").hidden = !(agenda.whatsapp?.convite && servicoAtual().corte);
}

/** Só fala de WhatsApp quando as mensagens estão mesmo saindo. */
function mostraWhatsApp() {
  const zap = agenda.whatsapp;
  $("zap-aviso").hidden = !zap;
  if (!zap) return;
  $("zap-aviso").textContent = `Ao marcar, você aceita receber no WhatsApp a confirmação e um lembrete ${horas(zap.lembrete)} antes, `
    + "enviados pela Brooklyn Barbearia.";
  $("zap-convite").lastElementChild.textContent = `Quero um lembrete no WhatsApp para cortar de novo em ${zap.convite} dias`;
}

function mostraAvisos() {
  const textos = agenda.avisos.map((a) => {
    const de = a.inicio.slice(0, 10);
    const diaInteiro = a.inicio.endsWith("00:00") && a.fim.endsWith("00:00");
    if (!diaInteiro) return `${a.motivo}: fechado em ${diaEMes(de)}, das ${a.inicio.slice(11)} às ${a.fim.slice(11)}.`;
    const ate = vespera(a.fim);
    return `${a.motivo}: fechado ${de === ate ? `em ${diaEMes(de)}` : `de ${diaEMes(de)} a ${diaEMes(ate)}`}.`;
  });
  // Se ainda há vaga antes de fechar, o calendário já abre nela.
  const primeira = agenda.dias.find((d) => Object.values(d.livres).some((l) => l.length))?.data;
  if (agenda.avisos.some((a) => a.inicio < primeira)) textos.push(`Já dá para marcar a partir de ${diaEMes(primeira)}.`);
  $("aviso").textContent = textos.join(" ");
  $("aviso").hidden = !textos.length || !$("pronto").hidden; // com o comprovante na tela, "fechado" confundiria
}

async function carrega() {
  agenda = await api("agenda");
  escolha.servico ??= agenda.servicos[0].id;
  ajustaDia();
  mostraAvisos();
  mostraWhatsApp();
  mostraServicos();
  mostraDias();
  mostraHoras();
  $("expediente").replaceChildren(...listaExpediente(agenda.expediente));
}

async function comeca() {
  const [texto, botao] = $("carregando").children;
  texto.textContent = "Carregando os horários…";
  botao.hidden = true;
  $("carregando").hidden = false;
  try {
    await carrega();
    $("carregando").hidden = true;
    $("marcar").hidden = !$("pronto").hidden;
  } catch (erro) {
    texto.textContent = erro.message;
    botao.hidden = false;
  }
}

// ---------- Marcar ----------

$("marcar").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("erro").textContent = $("erro-hora").textContent = "";
  if (!escolha.hora) return pedeHora("Escolha um horário.");
  const quem = leCliente($("nome"), $("telefone"), $("erro"));
  if (!quem) return;

  await ocupado($("confirmar"), async () => {
    try {
      const convite = $("zap-convite").hidden ? undefined : $("convite").checked; // sem a caixinha, vale a escolha anterior
      const { agendamento, cliente: salvo, whatsapp } = await roboMarcar.envia("marcar", {
        ...quem, ...escolha, convite, whatsapp: Boolean(agenda.whatsapp),
      });
      lembra({ ...salvo, convite: $("convite").checked });
      $("pronto-hora").textContent = agendamento.inicio.slice(11);
      $("pronto-data").textContent = dataLonga(agendamento.inicio);
      $("pronto-detalhe").textContent = `${agendamento.servico} com a Daiane, em nome de ${salvo.nome}. ${reais(servicoAtual().preco)}.`
        + (whatsapp ? " A confirmação chega no seu WhatsApp em instantes." : "");
      escolha.hora = null;
      $("marcar").hidden = true;
      $("pronto").hidden = false;
      mostraAvisos();
      $("pronto-titulo").focus();
      $("pronto").scrollIntoView({ block: "center" });
      carrega().catch(() => {});
    } catch (falha) {
      // Alguém pode ter pegado o horário: atualiza a agenda antes de mostrar o motivo.
      if (falha.status === 409) await carrega().catch(() => {});
      if (falha.caiu) $("erro").textContent = "A internet caiu. Toque em Marcar horário de novo: se já tiver marcado, não marca duas vezes.";
      else if (escolha.hora) $("erro").textContent = falha.message;
      else pedeHora(falha.message);
    }
  });
});

/** Mostra o recado junto dos horários, que ficam longe do botão. */
function pedeHora(recado) {
  $("erro-hora").textContent = recado;
  document.querySelector("#horas input")?.focus({ preventScroll: true });
  $("titulo-horas").scrollIntoView({ block: "center" });
}

// Já vai conferindo que é gente enquanto a pessoa escolhe, para ela não esperar no fim.
for (const quando of ["change", "focusin"]) $("marcar").addEventListener(quando, roboMarcar.prepara);
$("meus").addEventListener("focusin", roboMeus.prepara);

$("marcar-outro").addEventListener("click", () => {
  $("pronto").hidden = true;
  $("marcar").hidden = false;
  mostraAvisos();
  $("marcar").scrollIntoView();
});

// ---------- Meus horários ----------

let meus = { agendamentos: [], convite: false };

/** Sem a resposta em mãos, busca no site. */
async function mostraMeus(resposta) {
  const quem = lembrado.le();
  $("login").hidden = Boolean(quem);
  $("logado").hidden = !quem;
  if (!quem) return;
  $("quem").replaceChildren(...[quem, ...(quem.outros ?? [])].map((p) => cria("span", {}, `${p.nome}, ${mascara(p.telefone)}`)));
  $("lista-erro").textContent = $("lista-ok").textContent = "";
  $("convites").hidden = true;
  if (!resposta) $("lista").replaceChildren(cria("li", {}, "Buscando seus horários…"));
  try {
    meus = resposta ?? await roboMeus.envia("meus-horarios", quem);
    mostraLista();
    $("convites-texto").textContent = "Você recebe um convite no WhatsApp para cortar de novo.";
    $("convites").hidden = !meus.convite;
    $("parar").hidden = false;
  } catch (erro) {
    $("lista").replaceChildren();
    $("lista-erro").textContent = erro.message;
  }
}

$("parar").addEventListener("click", () => ocupado($("parar"), async () => {
  $("lista-erro").textContent = $("lista-ok").textContent = "";
  try {
    await roboMeus.envia("parar-convites", lembrado.le());
    lembra({ ...lembrado.le(), convite: false });
    $("convites-texto").textContent = "Pronto. Você não vai mais receber convites.";
    $("parar").hidden = true;
  } catch (erro) { $("lista-erro").textContent = erro.message; }
}));

function mostraLista() {
  const varios = Boolean(lembrado.le()?.outros?.length);
  $("lista").replaceChildren(...(meus.agendamentos.length
    ? meus.agendamentos.map((a) => itemMarcado(a, varios))
    : [cria("li", {}, "Nenhum horário marcado com esse nome e telefone.")]));
}

function itemMarcado(a, varios) {
  const item = cria("li");
  const texto = cria("div", { class: "texto" },
    cria("b", {}, `${dataLonga(a.inicio)}, às\u00a0${a.inicio.slice(11)}`),
    varios ? `${a.servico}, em nome de ${a.nome}` : a.servico);
  const pede = cria("button", { class: "botao", type: "button", onclick: () => pergunta() }, "Cancelar");
  const pergunta = () => {
    const sim = cria("button", { class: "botao", type: "button" }, "Sim, cancelar");
    sim.addEventListener("click", () => ocupado(sim, async () => {
      $("lista-erro").textContent = $("lista-ok").textContent = "";
      try {
        await roboMeus.envia("cancelar", { nome: a.nome, telefone: a.telefone, id: a.id }).catch((erro) => {
          if (erro.status !== 404) throw erro; // 404: já não está marcado, porque a internet caiu depois de cancelar
        });
        meus.agendamentos = meus.agendamentos.filter((outro) => outro.id !== a.id);
        mostraLista();
        $("lista-ok").textContent = "Horário cancelado.";
        carrega().catch(() => {});
      } catch (erro) { $("lista-erro").textContent = erro.message; }
    }));
    const nao = cria("button", { class: "botao", type: "button", onclick: () => { item.replaceChildren(texto, pede); pede.focus(); } }, "Manter");
    item.replaceChildren(texto, sim, nao);
    sim.focus();
  };
  item.append(texto, pede);
  return item;
}

const abreMeus = () => { $("meus").showModal(); mostraMeus(); };
$("abrir-meus").addEventListener("click", abreMeus);
$("ver-meus").addEventListener("click", abreMeus);
$("fechar-meus").addEventListener("click", () => $("meus").close());
$("meus").addEventListener("click", (e) => { if (e.target === $("meus")) $("meus").close(); });
$("sair").addEventListener("click", () => {
  lembrado.apaga();
  preencheDados({ nome: "", telefone: "" });
  mostraMeus();
});

$("login").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("login-erro").textContent = "";
  const quem = leCliente($("login-nome"), $("login-telefone"), $("login-erro"));
  if (!quem) return;
  await ocupado(botaoDe(e), async () => {
    try {
      const resposta = await roboMeus.envia("meus-horarios", quem);
      lembra({ ...resposta.cliente, convite: resposta.convite });
      mostraMeus(resposta);
    } catch (erro) { $("login-erro").textContent = erro.message; }
  });
});

// ---------- Início ----------

aplicaMascara($("telefone"));
aplicaMascara($("login-telefone"));
if (lembrado.le()) preencheDados(lembrado.le());
$("recarregar").addEventListener("click", comeca);

/** Os botões das mensagens do WhatsApp abrem o site direto nos horários da pessoa. */
function abrePeloLink() {
  if (!location.hash.startsWith("#meus")) return; // o Instagram e o Facebook podem pôr um código no fim do link
  history.replaceState(null, "", location.pathname); // recarregar a página não abre de novo
  if (!$("meus").open) abreMeus();
}
addEventListener("hashchange", abrePeloLink);
abrePeloLink();

// Quem deixa a página aberta e volta depois, ou fica sem internet por um tempo, vê a agenda atual.
const atualiza = () => { if (document.visibilityState === "visible" && agenda) carrega().catch(() => {}); };
document.addEventListener("visibilitychange", atualiza);
addEventListener("online", atualiza);
comeca();
