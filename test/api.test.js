import assert from "node:assert/strict";
import test from "node:test";
import {
  ACOES, ANA, chama, entra, ficha, internet, JOAO, livres, marca, relogio, SENHA, site, TERCA,
} from "./site-de-teste.js";
import { estaFechado, horariosLivres, somaDias } from "../public/horarios.js";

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

test("se a internet cair antes da resposta, marcar de novo confirma o mesmo horário", async () => {
  await marca(JOAO, "09:35");
  await marca(JOAO, "10:10");
  const primeira = await marca(JOAO); // com este, chegou ao limite de três
  const segunda = await marca({ ...JOAO, nome: "joao" });
  assert.equal(segunda.status, 201);
  assert.equal(segunda.agendamento.id, primeira.agendamento.id);
  assert.equal((await chama("meus-horarios", JOAO)).agendamentos.length, 3);

  // O filho usa o telefone do pai, mas o horário não é dele.
  assert.equal((await marca({ nome: "Pedro", telefone: JOAO.telefone })).status, 409);
  assert.equal((await marca(JOAO, "09:00", "barba")).status, 409);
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
  assert.equal((await marca(JOAO, "09:00", "corte", "2028-02-01")).status, 409);
  assert.equal((await marca(JOAO, "09:03")).status, 409);
  assert.equal((await marca(JOAO, "09:00", "xadrez")).status, 400);
});

test("dá para marcar em qualquer mês até daqui a um ano, e o site oferece o que o servidor aceita", async () => {
  relogio("2026-12-22 12:00");
  const agenda = await chama("agenda");
  assert.deepEqual([agenda.hoje, agenda.ultimoMes, agenda.aPartirDe], ["2026-12-22", "2027-12", "2026-12-22 13:00"]);
  let quem = 0;
  for (const data of ["2027-02-10", "2027-07-31", "2027-12-31"]) { // quarta, sábado e a última sexta do ano
    const horas = await livres("corte", data);
    assert.equal(horas[0], "09:00");
    const cliente = { nome: "Rui", telefone: `(35) 99000-000${quem++}` };
    assert.equal((await marca(cliente, horas[0], "corte", data)).status, 201);
    assert.equal((await marca({ ...cliente, nome: "Bia" }, horas.at(-1), "corte", data)).status, 201);
    assert.deepEqual(await livres("corte", data), horas.slice(1, -1));
  }
  assert.deepEqual(await livres("corte", "2027-12-26"), [], "domingo");
  assert.deepEqual(await livres("corte", "2027-12-27"), [], "segunda");
  assert.equal((await marca(JOAO, "09:00", "corte", "2027-12-26")).status, 409);
  assert.equal((await marca(JOAO, "09:00", "corte", "2028-01-04")).status, 409);
});

test("cliente entra só com nome e telefone, e só vê o que é dele", async () => {
  await marca(JOAO);
  await marca(ANA, "10:10");
  const meus = await chama("meus-horarios", { nome: "joao", telefone: "35991234567" });
  assert.deepEqual(meus.agendamentos.map((a) => a.inicio), [`${TERCA} 09:00`]);
  assert.equal((await chama("meus-horarios", { nome: "Pedro", telefone: JOAO.telefone })).agendamentos.length, 0);
  assert.equal((await chama("meus-horarios", { nome: "João", telefone: "123" })).status, 400);
});

test("pai e filho no mesmo aparelho: aparecem os dois, cada um com seu nome", async () => {
  const filho = { nome: "Pedro Silva", telefone: JOAO.telefone };
  await marca(JOAO);
  await marca(filho, "10:10");
  await marca({ nome: "Rita", telefone: JOAO.telefone }, "11:20"); // marcou com o mesmo telefone em outro aparelho

  const { cliente, agendamentos } = await chama("meus-horarios", { ...filho, outros: [JOAO] });
  assert.deepEqual(cliente, { nome: "Pedro Silva", telefone: "35991234567" });
  assert.deepEqual(agendamentos.map((a) => [a.inicio.slice(11), a.nome]), [["09:00", "João Silva"], ["10:10", "Pedro Silva"]]);

  const { nome, telefone, id } = agendamentos[0];
  assert.equal((await chama("cancelar", { ...filho, id })).status, 404);
  assert.equal((await chama("cancelar", { nome, telefone, id })).status, 200);
  assert.equal((await chama("meus-horarios", { ...filho, outros: [JOAO] })).agendamentos.length, 1);

  // Um lembrete estragado no aparelho não atrapalha os outros.
  assert.equal((await chama("meus-horarios", { ...filho, outros: [null, "x", { nome: "", telefone }, { nome, telefone: "1" }] })).agendamentos.length, 1);
  assert.equal((await chama("meus-horarios", { ...filho, outros: "x" })).agendamentos.length, 1);
});

