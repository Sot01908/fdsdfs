import assert from "node:assert/strict";
import test from "node:test";
import { ANA, chama, entra, JOAO, meta, relogio, rodada, site, TERCA } from "./site-de-teste.js";

const comChaves = () => Object.assign(site.env, { WHATSAPP_TOKEN: "chave-boa", WHATSAPP_CONTA: "1234567890" });
const aperta = async (ligar) => chama("painel/whatsapp", { ligar }, await entra());
const noPainel = async () => (await chama("painel/agenda", null, await entra())).whatsapp;
const promessa = async () => (await chama("agenda")).whatsapp;

/** Liga as mensagens e esquece o que foi enviado até aqui. */
async function ligado() {
  comChaves();
  assert.equal((await aperta(true)).status, 200);
}
/** Marca como o site faz: dizendo que mostrou o aviso do WhatsApp. */
const marca = (quem, { data = TERCA, hora = "14:30", servico = "corte", ...resto } = {}) =>
  chama("marcar", { ...quem, servico, data, hora, whatsapp: true, ...resto });
const quais = () => meta.enviadas.map((m) => m.qual);
const erro = (code, message = "erro") => Response.json({ error: { code, message } }, { status: 400 });

// ---------- Ligar e desligar ----------

test("sem as chaves, o site não fala de WhatsApp nem procura a Meta", async () => {
  assert.equal(await promessa(), null);
  assert.equal(await noPainel(), null);
  assert.equal((await aperta(true)).status, 409);
  assert.equal((await marca(JOAO)).whatsapp, false);
  await rodada();
  assert.equal(meta.pedidos, 0);
});

test("só a Daiane liga", async () => {
  comChaves();
  assert.equal((await chama("painel/whatsapp", { ligar: true })).status, 401);
  assert.equal(meta.pedidos, 0);
});

test("ligar ativa o número e pede os três textos, uma vez só", async () => {
  await ligado();
  assert.equal(meta.ativacoes, 1);
  assert.deepEqual(meta.modelos.map((m) => [m.name, m.category]), [
    ["horario_marcado", "UTILITY"], ["lembrete_2h", "UTILITY"], ["convite_15_dias", "MARKETING"],
  ]);
  assert.deepEqual(await promessa(), { lembrete: 2, convite: 15 });
  assert.equal((await noPainel()).numero, "+55 35 99999-0000");

  await aperta(false);
  assert.equal(await promessa(), null);
  await aperta(true);
  assert.equal(meta.ativacoes, 1, "a Meta trava o número que é ativado muitas vezes");
  assert.equal(meta.modelos.length, 3);
});

test("enquanto a Meta não aprova, nada sai; depois começa sozinho", async () => {
  comChaves();
  meta.aprova = "PENDING";
  await aperta(true);
  assert.equal(await promessa(), null);
  assert.equal((await noPainel()).saindo, false);
  assert.equal((await marca(JOAO)).whatsapp, false);
  await rodada();
  assert.deepEqual(meta.enviadas, []);

  for (const m of meta.modelos) m.status = "APPROVED";
  await rodada();
  assert.deepEqual(await promessa(), { lembrete: 2, convite: 15 });
  assert.deepEqual(meta.enviadas, [], "João marcou sem ver o aviso, então não recebe");
});

test("com só a confirmação aprovada, espera o lembrete também", async () => {
  comChaves();
  meta.aprova = "PENDING";
  await aperta(true);
  meta.modelos[0].status = "APPROVED";
  await rodada();
  assert.equal((await noPainel()).modelos.confirmacao, "APPROVED");
  assert.equal(await promessa(), null);
});

test("sem o texto do convite aprovado, o resto funciona sem ele", async () => {
  comChaves();
  meta.falha = (caminho, corpo) => corpo?.name === "convite_15_dias" && erro(2388072, "Message body format is incorrect");
  await aperta(true);
  assert.deepEqual(await promessa(), { lembrete: 2, convite: null });
  assert.match((await noPainel()).modelos.convite, /incorrect \(erro 2388072\)/);
});

test("se a Meta cobrar o aviso como propaganda, ele não sai", async () => {
  comChaves();
  meta.categoria = { horario_marcado: "MARKETING" };
  await aperta(true);
  assert.equal(await promessa(), null);
  assert.equal((await noPainel()).modelos.confirmacao, "MAIS_CARO");
});

