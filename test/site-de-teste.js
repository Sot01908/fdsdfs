// O site inteiro de pé para os testes: banco na memória, relógio parado, e o Turnstile e a Meta imitados.
import assert from "node:assert/strict";
import { beforeEach, mock } from "node:test";
import worker from "../src/worker.js";
import { horariosLivres } from "../public/horarios.js";
import { bancoDeTeste } from "./banco-de-teste.js";

export const JOAO = { nome: "João Silva", telefone: "(35) 99123-4567" };
export const ANA = { nome: "Ana", telefone: "(35) 98888-7777" };
export const TERCA = "2027-01-12";
export const SENHA = "senha-de-teste";

/** Põe o relógio da barbearia numa hora, no formato "2027-01-10 12:00". */
export const relogio = (quando) => mock.timers.setTime(Date.parse(`${quando.replace(" ", "T")}:00-03:00`));

export const site = { env: null };
mock.timers.enable({ apis: ["Date"] });
beforeEach(() => {
  site.env = { DB: bancoDeTeste(), SENHA_PAINEL: SENHA, TURNSTILE_SECRET: "segredo-de-teste" };
  relogio("2027-01-10 12:00"); // domingo
  meta.zera();
});

// ---------- Turnstile: cada ficha vale uma vez só e guarda a ação e o site em que foi criada ----------

let numero = 0;
export const ficha = (acao, endereco = "teste") => `${acao} ${endereco} ${++numero}`;
const usadas = new Set();

function turnstile(corpo) {
  assert.equal(corpo.get("secret"), "segredo-de-teste");
  const [action, hostname] = corpo.get("response").split(" ");
  if (usadas.has(corpo.get("response"))) return Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] });
  usadas.add(corpo.get("response"));
  return Response.json({ success: true, action, hostname, "error-codes": [] });
}

// ---------- Meta: aprova os textos, confere as regras dela e guarda o que foi enviado ----------

const variaveis = (texto) => [...texto.matchAll(/\{\{(\w+)\}\}/g)].map(([, nome]) => nome);
const erroDaMeta = (code, message, extra = {}) => Response.json({ error: { code, message, ...extra } }, { status: code === 190 ? 401 : 400 });

