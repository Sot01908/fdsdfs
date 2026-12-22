import assert from "node:assert/strict";
import test, { beforeEach, mock } from "node:test";
import worker from "../src/worker.js";
import { bancoDeTeste } from "./banco-de-teste.js";

// Domingo, 10 de janeiro de 2027, 12h na barbearia.
mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-10T15:00:00Z") });

const JOAO = { nome: "João Silva", telefone: "(35) 99123-4567" };
const ANA = { nome: "Ana", telefone: "(35) 98888-7777" };
const TERCA = "2027-01-12";
const SENHA = "senha-de-teste";
let env;
beforeEach(() => { env = { DB: bancoDeTeste(), SENHA_PAINEL: SENHA, TURNSTILE_SECRET: "segredo-de-teste" }; });

// Imita o Turnstile: cada ficha vale uma vez só e guarda a ação e o site em que foi criada.
let numero = 0;
const ficha = (acao, site = "teste") => `${acao} ${site} ${++numero}`;
const usadas = new Set();
const turnstile = mock.method(globalThis, "fetch", async (url, { body }) => {
  assert.equal(url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
  assert.equal(body.get("secret"), "segredo-de-teste");
  const [action, hostname] = body.get("response").split(" ");
  if (usadas.has(body.get("response"))) return Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] });
  usadas.add(body.get("response"));
  return Response.json({ success: true, action, hostname, "error-codes": [] });
});
const ACOES = { marcar: "marcar", "meus-horarios": "meus", cancelar: "meus", "painel/entrar": "painel" };

async function chama(rota, corpo, cabecalhos = {}) {
  if (ACOES[rota] && corpo) corpo = { ficha: ficha(ACOES[rota]), ...corpo };
  const r = await worker.fetch(
    new Request(`https://teste/api/${rota}`, corpo && {
      method: "POST",
      headers: { "content-type": "application/json", ...cabecalhos },
      body: JSON.stringify(corpo),
    } || { headers: cabecalhos }),
    env,
  );
  return { status: r.status, cookie: r.headers.get("set-cookie"), ...(await r.json()) };
}
const marca = (quem, hora = "09:00", servico = "corte", data = TERCA) => chama("marcar", { ...quem, servico, data, hora });
const livres = async (servico = "corte", data = TERCA) =>
  (await chama("agenda")).dias.find((d) => d.data === data).livres[servico];
const entra = async () => ({ cookie: (await chama("painel/entrar", { senha: SENHA })).cookie.split(";")[0] });

test("marcar tira o horário da agenda", async () => {
  const r = await marca(JOAO);
  assert.equal(r.status, 201);
  assert.deepEqual([r.agendamento.inicio, r.agendamento.fim], [`${TERCA} 09:00`, `${TERCA} 09:35`]);
  assert.ok(!(await livres()).includes("09:00"));
});

test("duas pessoas no mesmo segundo: só uma consegue", async () => {
  const r = await Promise.all([marca(JOAO), marca(ANA)]);
  assert.deepEqual(r.map((x) => x.status).sort(), [201, 409]);
});

test("horário que encosta em outro mais longo é recusado", async () => {
  await marca(JOAO, "09:00", "luzes"); // até 11:00
  assert.equal((await marca(ANA, "10:45")).status, 409);
  assert.equal((await marca(ANA, "11:00")).status, 201);
});

test("recusa almoço, segunda, passado, muito longe e minuto quebrado", async () => {
  assert.equal((await marca(JOAO, "12:15")).status, 409);
  assert.equal((await marca(JOAO, "18:10")).status, 409);
  assert.equal((await marca(JOAO, "09:00", "corte", "2027-01-11")).status, 409);
  assert.equal((await marca(JOAO, "09:00", "corte", "2027-01-05")).status, 409);
  assert.equal((await marca(JOAO, "09:00", "corte", "2027-03-02")).status, 409);
  assert.equal((await marca(JOAO, "09:03")).status, 409);
  assert.equal((await marca(JOAO, "09:00", "xadrez")).status, 400);
});

test("cliente entra só com nome e telefone, e só vê o que é dele", async () => {
  await marca(JOAO);
  await marca(ANA, "10:10");
  const meus = await chama("meus-horarios", { nome: "joao", telefone: "35991234567" });
  assert.deepEqual(meus.agendamentos.map((a) => a.inicio), [`${TERCA} 09:00`]);
  assert.equal((await chama("meus-horarios", { nome: "Pedro", telefone: JOAO.telefone })).agendamentos.length, 0);
  assert.equal((await chama("meus-horarios", { nome: "João", telefone: "123" })).status, 400);
});

test("cancelar devolve o horário, mas ninguém cancela o do outro", async () => {
  const { agendamento } = await marca(JOAO);
  assert.equal((await chama("cancelar", { ...ANA, id: agendamento.id })).status, 404);
  assert.equal((await chama("cancelar", { ...JOAO, id: agendamento.id })).status, 200);
  assert.ok((await livres()).includes("09:00"));
});

test("cada telefone segura no máximo três horários", async () => {
  for (const h of ["09:00", "09:35", "10:10"]) assert.equal((await marca(JOAO, h)).status, 201);
  assert.equal((await marca(JOAO, "10:45")).status, 409);
});

