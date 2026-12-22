// Sessão do painel: um cookie com a validade, assinado com a própria senha.
// "Sair" encerra só a sessão daquele aparelho. Trocar a senha derruba todas.
const COOKIE = "painel";
const DURACAO = 30 * 24 * 60 * 60; // 30 dias, em segundos
const texto = new TextEncoder();

const chave = (senha) =>
  crypto.subtle.importKey("raw", texto.encode(senha), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

const paraHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const deHex = (hex) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));

const assina = async (senha, msg) => crypto.subtle.sign("HMAC", await chave(senha), texto.encode(msg));

// verify compara em tempo constante, então não vaza quantos caracteres batem.
const confere = async (senha, msg, assinatura) =>
  crypto.subtle.verify("HMAC", await chave(senha), assinatura, texto.encode(msg));

export async function senhaCerta(tentativa, senha) {
  return tentativa !== "" && confere(tentativa, "entrar", await assina(senha, "entrar"));
}

const monta = (valor, idade) =>
  `${COOKIE}=${valor}; Path=/api/painel; Max-Age=${idade}; HttpOnly; Secure; SameSite=Strict`;

export async function abreSessao(senha) {
  const validade = String(Math.floor(Date.now() / 1000) + DURACAO);
  return monta(`${validade}.${paraHex(await assina(senha, validade))}`, DURACAO);
}

export const fechaSessao = () => monta("", 0);

/** A sessão que veio no pedido, ou null se não houver, se venceu, se foi encerrada ou se a assinatura não bate. */
export async function leSessao(req, senha, db) {
  const m = (req.headers.get("cookie") ?? "").match(/(?:^|;\s*)painel=(\d+)\.([0-9a-f]{64})(?:;|$)/);
  if (!m || Number(m[1]) <= Date.now() / 1000 || !(await confere(senha, m[1], deHex(m[2])))) return null;
  const [, validade, id] = m;
  const encerrada = await db.prepare("SELECT 1 FROM encerradas WHERE sessao = ?").bind(id).first();
  return encerrada ? null : { id, validade: Number(validade) };
}

export const encerraSessao = (db, { id, validade }) =>
  db.batch([
    db.prepare("DELETE FROM encerradas WHERE validade < ?").bind(Math.floor(Date.now() / 1000)),
    db.prepare("INSERT OR IGNORE INTO encerradas (sessao, validade) VALUES (?, ?)").bind(id, validade),
  ]);