export const meta = {
  zera() {
    Object.assign(this, {
      numero: { id: "555", display_phone_number: "+55 35 99999-0000", status: "PENDING" },
      outrosNumeros: [],
      saude: { can_send_message: "AVAILABLE", entities: [] },
      modelos: [], enviadas: [], ativacoes: 0, pedidos: 0,
      aprova: "APPROVED", categoria: {}, falha: null,
    });
  },

  async responde(url, { method, headers, body }) {
    this.pedidos++;
    const caminho = url.replace("https://graph.facebook.com/v27.0/", "").split("?")[0];
    const corpo = body && JSON.parse(body);
    if (headers.authorization !== "Bearer chave-boa") return erroDaMeta(190, "Error validating access token");
    const falha = await this.falha?.(caminho, corpo);
    if (falha) return falha;
    const rota = {
      "GET 1234567890/phone_numbers": () => ({ data: [...this.outrosNumeros, this.numero].filter(Boolean) }),
      "POST 555/register": () => this.ativa(corpo),
      "GET 1234567890/message_templates": () => ({ data: this.modelos }),
      "POST 1234567890/message_templates": () => this.cria(corpo),
      "GET 555": () => ({ id: "555", health_status: this.saude }),
      "POST 555/messages": () => this.envia(corpo),
    }[`${method} ${caminho}`];
    if (!rota) return erroDaMeta(100, `Unsupported request ${method} ${caminho}`, { error_subcode: 33 });
    return Response.json(rota());
  },

  ativa({ messaging_product, pin }) {
    assert.equal(messaging_product, "whatsapp");
    assert.match(pin, /^\d{6}$/);
    this.ativacoes++;
    this.numero.status = "CONNECTED";
    return { success: true };
  },

  cria({ name, language, category, parameter_format, components, message_send_ttl_seconds: validade }) {
    const [corpo, rodape, botoes] = components;
    assert.match(name, /^[a-z0-9_]{1,512}$/);
    assert.equal(language, "pt_BR");
    assert.equal(parameter_format, "named");
    assert.deepEqual([corpo.type, rodape.type, botoes.type], ["BODY", "FOOTER", "BUTTONS"]);
    assert.ok(corpo.text.length <= 1024 && rodape.text.length <= 60, "texto grande demais");
    assert.ok(!/^\s*\{\{|\}\}\s*$/.test(corpo.text), "o texto não pode começar nem terminar com uma variável");
    assert.ok(!/\}\}\W*\{\{/.test(corpo.text), "duas variáveis coladas");
    assert.ok(corpo.text.split(/\s+/).length > 5 * variaveis(corpo.text).length, "variáveis demais para o tamanho do texto");
    assert.deepEqual(corpo.example.body_text_named_params.map((e) => e.param_name), variaveis(corpo.text));
    assert.ok(botoes.buttons.length <= 2, "a Meta aceita até dois links");
    for (const b of botoes.buttons) assert.ok(b.type === "URL" && b.text.length <= 40 && URL.canParse(b.url));
    // A validade só pode ser curta nos avisos; na propaganda, a Meta recusa.
    assert.ok(category === "UTILITY" ? validade >= 30 && validade <= 43_200 : validade === undefined);
    assert.ok(!this.modelos.some((m) => m.texto === corpo.text), "texto igual ao de outro modelo");
    const modelo = { name, language, status: this.aprova, category: this.categoria[name] ?? category, texto: corpo.text };
    this.modelos.push(modelo);
    return { id: "1", status: modelo.status, category: modelo.category };
  },

  envia({ messaging_product, to, type, template }) {
    assert.equal(this.numero.status, "CONNECTED", "número não ativado");
    assert.deepEqual([messaging_product, type, template.language.code], ["whatsapp", "template", "pt_BR"]);
    assert.match(to, /^\+55\d{11}$/);
    const modelo = this.modelos.find((m) => m.name === template.name);
    assert.equal(modelo?.status, "APPROVED", "modelo não aprovado");
    const [{ type: parte, parameters }] = template.components;
    assert.equal(parte, "body");
    assert.deepEqual(parameters.map((p) => p.parameter_name), variaveis(modelo.texto));
    const texto = parameters.reduce((t, p) => t.replace(`{{${p.parameter_name}}}`, p.text), modelo.texto);
    this.enviadas.push({ para: to, qual: template.name, texto });
    return { messages: [{ id: "wamid" }] };
  },
};

export const internet = mock.method(globalThis, "fetch", async (url, pedido) => {
  if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") return turnstile(pedido.body);
  if (url.startsWith("https://graph.facebook.com/v27.0/")) return meta.responde(url, pedido);
  throw assert.fail(`o site tentou abrir ${url}`);
});

// ---------- Pedidos ao site ----------

export const ACOES = {
  marcar: "marcar", "meus-horarios": "meus", cancelar: "meus", "parar-convites": "meus", "painel/entrar": "painel",
};

export async function chama(rota, corpo, cabecalhos = {}) {
  if (ACOES[rota] && corpo) corpo = { ficha: ficha(ACOES[rota]), ...corpo };
  const depois = [];
  const r = await worker.fetch(
    new Request(`https://teste/api/${rota}`, corpo && {
      method: "POST",
      headers: { "content-type": "application/json", ...cabecalhos },
      body: JSON.stringify(corpo),
    } || { headers: cabecalhos }),
    site.env,
    { waitUntil: (tarefa) => depois.push(tarefa) },
  );
  await Promise.all(depois);
  return { status: r.status, cookie: r.headers.get("set-cookie"), cabecalhos: r.headers, ...(await r.json()) };
}

export const marca = (quem, hora = "09:00", servico = "corte", data = TERCA) => chama("marcar", { ...quem, servico, data, hora });
/** Os horários que o site mostraria: ele recebe o que está ocupado e faz esta mesma conta. */
export async function livres(servico = "corte", data = TERCA) {
  const agenda = await chama("agenda");
  const { minutos } = agenda.servicos.find((s) => s.id === servico);
  return horariosLivres(agenda, data, minutos, [...agenda.ocupados, ...agenda.bloqueios], agenda.aPartirDe);
}
export const entra = async () => ({ cookie: (await chama("painel/entrar", { senha: SENHA })).cookie.split(";")[0] });
export const rodada = () => worker.scheduled({}, site.env);
