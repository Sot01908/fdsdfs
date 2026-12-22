import assert from "node:assert/strict";
import test from "node:test";
import {
  ACOES, ANA, chama, entra, ficha, internet, JOAO, livres, marca, relogio, SENHA, site, TERCA,
} from "./site-de-teste.js";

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
  const quarto = await marca({ ...JOAO, nome: "Outro nome" }, "10:45");
  assert.equal(quarto.status, 409);
  assert.match(quarto.erro, /já tem 3 horários.*com o nome usado para marcar/);
});

test("marcar vários no mesmo segundo não fura o limite de três", async () => {
  const horas = ["09:00", "09:35", "10:10", "10:45", "11:20", "14:30", "15:05", "15:40"];
  const r = await Promise.all(horas.map((h) => marca(JOAO, h)));
  assert.equal(r.filter((x) => x.status === 201).length, 3);
});

test("recusa DDD que não existe e limpa letras invisíveis do nome", async () => {
  assert.equal((await marca({ nome: "João", telefone: "(39) 99123-4567" })).status, 400);
  assert.equal((await marca({ nome: "João", telefone: "(35) 69123-4567" })).status, 400);
  const { cliente } = await marca({ nome: "Jo\u0000a\u0303o\u202E\u200B  Silva", telefone: "(35) 3531-4567" });
  assert.equal(cliente.nome, "João Silva");
  const riscado = await marca({ nome: `Ana${"\u0336".repeat(9)}`, telefone: ANA.telefone }, "10:10");
  assert.equal(riscado.cliente.nome, "Ana");
});

test("a agenda pública não mostra dados de clientes", async () => {
  await marca(JOAO);
  const agenda = await chama("agenda");
  const tudo = JSON.stringify(agenda);
  assert.ok(!tudo.includes("João") && !tudo.includes("99123"));
  assert.equal(agenda.cabecalhos.get("x-content-type-options"), "nosniff");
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
  site.env.SENHA_PAINEL = undefined;
  assert.equal((await chama("painel/entrar", { senha: "" })).status, 503);
});

test("errar a senha muitas vezes trava as tentativas", async () => {
  for (let i = 0; i < 10; i++) assert.equal((await chama("painel/entrar", { senha: "x" })).status, 401);
  assert.equal((await chama("painel/entrar", { senha: SENHA })).status, 429);
});

test("trocar de endereço dentro da mesma casa não dá mais tentativas", async () => {
  const entraDe = async (ip, senha) => (await chama("painel/entrar", { senha }, { "cf-connecting-ip": ip })).status;
  for (const casa of ["2804:14c:bf2f:a5a4:1:2:3", "2804:14c:", "2804:14c:bf2f:a5a6:"]) { // o "::" encurta os zeros do meio
    for (let i = 1; i <= 10; i++) assert.equal(await entraDe(`${casa}:${i}`, "x"), 401);
    assert.equal(await entraDe(`${casa}:ffff`, SENHA), 429);
  }
  assert.equal(await entraDe("2804:14c:bf2f:a5a5::1", SENHA), 200);
});

test("pedido sem prova de que é gente não gasta as tentativas de ninguém", async () => {
  for (let i = 0; i < 50; i++) {
    assert.equal((await chama("painel/entrar", { senha: "x", ficha: "" })).status, 403);
    assert.equal((await chama("marcar", { ficha: "" })).status, 403);
  }
  assert.equal((await chama("painel/entrar", { senha: SENHA })).status, 200);
  assert.equal((await marca(JOAO)).status, 201);
});

test("sair encerra aquela sessão de vez, e só ela", async () => {
  const noCelular = await entra();
  relogio("2027-01-10 12:01");
  const noSalao = await entra();
  assert.equal((await chama("painel/sair", {}, noSalao)).status, 200);
  assert.equal((await chama("painel/agenda", null, noSalao)).status, 401, "o cookie copiado antes de sair não serve mais");
  assert.equal((await chama("painel/agenda", null, noCelular)).status, 200);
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
  internet.mock.mockImplementationOnce(async () => { throw new Error("sem rede"); });
  assert.equal((await marca(JOAO)).status, 403);
  internet.mock.mockImplementationOnce(async () => new Response("fora do ar", { status: 500 }));
  assert.equal((await marca(JOAO)).status, 403);
  site.env.TURNSTILE_SECRET = undefined;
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

test("férias de 23/12 a 05/01 já vêm fechadas, e liberar não volta atrás", async () => {
  relogio("2026-12-22 12:00");

  const { dias, avisos } = await chama("agenda");
  const fechados = dias.filter((d) => d.fechado).map((d) => d.data);
  assert.deepEqual([fechados[0], fechados.at(-1)], ["2026-12-23", "2027-01-05"]);
  assert.equal(avisos[0].motivo, "Férias");

  relogio("2027-01-06 09:00");
  assert.deepEqual((await chama("agenda")).avisos, [], "na volta, o aviso some");
  relogio("2026-12-22 12:00");

  await chama("painel/liberar", { id: "ferias-2026" }, await entra());
  site.env = { ...site.env, DB: { ...site.env.DB } }; // o site reiniciou, com o mesmo banco
  assert.deepEqual((await chama("agenda")).dias.filter((d) => d.fechado), []);
});
