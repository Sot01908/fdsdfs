import { config } from "./config.js";
import {
  agora, cabeNoExpediente, chaveDoNome, dataValida, diasDeTrabalho, ehCelular, emHora, emMinutos,
  horaValida, horariosLivres, limpaNome, limpaTelefone, somaDias,
} from "./agenda.js";
import { dentroDoLimite, preparar } from "./banco.js";
import { confirma, desliga, liga, paraConvites, promessa, querConvite, resumo, rodaRelogio, situacao } from "./mensagens.js";
import { ehPessoa } from "./robo.js";
import { abreSessao, encerraSessao, fechaSessao, leSessao, senhaCerta } from "./sessao.js";
import { ErroDaMeta } from "./whatsapp.js";

/** Erro que pode ser mostrado para quem está usando o site. */
class Aviso extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

const json = (dados, status = 200, cabecalhos = {}) =>
  Response.json(dados, { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", ...cabecalhos } });

const todos = async (consulta) => (await consulta.all()).results;

// ---------- Cliente ----------

async function verAgenda({ db, env }) {
  const hoje = agora(config.fuso).slice(0, 10);
  const aPartirDe = agora(config.fuso, config.antecedencia);
  const [marcados, bloqueios, zap] = await Promise.all([
    todos(db.prepare("SELECT inicio, fim FROM agendamentos WHERE fim > ?").bind(`${hoje} 00:00`)),
    todos(db.prepare("SELECT inicio, fim, motivo FROM bloqueios WHERE fim > ? ORDER BY inicio").bind(`${hoje} 00:00`)),
    situacao(env, db),
  ]);
  const ocupados = [...marcados, ...bloqueios];
  const limite = somaDias(hoje, config.diasAFrente + 1);

  return json({
    hoje,
    servicos: config.servicos,
    expediente: config.expediente,
    avisos: bloqueios.filter((b) => b.motivo && b.inicio < limite),
    whatsapp: promessa(zap),
    dias: diasDeTrabalho(config, hoje).map((data) => ({
      data,
      fechado: bloqueios.some((b) => b.inicio <= `${data} 00:00` && b.fim >= `${somaDias(data, 1)} 00:00`),
      livres: Object.fromEntries(
        config.servicos.map((s) => [s.id, horariosLivres(config, data, s.minutos, ocupados, aPartirDe)]),
      ),
    })),
  });
}

/** O "login" do cliente é só nome e telefone. */
function identifica({ nome, telefone }) {
  const cliente = { nome: limpaNome(nome), telefone: limpaTelefone(telefone) };
  if (!cliente.nome) throw new Aviso(400, "Escreva seu nome.");
  if (!cliente.telefone) throw new Aviso(400, "Confira o telefone: o DDD ou o número não existe.");
  return cliente;
}

async function futurosDoCliente(db, cliente) {
  const lista = await todos(
    db.prepare("SELECT id, inicio, fim, servico, nome FROM agendamentos WHERE telefone = ? AND fim > ? ORDER BY inicio")
      .bind(cliente.telefone, agora(config.fuso)),
  );
  return lista.filter((a) => chaveDoNome(a.nome) === chaveDoNome(cliente.nome));
}

/** Se já marcou alguma vez com esse nome e telefone. */
async function jaVeio(db, cliente) {
  const nomes = await todos(db.prepare("SELECT DISTINCT nome FROM agendamentos WHERE telefone = ?").bind(cliente.telefone));
  return nomes.some(({ nome }) => chaveDoNome(nome) === chaveDoNome(cliente.nome));
}

async function meusHorarios({ db, corpo }) {
  const cliente = identifica(corpo);
  const [lista, convite] = await Promise.all([
    futurosDoCliente(db, cliente),
    jaVeio(db, cliente).then((sim) => sim && querConvite(db, cliente.telefone)),
  ]);
  return json({ cliente, agendamentos: lista.map(({ id, inicio, fim, servico }) => ({ id, inicio, fim, servico })), convite });
}

async function pararConvites({ db, corpo }) {
  const cliente = identifica(corpo);
  if (await jaVeio(db, cliente)) await paraConvites(db, cliente.telefone);
  return json({ ok: true });
}

async function marcar({ db, env, corpo, depois }) {
  const cliente = identifica(corpo);
  const { data, hora } = corpo;
  const servico = config.servicos.find((s) => s.id === corpo.servico);
  if (!servico) throw new Aviso(400, "Escolha um serviço.");
  if (!dataValida(data) || !horaValida(hora)) throw new Aviso(400, "Escolha o dia e o horário.");

  const de = emMinutos(hora);
  const ate = de + servico.minutos;
  const hoje = agora(config.fuso).slice(0, 10);
  const inicio = `${data} ${hora}`;
  const fim = `${data} ${emHora(ate)}`;

  if (inicio < agora(config.fuso, config.antecedencia)) {
    throw new Aviso(409, "Esse horário já passou ou está muito em cima da hora. Escolha outro.");
  }
  if (data > somaDias(hoje, config.diasAFrente) || de % 5 !== 0 || !cabeNoExpediente(config, data, de, ate)) {
    throw new Aviso(409, "A barbearia não atende nesse horário. Escolha outro.");
  }

  // Conferir e gravar no mesmo comando impede que duas pessoas peguem o mesmo horário
  // e que alguém passe do limite marcando vários no mesmo segundo.
  const id = crypto.randomUUID();
  const gravado = await db
    .prepare(
      `INSERT INTO agendamentos (id, inicio, fim, servico, nome, telefone, criado_em)
       SELECT ?, ?, ?, ?, ?, ?, ?
       WHERE ? > (SELECT COUNT(*) FROM agendamentos WHERE telefone = ? AND fim > ?)
         AND NOT EXISTS (SELECT 1 FROM agendamentos WHERE inicio < ? AND fim > ?)
         AND NOT EXISTS (SELECT 1 FROM bloqueios WHERE inicio < ? AND fim > ?)`,
    )
    .bind(
      id, inicio, fim, servico.nome, cliente.nome, cliente.telefone, agora(config.fuso),
      config.maxPorTelefone, cliente.telefone, agora(config.fuso),
      fim, inicio, fim, inicio,
    )
    .run();
  if (!gravado.meta.changes) {
    const { total } = await db.prepare("SELECT COUNT(*) AS total FROM agendamentos WHERE telefone = ? AND fim > ?")
      .bind(cliente.telefone, agora(config.fuso))
      .first();
    throw new Aviso(409, total < config.maxPorTelefone
      ? "Esse horário acabou de ser ocupado. Escolha outro."
      : `Esse telefone já tem ${total} horários marcados. Para marcar outro, cancele um deles em Meus horários, com o nome usado para marcar.`);
  }

  const agendamento = { id, inicio, fim, servico: servico.nome };
  // `corpo.whatsapp` diz que a pessoa viu, antes de marcar, o aviso de que receberia mensagens.
  const zap = corpo.whatsapp === true && ehCelular(cliente.telefone) ? await situacao(env, db) : null;
  const avisa = Boolean(promessa(zap));
  if (avisa) depois(confirma(env, db, zap, { ...agendamento, ...cliente }, corpo.convite));
  return json({ cliente, agendamento, whatsapp: avisa }, 201);
}

async function cancelar({ db, corpo }) {
  const meus = await futurosDoCliente(db, identifica(corpo));
  if (!meus.some((a) => a.id === corpo.id)) throw new Aviso(404, "Esse horário não está mais marcado.");
  await db.prepare("DELETE FROM agendamentos WHERE id = ?").bind(corpo.id).run();
  return json({ ok: true });
}

// ---------- Painel da Daiane ----------

async function entrarNoPainel({ corpo, senha }) {
  if (!(await senhaCerta(String(corpo.senha ?? ""), senha))) throw new Aviso(401, "Senha errada.");
  return json({ ok: true }, 200, { "set-cookie": await abreSessao(senha) });
}

async function sairDoPainel({ db, sessao }) {
  await encerraSessao(db, sessao);
  return json({ ok: true }, 200, { "set-cookie": fechaSessao() });
}

async function verPainel({ db, env }) {
  const hoje = agora(config.fuso).slice(0, 10);
  const [agendamentos, bloqueios, whatsapp] = await Promise.all([
    todos(
      db.prepare("SELECT id, inicio, fim, servico, nome, telefone FROM agendamentos WHERE fim > ? ORDER BY inicio")
        .bind(`${hoje} 00:00`),
    ),
    todos(db.prepare("SELECT id, inicio, fim, motivo FROM bloqueios WHERE fim > ? ORDER BY inicio").bind(`${hoje} 00:00`)),
    resumo(env, db),
  ]);
  return json({ hoje, expediente: config.expediente, dias: diasDeTrabalho(config, hoje), agendamentos, bloqueios, whatsapp });
}

async function ligarWhatsApp({ db, env, corpo }) {
  if (!(await situacao(env, db))) throw new Aviso(409, "Faltam as chaves do WhatsApp no Cloudflare (veja o README).");
  try {
    await (corpo.ligar === true ? liga : desliga)(env, db);
  } catch (erro) {
    if (erro instanceof ErroDaMeta) throw new Aviso(502, `Não deu para ligar. ${erro.message}`);
    throw erro;
  }
  return json({ ok: true });
}

async function bloquear({ db, corpo }) {
  const { de, inicio, fim } = corpo;
  const ate = corpo.ate || de;
  if (!dataValida(de) || !dataValida(ate)) throw new Aviso(400, "Escolha o dia.");
  if (ate < de) throw new Aviso(400, "O último dia precisa ser depois do primeiro.");

  let bloqueio;
  if (inicio || fim) {
    if (!horaValida(inicio) || !horaValida(fim) || fim <= inicio) {
      throw new Aviso(400, "Confira o horário: o fim precisa ser depois do início.");
    }
    bloqueio = { inicio: `${de} ${inicio}`, fim: `${de} ${fim}` };
  } else {
    bloqueio = { inicio: `${de} 00:00`, fim: `${somaDias(ate, 1)} 00:00` };
  }

  const motivo = String(corpo.motivo ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  await db.prepare("INSERT INTO bloqueios (id, inicio, fim, motivo) VALUES (?, ?, ?, ?)")
    .bind(crypto.randomUUID(), bloqueio.inicio, bloqueio.fim, motivo)
    .run();
  // Quem já estava marcado continua na agenda. O painel avisa quantos são.
  const { total } = await db.prepare("SELECT COUNT(*) AS total FROM agendamentos WHERE inicio < ? AND fim > ?")
    .bind(bloqueio.fim, bloqueio.inicio)
    .first();
  return json({ jaMarcados: total }, 201);
}

const remover = (tabela) => async ({ db, corpo }) => {
  await db.prepare(`DELETE FROM ${tabela} WHERE id = ?`).bind(String(corpo.id ?? "")).run();
  return json({ ok: true });
};

// ---------- Rotas ----------

const rotas = {
  "GET /api/agenda": verAgenda,
  "POST /api/meus-horarios": meusHorarios,
  "POST /api/marcar": marcar,
  "POST /api/cancelar": cancelar,
  "POST /api/parar-convites": pararConvites,
  "POST /api/painel/entrar": entrarNoPainel,
  "POST /api/painel/sair": sairDoPainel,
  "GET /api/painel/agenda": verPainel,
  "POST /api/painel/bloquear": bloquear,
  "POST /api/painel/liberar": remover("bloqueios"),
  "POST /api/painel/cancelar": remover("agendamentos"),
  "POST /api/painel/whatsapp": ligarWhatsApp,
};

/** Rotas que um robô exploraria, e a ação que a ficha dele precisa ter. */
const PROTEGIDAS = {
  "/api/marcar": "marcar",
  "/api/meus-horarios": "meus",
  "/api/cancelar": "meus",
  "/api/parar-convites": "meus",
  "/api/painel/entrar": "painel",
};

async function lerCorpo(req) {
  // Exigir JSON impede que um formulário de outro site poste aqui.
  const corpo = (req.headers.get("content-type") ?? "").startsWith("application/json")
    ? await req.json().catch(() => null)
    : null;
  if (!corpo || typeof corpo !== "object") throw new Aviso(400, "Pedido inválido.");
  return corpo;
}

/** No IPv6, cada casa recebe bilhões de endereços, todos com o mesmo começo. */
const rede = (ip) => (ip.includes(":") ? ip.split("::")[0].split(":").slice(0, 4).join(":") : ip);

async function atender(req, env, ctx, caminho) {
  const rota = rotas[`${req.method} ${caminho}`];
  if (!rota) throw new Aviso(404, "Página não encontrada.");

  const db = env.DB;
  await preparar(db);
  // `depois` roda uma tarefa sem fazer a pessoa esperar por ela.
  const depois = (tarefa) => ctx.waitUntil(tarefa.catch((erro) => console.error(erro)));
  const pedido = { db, env, depois };

  const ip = req.headers.get("cf-connecting-ip") ?? "local";
  const noPainel = caminho.startsWith("/api/painel/");
  const entrando = caminho === "/api/painel/entrar";

  if (noPainel) {
    pedido.senha = env.SENHA_PAINEL ?? "";
    if (pedido.senha.length < 8) {
      throw new Aviso(503, "O painel está sem senha. Crie a SENHA_PAINEL com 8 ou mais caracteres (veja o README).");
    }
    if (!entrando) {
      pedido.sessao = await leSessao(req, pedido.senha, db);
      if (!pedido.sessao) throw new Aviso(401, "Entre com a senha.");
    }
  }
  if (req.method === "POST") {
    pedido.corpo = await lerCorpo(req);

    const acao = PROTEGIDAS[caminho];
    if (acao) {
      const segredo = env.TURNSTILE_SECRET;
      if (!segredo) throw new Aviso(503, "A proteção contra robôs está sem chave. Crie a TURNSTILE_SECRET (veja o README).");
      const site = new URL(req.url).hostname;
      if (!(await ehPessoa({ ficha: pedido.corpo.ficha, acao, site, ip, segredo }))) {
        throw new Aviso(403, "Não deu para confirmar que você não é um robô. Tente de novo.");
      }
      // Conta só depois de conferir a ficha: senão, qualquer página conseguiria gastar as tentativas de quem a abre.
      if (!(await dentroDoLimite(db, `${entrando ? "senha" : "cliente"} ${rede(ip)}`, entrando ? 10 : 40))) {
        throw new Aviso(429, "Muitas tentativas. Espere alguns minutos e tente de novo.");
      }
    }
  }
  return rota(pedido);
}

export default {
  async fetch(req, env, ctx) {
    const caminho = new URL(req.url).pathname;
    try {
      if (!caminho.startsWith("/api/")) return Response.redirect(new URL("/", req.url), 302);
      return await atender(req, env, ctx, caminho);
    } catch (erro) {
      if (erro instanceof Aviso) return json({ erro: erro.message }, erro.status);
      console.error(erro);
      return json({ erro: "Algo deu errado. Tente de novo." }, 500);
    }
  },

  /** O relógio das mensagens do WhatsApp (veja os horários em wrangler.jsonc). */
  async scheduled(_evento, env) {
    await preparar(env.DB);
    await rodaRelogio(env, env.DB);
  },
};
