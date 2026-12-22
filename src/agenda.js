// Contas da agenda, sem banco nem rede.
// Datas são textos no horário da barbearia: "2027-01-06" e "2027-01-06 09:35".
// Nesse formato, comparar textos é o mesmo que comparar datas.

export function agora(fuso, somaMinutos = 0) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: fuso, dateStyle: "short", timeStyle: "short" })
    .format(Date.now() + somaMinutos * 60_000);
}

export function somaDias(data, dias) {
  const d = new Date(`${data}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export const diaDaSemana = (data) => new Date(`${data}T00:00:00Z`).getUTCDay();

export function dataValida(data) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return false;
  const d = new Date(`${data}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(data);
}

export const horaValida = (hora) => /^([01]\d|2[0-3]):[0-5]\d$/.test(hora);

export const emMinutos = (hora) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));

export const emHora = (min) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Dias em que a barbearia abre, de hoje até o limite de marcação. */
export function diasDeTrabalho(config, hoje) {
  const dias = [];
  for (let i = 0; i <= config.diasAFrente; i++) {
    const data = somaDias(hoje, i);
    if (config.expediente[diaDaSemana(data)]) dias.push(data);
  }
  return dias;
}

export function cabeNoExpediente(config, data, inicio, fim) {
  const periodos = config.expediente[diaDaSemana(data)] ?? [];
  return periodos.some(([abre, fecha]) => inicio >= emMinutos(abre) && fim <= emMinutos(fecha));
}

/** Pedaços livres do dia, em minutos: o expediente menos o que já está ocupado. */
function vagas(config, data, ocupados) {
  const livres = [];
  for (const [abre, fecha] of config.expediente[diaDaSemana(data)] ?? []) {
    let cursor = `${data} ${abre}`;
    const limite = `${data} ${fecha}`;
    const noPeriodo = ocupados
      .filter((o) => o.inicio < limite && o.fim > cursor)
      .sort((a, b) => (a.inicio < b.inicio ? -1 : 1));
    for (const o of noPeriodo) {
      if (o.inicio > cursor) livres.push([cursor, o.inicio]);
      if (o.fim > cursor) cursor = o.fim;
    }
    if (cursor < limite) livres.push([cursor, limite]);
  }
  return livres.map(([a, b]) => [emMinutos(a.slice(11)), emMinutos(b.slice(11))]);
}

/** Horários que dá para oferecer num dia para um serviço dessa duração. */
export function horariosLivres(config, data, minutos, ocupados, aPartirDe) {
  const horarios = [];
  for (const [de, ate] of vagas(config, data, ocupados)) {
    for (let t = de; t + minutos <= ate; t += config.passo) {
      if (`${data} ${emHora(t)}` >= aPartirDe) horarios.push(emHora(t));
    }
  }
  return horarios;
}

/** Os DDDs que existem no Brasil. Um número errado aqui faria a mensagem do WhatsApp se perder. */
const DDD = "1[1-9]|2[12478]|3[1-578]|4[1-9]|5[1345]|6[1-9]|7[134579]|8[1-9]|9[1-9]";
const TELEFONE = new RegExp(`^(${DDD})(9\\d{8}|[2-5]\\d{7})$`);

/** Só os dígitos com DDD, sem o 55 e sem o zero de "035". Devolve null se não parecer um telefone. */
export function limpaTelefone(texto) {
  let n = String(texto ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (n.length > 11 && n.startsWith("55")) n = n.slice(2).replace(/^0+/, "");
  return TELEFONE.test(n) ? n : null;
}

/** Celular tem 11 dígitos com o DDD; fixo tem 10 e quase nunca tem WhatsApp. */
export const ehCelular = (telefone) => telefone.length === 11;

export function limpaNome(texto) {
  const nome = String(texto ?? "").normalize("NFC")
    .replace(/\s+/g, " ")
    .replace(/\p{C}|\p{M}{3,}/gu, "") // letras invisíveis, texto ao contrário e acentos empilhados
    .trim();
  return nome.length >= 2 && nome.length <= 60 && /\p{L}{2}/u.test(nome) ? nome : null;
}

/** Primeiro nome sem acento nem maiúscula: "João Silva" e "joao" são o mesmo cliente. */
export const chaveDoNome = (nome) =>
  nome.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(" ")[0];
