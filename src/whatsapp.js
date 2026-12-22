// Conversa com a API oficial do WhatsApp, da Meta, e os textos que ela aprova.
import { config } from "./config.js";

const API = "https://graph.facebook.com/v27.0";
const { lembrete: HORAS, convite: DIAS } = config.whatsapp;

/** Problema contado pela Meta. `semAcesso` quer dizer que nada sai até alguém arrumar a chave. */
export class ErroDaMeta extends Error {
  constructor(mensagem, semAcesso = false) {
    super(mensagem);
    this.semAcesso = semAcesso;
  }
}

/** O que fazer nos problemas mais prováveis. Os outros aparecem com o texto da Meta, em inglês. */
const EXPLICA = {
  368: "A Meta suspendeu a conta do WhatsApp. Veja o motivo no Gerenciador do WhatsApp.",
  131030: "O número de teste da Meta só envia para telefones cadastrados lá.",
  131031: "A Meta suspendeu a conta do WhatsApp. Veja o motivo no Gerenciador do WhatsApp.",
  131042: "Falta a forma de pagamento na conta da Meta, ou o cartão foi recusado.",
  133005: "Esse número já tinha um PIN de outro serviço. Troque o PIN no Gerenciador do WhatsApp e tente de novo.",
  133006: "O número ainda não foi confirmado na Meta com o código que chega por SMS ou ligação.",
  133015: "Esse número acabou de ser apagado do WhatsApp. Espere 5 minutos e tente de novo.",
  133016: "Muitas tentativas de ativar o número. Espere 3 dias e tente de novo.",
};