test("os problemas mais prováveis aparecem em português", async () => {
  comChaves();
  site.env.WHATSAPP_TOKEN = "chave-vencida";
  const chave = await aperta(true);
  assert.equal(chave.status, 502);
  assert.match(chave.erro, /recusou a chave/);

  comChaves();
  site.env.WHATSAPP_CONTA = "999";
  assert.match((await aperta(true)).erro, /WHATSAPP_CONTA/);

  comChaves(); // resposta que a Meta dá a quem cola o ID do número no lugar do ID da conta
  meta.falha = () => erro(100, "(#100) Tried accessing nonexisting field (phone_numbers)");
  assert.match((await aperta(true)).erro, /WHATSAPP_CONTA/);

  meta.falha = (caminho) => caminho.endsWith("/register") && erro(133016);
  assert.match((await aperta(true)).erro, /Espere 3 dias/);
  assert.equal((await noPainel()).ligado, false);

  meta.falha = null;
  meta.numero = null;
  assert.match((await aperta(true)).erro, /ainda não tem número/);
});

test("escolhe o número de verdade, não o de teste da Meta nem um banido", async () => {
  comChaves();
  site.env.WHATSAPP_CONTA = " 1234567890\n"; // copiado com espaço
  meta.outrosNumeros = [
    { id: "1", display_phone_number: "+1 555-178-3881", status: "CONNECTED" },
    { id: "2", display_phone_number: "+55 35 98888-0000", status: "BANNED" },
  ];
  assert.equal((await aperta(true)).status, 200);
  assert.equal(meta.ativacoes, 1);
  assert.equal((await noPainel()).numero, "+55 35 99999-0000");

  await aperta(false); // e continua com ele depois de ativado, mesmo que apareça outro
  meta.outrosNumeros.push({ id: "3", display_phone_number: "+55 35 97777-0000", status: "PENDING" });
  assert.equal((await aperta(true)).status, 200);
  assert.equal((await noPainel()).numero, "+55 35 99999-0000");
});

test("número sem ligação por central (SIP) não conta como conta bloqueada", async () => {
  comChaves();
  // Exemplo da documentação da Meta: "BLOCKED" no geral, com todos os itens liberados para mensagens.
  meta.saude = {
    can_send_message: "BLOCKED",
    entities: [{
      entity_type: "PHONE_NUMBER", can_send_message: "AVAILABLE", can_receive_call_sip: "BLOCKED",
      errors: [{ error_code: 138024, error_description: "WhatsApp Business calling cannot use SIP because it is not enabled" }],
    }],
  };
  await aperta(true);
  assert.equal((await noPainel()).problema, "");
  assert.ok(await promessa());

  // Se a conta estiver mesmo presa, o painel conta o motivo de verdade, não o das ligações.
  const [item] = meta.saude.entities;
  item.can_send_message = "BLOCKED";
  item.errors.push({ error_code: 131042, error_description: "Payment" });
  relogio("2027-01-10 13:00");
  await rodada();
  assert.match((await noPainel()).problema, /forma de pagamento/);
});

test("conta bloqueada para de prometer, e volta sozinha quando resolve", async () => {
  await ligado();
  meta.saude = {
    can_send_message: "BLOCKED",
    entities: [{ can_send_message: "BLOCKED", errors: [{ error_code: 131042, error_description: "Payment", possible_solution: "Pay" }] }],
  };
  relogio("2027-01-10 13:00"); // a conferência é de hora em hora
  await rodada();
  assert.match((await noPainel()).problema, /forma de pagamento/);
  assert.equal(await promessa(), null);

  meta.saude = { can_send_message: "AVAILABLE" };
  relogio("2027-01-10 13:35"); // com problema, confere toda vez
  await rodada();
  assert.equal((await noPainel()).problema, "");
  assert.ok(await promessa());
});

test("a conferência percebe a chave vencida, mas não para tudo por uma falha passageira", async () => {
  await ligado();
  meta.falha = () => erro(4, "Application request limit reached");
  relogio("2027-01-10 13:00");
  await rodada();
  assert.ok(await promessa());

  meta.falha = null;
  site.env.WHATSAPP_TOKEN = "chave-vencida";
  relogio("2027-01-10 14:00");
  await rodada();
  assert.equal(await promessa(), null);
  assert.match((await noPainel()).problema, /recusou a chave/);
});

