// Quem recebe cada mensagem no WhatsApp, e quando.
//   confirmação: assim que a pessoa marca
//   lembrete:    algumas horas antes do horário
//   convite:     alguns dias depois do último corte, só para quem pediu
import { config } from "./config.js";
import { agora, somaDias } from "./agenda.js";
import { ativaNumero, confereModelos, envia, impedimento } from "./whatsapp.js";

const { lembrete: HORAS, convite: DIAS, horaDoConvite } = config.whatsapp;
const UM_DIA = 24 * 60;
const TENTATIVAS = 3;
// Ninguém consegue usar o site para encher o WhatsApp de outra pessoa nem para gastar o dinheiro da barbearia.
const CONFIRMACOES_POR_DIA = { telefone: 6, total: 100 };
// O plano grátis do Cloudflare permite 50 consultas ao banco por rodada, e cada mensagem usa duas.
const ENVIOS_POR_RODADA = 15;

const hoje = () => agora(config.fuso).slice(0, 10);
const todos = async (consulta) => (await consulta.all()).results;
const maiuscula = (texto) => texto[0].toUpperCase() + texto.slice(1);

// ---------- Ligado ou desligado ----------

/** Situação das mensagens, ou null se as chaves do WhatsApp não foram postas no Cloudflare. */
export async function situacao(env, db) {
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_CONTA) return null;
  const linha = await db.prepare("SELECT valor FROM ajustes WHERE nome = 'whatsapp'").first();
  return { ligado: false, modelos: {}, problema: "", ...JSON.parse(linha?.valor ?? "{}") };
}

/** Muda só o que veio em `parte`, para o relógio não religar o que a Daiane acabou de desligar. */
const guarda = (db, parte) =>
  db.prepare(
    `INSERT INTO ajustes (nome, valor) VALUES ('whatsapp', ?)
     ON CONFLICT (nome) DO UPDATE SET valor = json_patch(valor, excluded.valor)`,
  ).bind(JSON.stringify(parte)).run();

/** O que o site pode prometer ao cliente agora, ou null se nada está saindo. */
export function promessa(estado) {
  const aprovado = (tipo) => estado.modelos[tipo] === "APPROVED";
  if (!estado?.ligado || estado.problema || !aprovado("confirmacao") || !aprovado("lembrete")) return null;
  return { lembrete: HORAS, convite: aprovado("convite") ? DIAS : null };
}

export async function liga(env, db) {
  const numero = await ativaNumero(env);
  const modelos = await confereModelos(env);
  await guarda(db, { ligado: true, numero, modelos, problema: await impedimento(env, numero.id) });
}

export const desliga = (_env, db) => guarda(db, { ligado: false, problema: "" });

/** Vê com a Meta se os textos foram aprovados e se algo está impedindo os envios. */
async function confere(env, db, estado) {
  let novidade;
  try {
    novidade = { modelos: await confereModelos(env), problema: await impedimento(env, estado.numero.id) };
  } catch (erro) {
    console.error("WhatsApp: não deu para conferir a conta:", erro.message);
    if (!erro.semAcesso) return estado; // sem resposta agora, vale o que já se sabia
    novidade = { problema: erro.message };
  }
  await guarda(db, novidade);
  return { ...estado, ...novidade };
}

// ---------- Autorização ----------

/** Sem a caixinha na tela, `convite` vem vazio e a escolha anterior continua valendo. */
const autoriza = (db, telefone, convite) => {
  const escolha = typeof convite === "boolean" ? Number(convite) : null;
  return db.prepare(
    `INSERT INTO autorizacoes (telefone, convite, em) VALUES (?, ?, ?)
     ON CONFLICT (telefone) DO UPDATE SET convite = COALESCE(?, convite), em = excluded.em`,
  ).bind(telefone, escolha ?? 0, agora(config.fuso), escolha).run();
};

const DESSES = "telefone IN (SELECT value FROM json_each(?))";

