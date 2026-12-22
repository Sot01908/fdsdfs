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

export async function api(rota, corpo) {
  let resposta;
  try {
    resposta = await fetch(`/api/${rota}`, corpo && {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo),
    });
  } catch {
    throw new Error("Sem conexão. Verifique sua internet e tente de novo.");
  }
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    throw Object.assign(new Error(dados.erro ?? "Algo deu errado. Tente de novo."), { status: resposta.status });
  }
  return dados;
}

// ---------- Datas e horas ----------

const formato = (opcoes) => {
  const f = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", ...opcoes });
  return (data) => f.format(new Date(`${data.slice(0, 10)}T00:00:00Z`));
};
export const dataLonga = formato({ weekday: "long", day: "numeric", month: "long" });
export const diaEMes = formato({ day: "numeric", month: "long" });
export const mesCurto = (data) => formato({ month: "short" })(data).replace(".", "");
export const diaDaSemana = (data) => new Date(`${data}T00:00:00Z`).getUTCDay();
export const vespera = (data) => new Date(Date.parse(`${data.slice(0, 10)}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);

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
      `${horaCurta(periodos[0][0])}–${horaCurta(periodos.at(-1)[1])}`);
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

export function mascara(texto) {
  let n = texto.replace(/\D/g, "");
  if (n.length > 11 && n.startsWith("55")) n = n.slice(2);
  n = n.slice(0, 11);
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
  const telefone = campoTelefone.value.replace(/\D/g, "");
  const faltaNome = nome.length < 2;
  const faltaTelefone = telefone.length < 10;
  campoNome.setAttribute("aria-invalid", faltaNome);
  campoTelefone.setAttribute("aria-invalid", faltaTelefone);
  if (faltaNome || faltaTelefone) {
    erro.textContent = faltaNome ? "Escreva seu nome." : "Confira o telefone: precisa do DDD e do número.";
    (faltaNome ? campoNome : campoTelefone).focus();
    return null;
  }
  return { nome, telefone };
}

/** Desliga o botão enquanto a ação roda, para um toque duplo não enviar duas vezes. */
export async function ocupado(botao, acao) {
  botao.disabled = true;
  try { return await acao(); } finally { botao.disabled = false; }
}