test("perguntar por várias pessoas gasta uma tentativa para cada", async () => {
  await marca({ nome: "Rita", telefone: "(35) 97777-6666" });
  const outros = [...Array.from({ length: 4 }, () => ANA), { nome: "Rita", telefone: "(35) 97777-6666" }, ...Array(15).fill(ANA)]; // só os quatro primeiros valem
  relogio("2027-01-10 14:00");
  for (let i = 0; i < 8; i++) assert.deepEqual((await chama("meus-horarios", { ...JOAO, outros })).agendamentos, []);
  assert.equal((await chama("meus-horarios", JOAO)).status, 429);
});

test("marcado como Seu Antônio, ele entra como Antônio, e ao contrário também", async () => {
  const cookie = await entra();
  const telefone = "35966665555";
  await chama("painel/marcar", { nome: "Seu Antônio", telefone, servico: "corte", data: TERCA, hora: "10:00" }, cookie);
  const { agendamentos: [dele] } = await chama("meus-horarios", { nome: "Antônio Pereira", telefone });
  assert.equal(dele.inicio, `${TERCA} 10:00`);
  assert.equal((await chama("cancelar", { nome: "antonio", telefone, id: dele.id })).status, 200);

  await marca({ nome: "Lúcia", telefone });
  assert.equal((await chama("meus-horarios", { nome: "Dona Lúcia", telefone })).agendamentos.length, 1);
  assert.equal((await chama("meus-horarios", { nome: "Dona Maria", telefone })).agendamentos.length, 0);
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
  assert.deepEqual(agenda.ocupados, [{ inicio: `${TERCA} 09:00`, fim: `${TERCA} 09:35` }], "só o horário, sem dizer de quem nem para quê");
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

test("Daiane marca quem ligou, sem os limites do site", async () => {
  const cookie = await entra();
  const noPainel = (corpo) => chama("painel/marcar", { nome: "Seu Zé", servico: "corte", data: TERCA, hora: "10:00", ...corpo }, cookie);
  assert.equal((await chama("painel/marcar", { nome: "Seu Zé", servico: "corte", data: TERCA, hora: "10:00" })).status, 401);

  assert.equal((await noPainel({})).status, 201);
  assert.ok(!(await livres()).includes("10:10"), "o site não oferece mais esse horário");
  assert.equal((await noPainel({ hora: "12:40", telefone: "035 99123-4567" })).status, 201, "no almoço, se ela quiser");
  const { agendamentos } = await chama("painel/agenda", null, cookie);
  assert.deepEqual(agendamentos.map((a) => [a.nome, a.telefone, a.fim.slice(11)]), [["Seu Zé", "", "10:35"], ["Seu Zé", "35991234567", "13:15"]]);
  assert.equal((await chama("meus-horarios", { nome: "Zé", telefone: JOAO.telefone })).agendamentos.length, 1);

  // Em dia fechado, e mais de três com o mesmo telefone.
  await chama("painel/bloquear", { de: "2027-01-13" }, cookie);
  for (const hora of ["09:00", "09:35", "10:10"]) {
    assert.equal((await noPainel({ data: "2027-01-13", hora, telefone: JOAO.telefone })).status, 201);
  }

  relogio(`${TERCA} 15:07`);
  assert.equal((await noPainel({ hora: "15:05" })).status, 201, "quem já está na cadeira");
  relogio("2027-01-13 08:00");
  assert.equal((await noPainel({})).status, 409, "ontem");
});

test("no painel também não cabem dois no mesmo horário, e ela vê com quem bateu", async () => {
  await marca(JOAO, "10:10");
  const cookie = await entra();
  const noPainel = (corpo) => chama("painel/marcar", { nome: "Seu Zé", servico: "corte", data: TERCA, hora: "10:00", ...corpo }, cookie);
  const bateu = await noPainel({});
  assert.equal(bateu.status, 409);
  assert.match(bateu.erro, /Das 10:10 às 10:45 já tem João Silva/);
  const juntos = await Promise.all([noPainel({ hora: "15:05" }), noPainel({ hora: "15:20" }), marca(ANA, "15:05")]);
  assert.deepEqual(juntos.map((r) => r.status).sort(), [201, 409, 409]);
});

test("no painel, recusa nome vazio, telefone errado, dia fora da agenda e hora que vira o dia", async () => {
  const cookie = await entra();
  const noPainel = async (corpo) => (await chama("painel/marcar", { nome: "Seu Zé", servico: "corte", data: TERCA, hora: "10:00", ...corpo }, cookie)).status;
  assert.equal(await noPainel({ nome: " " }), 400);
  assert.equal(await noPainel({ telefone: "123" }), 400);
  assert.equal(await noPainel({ servico: "xadrez" }), 400);
  assert.equal(await noPainel({ hora: "" }), 400);
  assert.equal(await noPainel({ data: "2027-01-09" }), 409);
  assert.equal(await noPainel({ data: "2028-02-01" }), 409);
  assert.equal(await noPainel({ hora: "23:30" }), 409);
  assert.equal(await noPainel({ data: "2027-01-11" }), 201, "segunda, se ela resolver abrir");
  assert.equal(await noPainel({ data: "2028-01-31" }), 201, "daqui a um ano");
});

test("o painel mostra os horários livres até em cima da hora, e quem já foi atendido", async () => {
  relogio(`${TERCA} 08:30`);
  await marca(JOAO, "09:35"); // o site pede 1 hora de antecedência
  const cookie = await entra();
  const ve = async () => {
    const agenda = await chama("painel/agenda", null, cookie);
    const { agendamentos, bloqueios, agora } = agenda;
    return [horariosLivres(agenda, TERCA, 35, [...agendamentos, ...bloqueios], agora)[0], agendamentos[0].fim <= agora];
  };
  assert.deepEqual(await ve(), ["09:00", false]);
  assert.equal((await livres())[0], "10:10");
  relogio(`${TERCA} 10:10`);
  assert.deepEqual(await ve(), ["10:10", true]);
});

test("Daiane bloqueia e libera, e quem já estava marcado continua", async () => {
  await marca(JOAO);
  const cookie = await entra();
  const r = await chama("painel/bloquear", { de: TERCA, ate: "2027-01-13", motivo: "Curso" }, cookie);
  assert.deepEqual(r.jaMarcados.map(({ id, ...a }) => a), [{ inicio: `${TERCA} 09:00`, nome: "João Silva", telefone: "35991234567" }]);
  assert.deepEqual(await livres(), []);
  assert.equal((await marca(ANA, "10:10")).status, 409);

  const painel = await chama("painel/agenda", null, cookie);
  assert.equal(painel.agendamentos[0].telefone, "35991234567");
  assert.ok(estaFechado(painel, TERCA));
  await chama("painel/liberar", { id: painel.bloqueios.find((b) => b.motivo === "Curso").id }, cookie);
  assert.equal((await marca(ANA, "10:10")).status, 201);
});

test("quem a Daiane cancela fica na lista de quem falta avisar até ela avisar ou a hora passar", async () => {
  const cookie = await entra();
  const noPainel = (nome, telefone, hora) => chama("painel/marcar", { nome, telefone, servico: "corte", data: TERCA, hora }, cookie);
  await noPainel("Rui", "", "10:00");
  await noPainel("Bia", "(35) 97777-6666", "15:05");
  await noPainel("Caio", "(35) 3531-1234", "16:15");
  await marca(JOAO);
  await marca(ANA, "10:35");
  const painel = async () => (await chama("painel/agenda", null, cookie));
  const faltam = async () => (await painel()).avisar.map((a) => a.nome);
  assert.deepEqual(await faltam(), []);

  const { agendamentos } = await painel();
  const ids = Object.fromEntries(agendamentos.map((a) => [a.nome.split(" ")[0], a.id]));
  assert.equal((await chama("cancelar", { ...ANA, id: ids[ANA.nome.split(" ")[0]] })).status, 200);
  for (const nome of ["Bia", "Caio", "João", "Rui"]) await chama("painel/cancelar", { id: ids[nome] }, cookie);
  await chama("painel/cancelar", { id: ids.Bia }, cookie); // a internet caiu, e ela tocou de novo
  assert.deepEqual(await faltam(), ["João Silva", "Bia", "Caio"], "sem a Ana, que cancelou sozinha, nem o Rui, que não tem telefone");
  assert.deepEqual((await painel()).agendamentos, []);
  assert.deepEqual((await painel()).avisar[0], { id: ids.João, inicio: `${TERCA} 09:00`, nome: "João Silva", telefone: "35991234567" });

  assert.equal((await chama("painel/avisei", { id: ids.João })).status, 401);
  await chama("painel/avisei", { id: ids.João }, cookie);
  assert.deepEqual(await faltam(), ["Bia", "Caio"]);
  relogio(`${TERCA} 15:05`);
  assert.deepEqual(await faltam(), ["Caio"], "depois da hora, não adianta mais avisar");

  await noPainel("Faltou", JOAO.telefone, "15:05");
  await chama("painel/cancelar", { id: (await painel()).agendamentos[0].id }, cookie);
  assert.deepEqual(await faltam(), ["Caio"], "quem faltou não precisa de aviso");
  assert.deepEqual((await site.env.DB.prepare("SELECT nome FROM avisar").all()).results.map((a) => a.nome), ["Caio"], "e os que já passaram são apagados");
});

test("fechar o resto do dia só pergunta de quem ainda não foi atendido", async () => {
  await marca(JOAO);
  await marca(ANA, "10:10");
  relogio(`${TERCA} 09:10`); // o João está na cadeira
  const { jaMarcados } = await chama("painel/bloquear", { de: TERCA }, await entra());
  assert.deepEqual(jaMarcados.map((a) => a.nome), ["Ana"]);
});

test("fechar o mesmo período de novo troca o motivo, sem repetir", async () => {
  const cookie = await entra();
  await chama("painel/bloquear", { de: TERCA, motivo: "Curso" }, cookie);
  await chama("painel/bloquear", { de: TERCA, motivo: "Folga" }, cookie);
  const { bloqueios } = await chama("painel/agenda", null, cookie);
  assert.deepEqual(bloqueios.filter((b) => b.inicio.startsWith(TERCA)).map((b) => b.motivo), ["Folga"]);

  await chama("painel/bloquear", { de: TERCA, inicio: "00:00", fim: "10:00" }, cookie);
  assert.deepEqual(await livres(), [], "fechar só um pedaço não reabre o resto do dia");
});

test("bloqueio de parte do dia tira só aquele pedaço", async () => {
  await chama("painel/bloquear", { de: TERCA, inicio: "09:00", fim: "10:00" }, await entra());
  assert.equal((await livres())[0], "10:00");
  assert.equal((await chama("painel/bloquear", { de: TERCA, inicio: "10:00", fim: "09:00" }, await entra())).status, 400);
});

test("férias de 23/12 a 05/01 já vêm fechadas, e liberar não volta atrás", async () => {
  relogio("2026-12-22 12:00");

  const agenda = await chama("agenda");
  assert.deepEqual(agenda.bloqueios, [{ inicio: "2026-12-23 00:00", fim: "2027-01-06 00:00", motivo: "Férias" }]);
  assert.ok(!estaFechado(agenda, "2026-12-22") && !estaFechado(agenda, "2027-01-06"));
  for (let data = "2026-12-23"; data < "2027-01-06"; data = somaDias(data, 1)) assert.ok(estaFechado(agenda, data), data);

  relogio("2027-01-06 09:00");
  assert.deepEqual((await chama("agenda")).bloqueios, [], "na volta, o aviso some");
  relogio("2026-12-22 12:00");

  await chama("painel/liberar", { id: "ferias-2026" }, await entra());
  site.env = { ...site.env, DB: { ...site.env.DB } }; // o site reiniciou, com o mesmo banco
  assert.deepEqual((await chama("agenda")).bloqueios, []);
});
