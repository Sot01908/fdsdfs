// Cria as tabelas na primeira vez que o site roda, então não há passo manual.
const TABELAS = [
  `CREATE TABLE IF NOT EXISTS agendamentos (
     id TEXT PRIMARY KEY, inicio TEXT NOT NULL, fim TEXT NOT NULL, servico TEXT NOT NULL,
     nome TEXT NOT NULL, telefone TEXT NOT NULL, criado_em TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS agendamentos_fim ON agendamentos (fim)`,
  `CREATE INDEX IF NOT EXISTS agendamentos_telefone ON agendamentos (telefone, fim)`,
  `CREATE TABLE IF NOT EXISTS bloqueios (
     id TEXT PRIMARY KEY, inicio TEXT NOT NULL, fim TEXT NOT NULL, motivo TEXT NOT NULL)`,
  // Quem a Daiane cancelou e ainda não foi avisado.
  `CREATE TABLE IF NOT EXISTS avisar (
     id TEXT PRIMARY KEY, inicio TEXT NOT NULL, nome TEXT NOT NULL, telefone TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS tentativas (
     chave TEXT NOT NULL, janela INTEGER NOT NULL, total INTEGER NOT NULL, PRIMARY KEY (chave, janela))`,
  // Sessões do painel que a Daiane encerrou antes de vencerem.
  `CREATE TABLE IF NOT EXISTS encerradas (sessao TEXT PRIMARY KEY, validade INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ajustes (nome TEXT PRIMARY KEY, valor TEXT NOT NULL)`,
  // Quem aceitou receber mensagens no WhatsApp, quando aceitou, e se também quer o convite para cortar de novo.
  `CREATE TABLE IF NOT EXISTS autorizacoes (telefone TEXT PRIMARY KEY, convite INTEGER NOT NULL, em TEXT NOT NULL)`,
  // Cada mensagem é reservada aqui antes de sair, para dois processos não mandarem a mesma.
  `CREATE TABLE IF NOT EXISTS mensagens (
     agendamento TEXT NOT NULL, tipo TEXT NOT NULL, telefone TEXT NOT NULL, em TEXT NOT NULL,
     estado TEXT NOT NULL, tentativas INTEGER NOT NULL, erro TEXT NOT NULL DEFAULT '', PRIMARY KEY (agendamento, tipo))`,
  `CREATE INDEX IF NOT EXISTS mensagens_em ON mensagens (em)`,
  `CREATE TABLE IF NOT EXISTS cargas (nome TEXT PRIMARY KEY)`,
  // Férias anunciadas pela barbearia: de 23/12/2026 a 05/01/2027. Entra uma vez só;
  // depois a Daiane pode liberar pelo painel.
  `INSERT INTO bloqueios (id, inicio, fim, motivo)
     SELECT 'ferias-2026', '2026-12-23 00:00', '2027-01-06 00:00', 'Férias'
     WHERE NOT EXISTS (SELECT 1 FROM cargas WHERE nome = 'ferias-2026')`,
  `INSERT OR IGNORE INTO cargas (nome) VALUES ('ferias-2026')`,
];

const prontos = new WeakSet();

export async function preparar(db) {
  if (prontos.has(db)) return;
  await db.batch(TABELAS.map((sql) => db.prepare(sql)));
  prontos.add(db);
}

const JANELA = 10 * 60_000;

/** Conta tentativas por chave a cada 10 minutos. Devolve false quando passa do limite. */
export async function dentroDoLimite(db, chave, limite, peso = 1) {
  const janela = Math.floor(Date.now() / JANELA);
  const [, contagem] = await db.batch([
    db.prepare("DELETE FROM tentativas WHERE janela < ?").bind(janela),
    db.prepare(
      `INSERT INTO tentativas (chave, janela, total) VALUES (?, ?, ?)
       ON CONFLICT (chave, janela) DO UPDATE SET total = total + excluded.total WHERE total < ?`,
    ).bind(chave, janela, peso, limite),
  ]);
  return contagem.meta.changes > 0;
}