test("a agenda pública não mostra dados de clientes", async () => {
  await marca(JOAO);
  const tudo = JSON.stringify(await chama("agenda"));
  assert.ok(!tudo.includes("João") && !tudo.includes("99123"));
});

test("painel só abre com a senha", async () => {
  assert.equal((await chama("painel/agenda")).status, 401);
  assert.equal((await chama("painel/entrar", { senha: "errada" })).status, 401);
  assert.equal((await chama("painel/entrar", { senha: "" })).status, 401);
  const falso = `painel=9999999999.${"0".repeat(64)}`;
  assert.equal((await chama("painel/agenda", null, { cookie: falso })).status, 401);
  assert.equal((await chama("painel/agenda", null, await entra())).status, 200);
});

test("painel sem senha configurada fica fechado", async () => {
  env.SENHA_PAINEL = undefined;
  assert.equal((await chama("painel/entrar", { senha: "" })).status, 503);
});

test("errar a senha muitas vezes trava as tentativas", async () => {
  for (let i = 0; i < 10; i++) assert.equal((await chama("painel/entrar", { senha: "x" })).status, 401);
  assert.equal((await chama("painel/entrar", { senha: SENHA })).status, 429);
});

test("robô não marca, não consulta, não cancela nem testa a senha", async () => {
  const { agendamento } = await marca(JOAO);
  const tentativas = {
    marcar: { ...ANA, servico: "corte", data: TERCA, hora: "10:10" },
    "meus-horarios": JOAO,
    cancelar: { ...JOAO, id: agendamento.id },
    "painel/entrar": { senha: SENHA },
  };
  for (const [rota, corpo] of Object.entries(tentativas)) {
    for (const falsa of [undefined, "", 123, "x".repeat(3000), ficha("outra"), ficha(ACOES[rota], "site-falso")]) {
      const r = await chama(rota, { ...corpo, ficha: falsa });
      assert.equal(r.status, 403, `${rota} com a ficha ${String(falsa).slice(0, 20)}`);
      assert.equal(r.cookie, null);
    }
  }
  const agora = await livres();
  assert.ok(!agora.includes("09:00") && agora.includes("10:10"), "nada mudou na agenda");
});

test("a mesma ficha não serve duas vezes", async () => {
  const uma = ficha("marcar");
  const pede = (hora) => chama("marcar", { ...JOAO, servico: "corte", data: TERCA, hora, ficha: uma });
  assert.equal((await pede("09:00")).status, 201);
  assert.equal((await pede("10:10")).status, 403);
});

test("se o Cloudflare falhar ou a chave faltar, ninguém passa", async () => {
  turnstile.mock.mockImplementationOnce(async () => { throw new Error("sem rede"); });
  assert.equal((await marca(JOAO)).status, 403);
  turnstile.mock.mockImplementationOnce(async () => new Response("fora do ar", { status: 500 }));
  assert.equal((await marca(JOAO)).status, 403);
  env.TURNSTILE_SECRET = undefined;
  assert.equal((await marca(JOAO)).status, 503);
  assert.ok((await livres()).includes("09:00"));
});

test("Daiane bloqueia e libera, e quem já estava marcado continua", async () => {
  await marca(JOAO);
  const cookie = await entra();
  const r = await chama("painel/bloquear", { de: TERCA, ate: "2027-01-13", motivo: "Curso" }, cookie);
  assert.equal(r.jaMarcados, 1);
  assert.deepEqual(await livres(), []);
  assert.equal((await marca(ANA, "10:10")).status, 409);

  const painel = await chama("painel/agenda", null, cookie);
  assert.equal(painel.agendamentos[0].telefone, "35991234567");
  await chama("painel/liberar", { id: painel.bloqueios.find((b) => b.motivo === "Curso").id }, cookie);
  assert.equal((await marca(ANA, "10:10")).status, 201);
});

test("bloqueio de parte do dia tira só aquele pedaço", async () => {
  await chama("painel/bloquear", { de: TERCA, inicio: "09:00", fim: "10:00" }, await entra());
  assert.equal((await livres())[0], "10:00");
  assert.equal((await chama("painel/bloquear", { de: TERCA, inicio: "10:00", fim: "09:00" }, await entra())).status, 400);
});

test("férias de 23/12 a 05/01 já vêm fechadas, e liberar não volta atrás", async (t) => {
  mock.timers.setTime(Date.parse("2026-12-22T15:00:00Z"));
  t.after(() => mock.timers.setTime(Date.parse("2027-01-10T15:00:00Z")));

  const { dias, avisos } = await chama("agenda");
  const fechados = dias.filter((d) => d.fechado).map((d) => d.data);
  assert.deepEqual([fechados[0], fechados.at(-1)], ["2026-12-23", "2027-01-05"]);
  assert.equal(avisos[0].motivo, "Férias");

  mock.timers.setTime(Date.parse("2027-01-06T12:00:00Z"));
  assert.deepEqual((await chama("agenda")).avisos, [], "na volta, o aviso some");
  mock.timers.setTime(Date.parse("2026-12-22T15:00:00Z"));

  await chama("painel/liberar", { id: "ferias-2026" }, await entra());
  env = { ...env, DB: { ...env.DB } }; // o site reiniciou, com o mesmo banco
  assert.deepEqual((await chama("agenda")).dias.filter((d) => d.fechado), []);
});
