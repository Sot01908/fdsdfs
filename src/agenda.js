// Contas que só o servidor faz, sem banco nem rede. As que o site também faz ficam em public/horarios.js.
import { diaDaSemana, emMinutos, somaMeses } from "../public/horarios.js";

export function agora(fuso, somaMinutos = 0) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: fuso, dateStyle: "short", timeStyle: "short" })
    .format(Date.now() + somaMinutos * 60_000);
}

export function dataValida(data) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return false;
  const d = new Date(`${data}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(data);
}

export const horaValida = (hora) => /^([01]\d|2[0-3]):[0-5]\d$/.test(hora);

/** O último mês em que dá para marcar, como "2027-12". */
export const ultimoMes = (config, hoje) => somaMeses(hoje.slice(0, 7), config.mesesAFrente);

export function cabeNoExpediente(config, data, inicio, fim) {
  const periodos = config.expediente[diaDaSemana(data)] ?? [];
  return periodos.some(([abre, fecha]) => inicio >= emMinutos(abre) && fim <= emMinutos(fecha));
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
