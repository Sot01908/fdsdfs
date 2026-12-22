import assert from "node:assert/strict";
import test from "node:test";
import { config } from "../src/config.js";
import { chaveDoNome, dataValida, diasDeTrabalho, horariosLivres, limpaNome, limpaTelefone } from "../src/agenda.js";

const TERCA = "2027-01-12";
const SABADO = "2027-01-16";
const livres = (data, minutos, ocupados = [], aPartirDe = "2027-01-01 00:00") =>
  horariosLivres(config, data, minutos, ocupados, aPartirDe);

test("seis cortes cabem certinho na manhã, e o almoço fica livre", () => {
  assert.deepEqual(livres(TERCA, 35), [
    "09:00", "09:35", "10:10", "10:45", "11:20", "11:55",
    "14:30", "15:05", "15:40", "16:15", "16:50", "17:25",
  ]);
});

test("sábado vai das 9h às 14h, sem intervalo", () => {
  assert.deepEqual(livres(SABADO, 35), ["09:00", "09:35", "10:10", "10:45", "11:20", "11:55", "12:30", "13:05"]);
});

test("serviço longo só aparece onde cabe inteiro", () => {
  assert.deepEqual(livres(TERCA, 225), ["14:30"]);
  assert.deepEqual(livres(TERCA, 120), ["09:00", "09:35", "10:10", "14:30", "15:05", "15:40", "16:15"]);
});

test("depois de um horário ocupado, a oferta recomeça colada nele", () => {
  const ocupado = [{ inicio: `${TERCA} 09:35`, fim: `${TERCA} 10:35` }];
  assert.deepEqual(livres(TERCA, 35, ocupado).slice(0, 5), ["09:00", "10:35", "11:10", "11:45", "14:30"]);
});

test("bloqueio de vários dias fecha o dia inteiro", () => {
  assert.deepEqual(livres(TERCA, 10, [{ inicio: "2027-01-11 00:00", fim: "2027-01-14 00:00" }]), []);
});

test("bloqueios que se sobrepõem não abrem vaga no meio", () => {
  const ocupados = [
    { inicio: `${TERCA} 09:00`, fim: `${TERCA} 12:00` },
    { inicio: `${TERCA} 09:30`, fim: `${TERCA} 10:00` },
  ];
  assert.deepEqual(livres(TERCA, 30, ocupados)[0], "12:00");
});

test("não oferece horário que já passou", () => {
  assert.equal(livres(TERCA, 35, [], `${TERCA} 16:20`)[0], "16:50");
});

test("abre só de terça a sábado", () => {
  const semana = new Set(diasDeTrabalho(config, "2027-01-10").map((d) => new Date(`${d}T00:00Z`).getUTCDay()));
  assert.deepEqual([...semana].sort(), [2, 3, 4, 5, 6]);
});

test("telefone aceita formatos comuns e recusa lixo", () => {
  for (const t of ["(35) 99123-4567", "35991234567", "+55 35 99123-4567", "035 99123-4567", "+55 (035) 99123-4567"]) {
    assert.equal(limpaTelefone(t), "35991234567");
  }
  assert.equal(limpaTelefone("055 99123-4567"), "55991234567", "55 também é DDD, em Santa Maria");
  assert.equal(limpaTelefone("(35) 3531-1234"), "3535311234");
  for (const t of ["", "991234567", "00000000000", "35 1234", null]) assert.equal(limpaTelefone(t), null);
});

test("nome ignora acento, maiúscula e sobrenome na hora de entrar", () => {
  assert.equal(chaveDoNome("João Silva"), chaveDoNome("joao"));
  assert.notEqual(chaveDoNome("João"), chaveDoNome("Joana"));
  assert.equal(limpaNome("  Ana   Lúcia "), "Ana Lúcia");
  for (const n of ["", "a", "123", "x".repeat(61)]) assert.equal(limpaNome(n), null);
});

test("datas que não existem são recusadas", () => {
  assert.ok(dataValida("2027-02-28"));
  for (const d of ["2027-02-30", "2027-13-01", "12/01/2027", undefined]) assert.ok(!dataValida(d));
});