test("se a Daiane desligar no meio da conferência, continua desligado", async () => {
  await ligado();
  meta.falha = async (caminho) => {
    if (caminho !== "555") return;
    meta.falha = null;
    await aperta(false); // a Meta ainda nem respondeu ao relógio
  };
  relogio("2027-01-10 13:00");
  await rodada();
  assert.equal((await noPainel()).ligado, false);
});

// ---------- Confirmação ----------

test("quem marca recebe a confirmação na hora", async () => {
  await ligado();
  assert.equal((await marca(JOAO, { servico: "corte-barba" })).whatsapp, true);
  assert.equal(meta.enviadas.length, 1);
  assert.equal(meta.enviadas[0].para, "+5535991234567");
  assert.equal(meta.enviadas[0].texto, [
    "Oi, João! Seu horário na Brooklyn Barbearia está marcado:",
    "",
    "*Terça-feira, 12 de janeiro, às 14:30*",
    "Serviço: Corte + Barba, com a Daiane",
    "",
    "Se não puder vir, cancele pelo site. Assim o horário fica livre para outra pessoa.",
  ].join("\n"));
  assert.equal((await marca(JOAO, { servico: "corte-barba" })).whatsapp, true); // a internet caiu, e a pessoa tocou de novo
  await rodada();
  assert.equal(meta.enviadas.length, 1, "não repete");
});

test("marcado para o ano que vem, a mensagem diz o ano", async () => {
  await ligado();
  assert.equal((await marca(JOAO, { data: "2028-01-04" })).status, 201);
  assert.match(meta.enviadas[0].texto, /\*Terça-feira, 4 de janeiro de 2028, às 14:30\*/);
});

test("não manda para quem não viu o aviso nem para telefone fixo", async () => {
  await ligado();
  assert.equal((await marca(JOAO, { whatsapp: undefined })).whatsapp, false);
  assert.equal((await marca({ nome: "Ana", telefone: "(35) 3531-4567" }, { hora: "15:05" })).whatsapp, false);
  relogio(`${TERCA} 12:45`);
  await rodada();
  assert.deepEqual(meta.enviadas, []);
});

test("o nome não leva link nem recado para o WhatsApp dos outros", async () => {
  await ligado();
  await marca({ nome: "ganhe.premio.com/x 1000 reais", telefone: ANA.telefone });
  assert.match(meta.enviadas[0].texto, /^Oi, Ganhe! Seu/);
  await marca({ nome: "dona lúcia reis", telefone: ANA.telefone }, { hora: "15:05" });
  assert.match(meta.enviadas[1].texto, /^Oi, Dona Lúcia! Seu/);
});

test("se a Meta recusar a mensagem, o relógio tenta mais duas vezes", async () => {
  await ligado();
  let tentativas = 0;
  meta.falha = (caminho) => caminho.endsWith("/messages") && ++tentativas && erro(131026, "Message undeliverable");
  assert.equal((await marca(JOAO)).status, 201, "o horário fica marcado mesmo assim");
  assert.equal((await noPainel()).falhas.total, 1);
  for (let i = 0; i < 4; i++) await rodada();
  assert.equal(tentativas, 3);

  await marca(ANA, { hora: "15:05" });
  meta.falha = null;
  await rodada();
  await rodada();
  assert.deepEqual(meta.enviadas.map((m) => m.para), ["+5535988887777"], "a do João já tinha gastado as três tentativas");
});

test("com a Meta fora do ar, a mensagem espera sem gastar tentativa", async () => {
  await ligado();
  let tentativas = 0;
  meta.falha = (caminho) => caminho.endsWith("/messages") && ++tentativas && erro(131016, "Service unavailable");
  await marca(JOAO);
  for (let i = 0; i < 5; i++) await rodada();
  assert.equal(tentativas, 6);
  meta.falha = null;
  await rodada();
  assert.deepEqual(quais(), ["horario_marcado"]);
});

test("se a Meta não responder, a mensagem pode ter saído: tenta só mais uma vez", async () => {
  await ligado();
  let tentativas = 0;
  meta.falha = (caminho) => {
    if (!caminho.endsWith("/messages")) return;
    tentativas++;
    throw new DOMException("The operation timed out", "TimeoutError");
  };
  await marca(JOAO);
  assert.match((await noPainel()).falhas.motivo, /não respondeu/);
  for (let i = 0; i < 4; i++) await rodada();
  assert.equal(tentativas, 2);
});