async function meta(env, caminho, corpo) {
  let resposta;
  try {
    resposta = await fetch(`${API}/${caminho}`, {
      method: corpo ? "POST" : "GET",
      headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "content-type": "application/json" },
      body: corpo && JSON.stringify(corpo),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ErroDaMeta("A Meta não respondeu. Tente de novo em alguns minutos.");
  }
  const dados = await resposta.json().catch(() => ({}));
  if (resposta.ok) return dados;

  const { code, error_subcode: subcodigo, message, error_user_msg: explicacao, error_data: extra } = dados.error ?? {};
  // 0, 3, 10, 190 e 200 a 299: chave vencida, apagada ou sem permissão.
  if ([0, 3, 10, 190].includes(code) || (code >= 200 && code < 300)) {
    throw new ErroDaMeta("A Meta recusou a chave do WhatsApp. Ela pode ter vencido ou estar sem permissão.", true);
  }
  if (code === 100 && subcodigo === 33) {
    throw new ErroDaMeta("A Meta não achou a conta. Confira o número em WHATSAPP_CONTA e se a chave tem acesso a ela.", true);
  }
  throw new ErroDaMeta(EXPLICA[code] ?? `${explicacao ?? extra?.details ?? message ?? `A Meta respondeu ${resposta.status}.`} (erro ${code ?? "sem número"})`);
}

// ---------- Textos ----------

const link = (text, caminho) => ({ type: "URL", text, url: config.site + caminho });
const SE_NAO_VIER = "Se não puder vir, cancele pelo site. Assim o horário fica livre para outra pessoa.";
const RODAPE = "Mensagem automática. As respostas não são lidas.";

/**
 * A Meta aprova cada texto antes do primeiro envio. Para mudar um que já foi aprovado,
 * troque também o nome: assim o site pede a aprovação do novo sozinho.
 */
const MODELOS = {
  confirmacao: {
    nome: "horario_marcado",
    categoria: "UTILITY",
    validade: 12 * 3600, // o máximo que a Meta permite
    texto: `Oi, {{nome}}! Seu horário na Brooklyn Barbearia está marcado:\n\n*{{dia}}, às {{hora}}*\nServiço: {{servico}}, com a Daiane\n\n${SE_NAO_VIER}`,
    exemplo: { nome: "João", dia: "Terça-feira, 12 de janeiro", hora: "14:30", servico: "Corte + Barba" },
    botoes: [link("Ver ou cancelar", "/#meus")],
  },
  lembrete: {
    nome: `lembrete_${HORAS}h`,
    categoria: "UTILITY",
    validade: 3600, // com o celular desligado por mais de 1 hora, "faltam 2 horas" já enganaria
    texto: `Oi, {{nome}}! ${HORAS === 1 ? "Falta 1 hora" : `Faltam ${HORAS} horas`} para o seu horário na Brooklyn Barbearia:\n\n*Hoje, às {{hora}}*\nServiço: {{servico}}, com a Daiane\n\n${SE_NAO_VIER}`,
    exemplo: { nome: "João", hora: "14:30", servico: "Corte + Barba" },
    botoes: [link("Ver ou cancelar", "/#meus")],
  },
  convite: {
    nome: `convite_${DIAS}_dias`,
    categoria: "MARKETING",
    texto: `Oi, {{nome}}! Faz ${DIAS} dias que você cortou o cabelo na Brooklyn Barbearia.\n\nQue tal cortar de novo? É só escolher o dia e a hora no site.`,
    exemplo: { nome: "João" },
    botoes: [link("Marcar horário", "/"), link("Parar convites", "/#meus")],
  },
};

const comoAMetaPede = (m) => ({
  name: m.nome,
  language: "pt_BR",
  category: m.categoria,
  parameter_format: "named",
  ...(m.validade && { message_send_ttl_seconds: m.validade }),
  components: [
    {
      type: "BODY",
      text: m.texto,
      example: { body_text_named_params: Object.entries(m.exemplo).map(([param_name, example]) => ({ param_name, example })) },
    },
    { type: "FOOTER", text: RODAPE },
    { type: "BUTTONS", buttons: m.botoes },
  ],
});

// ---------- Conta ----------

/** Acha o número da conta e o ativa. A Meta só faz isso por aqui: não há botão para isso no site dela. */
export async function ativaNumero(env) {
  const { data = [] } = await meta(env, `${env.WHATSAPP_CONTA}/phone_numbers?fields=id,display_phone_number,status,account_mode`);
  // O número de teste que a Meta cria só vale se não houver um de verdade.
  const numero = data.find((n) => n.account_mode !== "SANDBOX") ?? data[0];
  if (!numero) throw new ErroDaMeta("A conta do WhatsApp ainda não tem número. Adicione um na Meta e tente de novo.");
  if (numero.status !== "CONNECTED") {
    // O pedido ainda exige um PIN de 6 números. Os últimos da conta servem: são sempre os mesmos.
    await meta(env, `${numero.id}/register`, { messaging_product: "whatsapp", pin: env.WHATSAPP_CONTA.slice(-6) });
  }
  return { id: numero.id, visor: numero.display_phone_number };
}

/** Pede a aprovação dos textos que faltam e devolve a situação de cada um. */
export async function confereModelos(env) {
  const { data = [] } = await meta(env, `${env.WHATSAPP_CONTA}/message_templates?fields=name,status,category,language&limit=250`);
  const situacao = {};
  for (const [tipo, modelo] of Object.entries(MODELOS)) {
    try {
      const la = data.find((m) => m.name === modelo.nome && m.language === "pt_BR")
        ?? await meta(env, `${env.WHATSAPP_CONTA}/message_templates`, comoAMetaPede(modelo));
      // A Meta pode aprovar um aviso como propaganda, que custa 9 vezes mais. Aí ele não sai.
      situacao[tipo] = la.category === modelo.categoria ? la.status : "MAIS_CARO";
    } catch (erro) {
      if (erro.semAcesso) throw erro;
      situacao[tipo] = erro.message; // um texto com problema não segura os outros
    }
  }
  return situacao;
}

/** Motivo de a Meta estar impedindo os envios (falta de pagamento, conta suspensa), ou vazio se está tudo bem. */
export async function impedimento(env, numero) {
  const { health_status: saude } = await meta(env, `${numero}?fields=health_status`);
  if (saude?.can_send_message !== "BLOCKED") return "";
  const erro = saude.entities?.flatMap((e) => (e.can_send_message === "BLOCKED" ? e.errors ?? [] : []))[0];
  if (!erro) return "A Meta suspendeu os envios. Veja o motivo no Gerenciador do WhatsApp.";
  return EXPLICA[erro.error_code] ?? `${erro.error_description} ${erro.possible_solution ?? ""} (erro ${erro.error_code})`;
}

export const envia = (env, numero, tipo, telefone, valores) =>
  meta(env, `${numero}/messages`, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: `55${telefone}`,
    type: "template",
    template: {
      name: MODELOS[tipo].nome,
      language: { code: "pt_BR" },
      components: [{
        type: "body",
        parameters: Object.keys(MODELOS[tipo].exemplo).map((nome) => ({ type: "text", parameter_name: nome, text: valores[nome] })),
      }],
    },
  });