export const querConvite = async (db, telefones) =>
  Boolean(await db.prepare(`SELECT 1 FROM autorizacoes WHERE convite = 1 AND ${DESSES}`).bind(JSON.stringify(telefones)).first());

export const paraConvites = (db, telefones) =>
  db.prepare(`UPDATE autorizacoes SET convite = 0 WHERE ${DESSES}`).bind(JSON.stringify(telefones)).run();

// ---------- Envio ----------

const diaPorExtenso = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });

const valores = ({ nome, inicio, servico }) => ({
  // Só o primeiro nome, e só letras: ninguém pode mandar um link ou um recado em nome da barbearia.
  nome: maiuscula(nome.match(/\p{L}[\p{L}\p{M}'’-]*\p{L}/u)[0].slice(0, 25)),
  dia: maiuscula(diaPorExtenso.format(new Date(`${inicio.slice(0, 10)}T00:00:00Z`))),
  hora: inicio.slice(11),
  servico,
});

/** Devolve `false` se o problema é da conta inteira e não adianta tentar as outras mensagens. */
async function manda(env, db, estado, tipo, agendamento) {
  const { id, telefone } = agendamento;
  // Reservar antes de enviar impede que dois processos mandem a mesma mensagem.
  const reserva = await db.prepare(
    `INSERT INTO mensagens (agendamento, tipo, telefone, em, estado, tentativas)
     SELECT ?, ?, ?, ?, 'enviando', 1
     WHERE ? <> 'confirmacao' OR (
       SELECT COUNT(*) < ? AND TOTAL(telefone = ?) < ? FROM mensagens WHERE tipo = 'confirmacao' AND em > ?)
     ON CONFLICT (agendamento, tipo) DO UPDATE SET estado = 'enviando', tentativas = tentativas + 1, em = excluded.em
       WHERE estado = 'falhou' AND tentativas < ?`,
  ).bind(
    id, tipo, telefone, agora(config.fuso),
    tipo, CONFIRMACOES_POR_DIA.total, telefone, CONFIRMACOES_POR_DIA.telefone, agora(config.fuso, -UM_DIA),
    TENTATIVAS,
  ).run();
  if (!reserva.meta.changes) return true;

  let falha = null;
  try {
    await envia(env, estado.numero.id, tipo, telefone, valores(agendamento));
  } catch (erro) {
    falha = erro;
    console.error(`WhatsApp: a mensagem não saiu (${tipo}):`, erro.message);
    if (erro.semAcesso) await guarda(db, { problema: erro.message }); // o site para de prometer até isso ser resolvido
  }
  // Se a culpa não é da mensagem, a tentativa não conta: ela espera até sair ou passar da hora.
  // Sem resposta, ela pode ter saído, e repetir incomoda o cliente: fica só mais uma tentativa.
  const devolve = falha?.semAcesso || falha?.passageiro ? 1 : 0;
  await db.prepare("UPDATE mensagens SET estado = ?, erro = ?, tentativas = MAX(tentativas - ?, ?) WHERE agendamento = ? AND tipo = ?")
    .bind(falha ? "falhou" : "enviada", falha?.message ?? "", devolve, falha?.semResposta ? TENTATIVAS - 1 : 0, id, tipo).run();
  return !falha?.semAcesso;
}

/** Guarda a autorização de quem acabou de marcar e manda a confirmação. Se falhar, o relógio tenta de novo. */
export async function confirma(env, db, estado, agendamento, convite) {
  await autoriza(db, agendamento.telefone, convite);
  await manda(env, db, estado, "confirmacao", agendamento);
}

// ---------- Relógio ----------

/** Horários de quem autorizou e que ainda não receberam essa mensagem. */
const semMensagem = (tipo) => `
  SELECT a.id, a.inicio, a.servico, a.nome, a.telefone FROM agendamentos a
  JOIN autorizacoes z ON z.telefone = a.telefone
  LEFT JOIN mensagens m ON m.agendamento = a.id AND m.tipo = '${tipo}'
  WHERE (m.estado IS NULL OR (m.estado = 'falhou' AND m.tentativas < ${TENTATIVAS}))`;

/** Confirmações que ficaram para trás porque o WhatsApp falhou na hora. */
const confirmacoes = (db) =>
  db.prepare(`${semMensagem("confirmacao")} AND a.fim > ? AND a.criado_em >= ?`)
    .bind(agora(config.fuso), agora(config.fuso, -30));

/** Quem marcou em cima da hora acabou de receber a confirmação, então não precisa de lembrete. */
const lembretes = (db) => {
  const depoisDe = agora(config.fuso, (HORAS - 1) * 60);
  return db.prepare(`${semMensagem("lembrete")} AND a.fim > ? AND a.inicio > ? AND a.inicio <= ?
      AND a.criado_em <= strftime('%Y-%m-%d %H:%M', a.inicio, ?)`)
    .bind(depoisDe, depoisDe, agora(config.fuso, HORAS * 60), `-${HORAS + 1} hours`);
};

/** Quem cortou há exatamente tantos dias, não cortou de novo e não tem nada marcado. */
const convites = (db) => {
  const dia = somaDias(hoje(), -DIAS);
  const cortes = JSON.stringify(config.servicos.filter((s) => s.corte).map((s) => s.nome));
  return db.prepare(`${semMensagem("convite")} AND z.convite = 1 AND a.fim > ? AND a.fim < ?
      AND a.servico IN (SELECT value FROM json_each(?))
      AND NOT EXISTS (SELECT 1 FROM agendamentos b WHERE b.telefone = a.telefone AND b.fim > a.fim
        AND (b.fim > ? OR b.servico IN (SELECT value FROM json_each(?))))`)
    .bind(`${dia} 00:00`, `${dia} 24:00`, cortes, agora(config.fuso), cortes);
};

/** Roda a cada 5 minutos. */
export async function rodaRelogio(env, db) {
  let estado = await situacao(env, db);
  if (!estado?.ligado) return;

  // Uma vez por hora está bom. Esperando aprovação ou com problema, confere toda vez, para voltar logo.
  const [hora, minuto] = agora(config.fuso).slice(11).split(":");
  if (!promessa(estado) || minuto < "05") {
    estado = await confere(env, db, estado);
    await db.prepare("DELETE FROM mensagens WHERE em < ?").bind(`${somaDias(hoje(), -60)} 00:00`).run();
  }
  const vale = promessa(estado);
  if (!vale) return;

  const filas = [["confirmacao", confirmacoes], ["lembrete", lembretes]];
  if (vale.convite && hora === horaDoConvite.slice(0, 2)) filas.push(["convite", convites]);
  let vagas = ENVIOS_POR_RODADA;
  for (const [tipo, fila] of filas) {
    for (const agendamento of (await todos(fila(db))).slice(0, vagas)) {
      if (!await manda(env, db, estado, tipo, agendamento)) return;
      vagas--;
    }
  }
}

/** O que a Daiane vê no painel, ou null se as chaves do WhatsApp não foram postas no Cloudflare. */
export async function resumo(env, db) {
  const estado = await situacao(env, db);
  if (!estado) return null;
  const falhas = await todos(
    db.prepare("SELECT erro FROM mensagens WHERE estado = 'falhou' AND em > ? ORDER BY em DESC").bind(agora(config.fuso, -UM_DIA)),
  );
  return {
    ligado: estado.ligado,
    saindo: Boolean(promessa(estado)),
    numero: estado.numero?.visor ?? "",
    modelos: estado.modelos,
    problema: estado.problema,
    falhas: { total: falhas.length, motivo: falhas[0]?.erro ?? "" },
    lembrete: HORAS,
    convite: DIAS,
  };
}