test("problema na conta para a fila na primeira mensagem, e nenhuma se perde", async () => {
  await ligado();
  for (const [quem, hora] of [[JOAO, "14:30"], [ANA, "15:05"], [{ nome: "Bia", telefone: "(35) 97777-6666" }, "15:40"]]) {
    await marca(quem, { hora });
  }
  relogio(`${TERCA} 13:40`); // falta 1 hora ou mais para os três, e nenhum lembrete saiu
  meta.enviadas = [];
  let tentativas = 0;
  meta.falha = (caminho) => caminho.endsWith("/messages") && ++tentativas && erro(131042, "Business eligibility payment issue");
  for (const vez of [1, 2, 3]) { // o cartão demorou para ser arrumado
    await rodada();
    assert.equal(tentativas, vez);
  }
  assert.equal(await promessa(), null);
  assert.match((await noPainel()).problema, /forma de pagamento/);

  meta.falha = null; // arrumaram o cartão
  await rodada();
  assert.deepEqual(quais(), ["lembrete_2h", "lembrete_2h"], "o das 14:30 já passou da hora: falta menos de 1 hora");
});

test("chave recusada no envio desliga a promessa do site", async () => {
  await ligado();
  site.env.WHATSAPP_TOKEN = "chave-vencida";
  await marca(JOAO);
  assert.equal(await promessa(), null);
  assert.match((await noPainel()).problema, /recusou a chave/);

  comChaves(); // a chave de antes não tinha permissão para enviar
  relogio("2027-01-10 12:05");
  meta.falha = (caminho) => caminho.endsWith("/messages") && erro(131005, "(#131005) Access denied");
  await rodada();
  assert.match((await noPainel()).problema, /recusou a chave/);

  meta.falha = null; // trocaram a chave no Cloudflare
  relogio("2027-01-10 12:10");
  await rodada();
  assert.deepEqual(quais(), ["horario_marcado"], "a confirmação que faltava sai");
});

test("ninguém enche o WhatsApp de outra pessoa marcando e cancelando", async () => {
  await ligado();
  for (let i = 0; i < 9; i++) {
    const { agendamento } = await marca(JOAO);
    assert.equal((await chama("cancelar", { ...JOAO, id: agendamento.id })).status, 200);
  }
  assert.equal(meta.enviadas.length, 6);
  relogio("2027-01-11 12:30");
  await marca(JOAO);
  assert.equal(meta.enviadas.length, 7, "no dia seguinte volta ao normal");
});

// ---------- Lembrete ----------

test("o lembrete sai duas horas antes, uma vez só", async () => {
  await ligado();
  await marca(JOAO);
  meta.enviadas.length = 0;

  relogio(`${TERCA} 12:25`);
  await rodada();
  assert.deepEqual(quais(), []);

  relogio(`${TERCA} 12:30`);
  await rodada();
  assert.equal(meta.enviadas[0].texto.split("\n")[0], "Oi, João! Faltam 2 horas para o seu horário na Brooklyn Barbearia:");
  assert.match(meta.enviadas[0].texto, /\*Hoje, às 14:30\*\nServiço: Corte, com a Daiane/);

  for (const hora of ["12:35", "13:00", "14:00", "14:35"]) { relogio(`${TERCA} ${hora}`); await rodada(); }
  assert.equal(meta.enviadas.length, 1);
});

test("duas rodadas do relógio ao mesmo tempo não repetem o lembrete", async () => {
  await ligado();
  await marca(JOAO);
  meta.enviadas.length = 0;
  relogio(`${TERCA} 12:31`);
  await Promise.all([rodada(), rodada(), rodada()]);
  assert.deepEqual(quais(), ["lembrete_2h"]);
});

test("se o relógio atrasar mais de uma hora, o lembrete não sai errado", async () => {
  await ligado();
  await marca(JOAO);
  meta.enviadas.length = 0;
  relogio(`${TERCA} 13:30`);
  await rodada();
  assert.deepEqual(quais(), []);
});

test("quem marca em cima da hora só recebe a confirmação", async () => {
  await ligado();
  relogio(`${TERCA} 11:31`); // falta menos de 3 horas para as 14:30
  await marca(JOAO);
  await marca(ANA, { hora: "15:05" }); // falta mais de 3
  meta.enviadas.length = 0;
  for (const hora of ["12:31", "13:06"]) { relogio(`${TERCA} ${hora}`); await rodada(); }
  assert.deepEqual(meta.enviadas.map((m) => m.para), ["+5535988887777"]);
});

test("horário cancelado, pelo cliente ou pela Daiane, não gera lembrete", async () => {
  await ligado();
  const joao = await marca(JOAO);
  const ana = await marca(ANA, { hora: "15:05" });
  await chama("cancelar", { ...JOAO, id: joao.agendamento.id });
  await chama("painel/cancelar", { id: ana.agendamento.id }, await entra());
  meta.enviadas.length = 0;
  for (const hora of ["12:30", "13:05"]) { relogio(`${TERCA} ${hora}`); await rodada(); }
  assert.deepEqual(quais(), []);
});

// ---------- Convite depois de 15 dias ----------

/** Roda o relógio às 10h do décimo quinto dia depois da terça e devolve quem foi convidado. */
async function convidados(quando = "2027-01-27 10:00") {
  meta.enviadas.length = 0;
  relogio(quando);
  await rodada();
  return meta.enviadas.filter((m) => m.qual === "convite_15_dias").map((m) => m.para);
}

test("15 dias depois do corte, quem pediu recebe o convite, uma vez só", async () => {
  await ligado();
  await marca(JOAO, { convite: true });
  await marca(ANA, { hora: "15:05", convite: false });
  assert.deepEqual(await convidados("2027-01-26 10:00"), [], "ainda faltava um dia");
  assert.deepEqual(await convidados("2027-01-27 09:55"), [], "só a partir das 10h");
  assert.deepEqual(await convidados(), ["+5535991234567"]);
  assert.equal(meta.enviadas[0].texto, [
    "Oi, João! Faz 15 dias que você cortou o cabelo na Brooklyn Barbearia.",
    "",
    "Que tal cortar de novo? É só escolher o dia e a hora no site.",
  ].join("\n"));
  assert.deepEqual(await convidados("2027-01-27 10:30"), []);
  assert.deepEqual(await convidados("2027-01-28 10:00"), []);
});

test("quem já marcou ou já cortou de novo não recebe convite", async () => {
  await ligado();
  await marca(JOAO, { convite: true });
  await marca(ANA, { hora: "15:05", convite: true });
  relogio("2027-01-20 12:00");
  await marca(JOAO, { data: "2027-01-21" }); // cortou de novo no dia 21
  await marca(ANA, { data: "2027-01-29", servico: "barba" }); // tem barba marcada para o dia 29
  assert.deepEqual(await convidados(), []);
  assert.deepEqual(await convidados("2027-02-05 10:00"), ["+5535991234567"], "os 15 dias contam do último corte");
});

test("só corte de cabelo conta, e quem não cortou não é convidado", async () => {
  await ligado();
  await marca(JOAO, { servico: "barba", convite: true });
  assert.deepEqual(await convidados(), []);
});

test("sem a caixinha na tela, vale a escolha anterior; desmarcar vale na hora", async () => {
  await ligado();
  await marca(JOAO, { convite: true });
  await marca(JOAO, { hora: "15:05", servico: "sobrancelha" });
  assert.deepEqual(await convidados(), ["+5535991234567"]);

  await marca(JOAO, { data: "2027-01-28", convite: false });
  assert.deepEqual(await convidados("2027-02-12 10:00"), []);
});

test("a pessoa para os convites pelo site, e só quem sabe o nome dela consegue", async () => {
  await ligado();
  await marca(JOAO, { convite: true });
  assert.equal((await chama("meus-horarios", JOAO)).convite, true);
  assert.equal((await chama("meus-horarios", { ...JOAO, nome: "Pedro" })).convite, false);

  await chama("parar-convites", { ...JOAO, nome: "Pedro" });
  assert.equal((await chama("meus-horarios", JOAO)).convite, true);
  await chama("parar-convites", JOAO);
  assert.equal((await chama("meus-horarios", JOAO)).convite, false);
  assert.deepEqual(await convidados(), []);
});

test("quem marca para a família para os convites de todos de uma vez", async () => {
  await ligado();
  await marca(JOAO, { convite: true });
  await marca(ANA, { hora: "15:05", convite: true });
  assert.equal((await chama("meus-horarios", { ...JOAO, outros: [ANA] })).convite, true);
  await chama("parar-convites", { ...JOAO, outros: [ANA] });
  assert.equal((await chama("meus-horarios", { ...JOAO, outros: [ANA] })).convite, false);
  assert.deepEqual(await convidados(), []);
});
