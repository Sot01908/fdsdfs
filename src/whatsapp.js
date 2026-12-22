// Conversa com a API oficial do WhatsApp, da Meta, e os textos que ela aprova.
import { config } from "./config.js";

const API = "https://graph.facebook.com/v27.0";
const { lembrete: HORAS, convite: DIAS } = config.whatsapp;

/**
 * Problema contado pela Meta.
 *   semAcesso:   nada sai até alguém arrumar a chave ou a conta
 *   passageiro:  a Meta está fora do ar ou sobrecarregada, e a mensagem não saiu
 *   semResposta: a mensagem pode ter saído ou não
 */
export class ErroDaMeta extends Error {
  constructor(mensagem, { semAcesso = false, passageiro = false, semResposta = false } = {}) {
    super(mensagem);
    Object.assign(this, { semAcesso, passageiro, semResposta });
  }
}

/** O que fazer nos problemas mais prováveis. Os outros aparecem com o texto da Meta, em inglês. */
const EXPLICA = {
  368: "A Meta suspendeu a conta do WhatsApp. Veja o motivo no Gerenciador do WhatsApp.",
  130497: "A Meta não deixa essa conta enviar para o Brasil. Confira se o endereço da empresa na Meta está no Brasil.",
  131030: "O número de teste da Meta só envia para telefones cadastrados lá.",
  131031: "A Meta bloqueou a conta do WhatsApp, ou o PIN do número está diferente. Veja o motivo no Gerenciador do WhatsApp.",
  131042: "Falta a forma de pagamento na conta da Meta, ou o cartão foi recusado.",
  131045: "O número não está ativo na Meta. Desligue e ligue as mensagens para ativar de novo.",
  133005: "Esse número já tinha um PIN de outro serviço. No Gerenciador do WhatsApp, troque o PIN pelos 6 últimos números do ID da conta e tente de novo.",
  133006: "O número ainda não foi confirmado na Meta com o código que chega por SMS ou ligação.",
  133010: "O número não está ativo na Meta. Desligue e ligue as mensagens para ativar de novo.",
  133015: "Esse número acabou de ser apagado do WhatsApp. Espere 5 minutos e tente de novo.",
  133016: "Muitas tentativas de ativar o número. Espere 3 dias e tente de novo.",
};

/** Problemas da conta inteira: nenhuma mensagem sai até alguém arrumar. */
const DA_CONTA = [368, 130497, 131031, 131042, 131045, 133010];

/** Problemas da própria Meta, que passam sozinhos. */
const PASSAGEIROS = [1, 2, 4, 80007, 130429, 131000, 131016, 131057, 133004];

async function meta(env, caminho, corpo) {
  let resposta;
  try {
    resposta = await fetch(`${API}/${caminho}`, {
      method: corpo ? "POST" : "GET",
      headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "content-type": "application/json" },
      body: corpo && JSON.stringify(corpo),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ErroDaMeta("A Meta não respondeu. Tente de novo em alguns minutos.", { semResposta: true });
  }
  const dados = await resposta.json().catch(() => ({}));
  if (resposta.ok) return dados;

  const { code, error_subcode: subcodigo, message, error_user_msg: explicacao, error_data: extra } = dados.error ?? {};
  // 0, 3, 10, 190 e 200 a 299: chave vencida, apagada ou sem permissão.
  if ([0, 3, 10, 190, 131005].includes(code) || (code >= 200 && code < 300)) {
    throw new ErroDaMeta("A Meta recusou a chave do WhatsApp. Ela pode ter vencido ou estar sem permissão.", { semAcesso: true });
  }
  // Com o ID de outra coisa, como o do número, a Meta só diz que o campo não existe.
  if ([33, 803].includes(code) || (code === 100 && (subcodigo === 33 || /nonexisting field/.test(message)))) {
    throw new ErroDaMeta("A Meta não achou a conta. Confira o número em WHATSAPP_CONTA e se a chave tem acesso a ela.", { semAcesso: true });
  }
  throw new ErroDaMeta(
    EXPLICA[code] ?? `${explicacao ?? extra?.details ?? message ?? `A Meta respondeu ${resposta.status}.`} (erro ${code ?? "sem número"})`,
    { semAcesso: DA_CONTA.includes(code), passageiro: PASSAGEIROS.includes(code) },
  );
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

/** O ID da conta, sem o espaço que costuma vir junto ao copiar. */
const idDaConta = (env) => env.WHATSAPP_CONTA.trim();

const doBrasil = (n) => Boolean(n.display_phone_number?.startsWith("+55"));
const perdido = (n) => ["BANNED", "DELETED", "MIGRATED"].includes(n.status);

/** Acha o número da conta e o ativa. A Meta só faz isso por aqui: não há botão para isso no site dela. */
export async function ativaNumero(env) {
  const { data = [] } = await meta(env, `${idDaConta(env)}/phone_numbers?fields=id,display_phone_number,status`);
  // O número de teste que a Meta cria só vale se não houver um de verdade.
  const numero = data.find((n) => doBrasil(n) && n.status === "CONNECTED")
    ?? data.find((n) => doBrasil(n) && !perdido(n))
    ?? data[0];
  if (!numero) throw new ErroDaMeta("A conta do WhatsApp ainda não tem número. Adicione um na Meta e tente de novo.");
  if (numero.status !== "CONNECTED") {
    // O pedido ainda exige um PIN de 6 números. Os últimos da conta servem: são sempre os mesmos.
    await meta(env, `${numero.id}/register`, { messaging_product: "whatsapp", pin: idDaConta(env).slice(-6) });
  }
  return { id: numero.id, visor: numero.display_phone_number };
}

/** Pede a aprovação dos textos que faltam e devolve a situação de cada um. */
export async function confereModelos(env) {
  const { data = [] } = await meta(env, `${idDaConta(env)}/message_templates?fields=name,status,category,language&limit=250`);
  const situacao = {};
  for (const [tipo, modelo] of Object.entries(MODELOS)) {
    try {
      const la = data.find((m) => m.name === modelo.nome && m.language === "pt_BR")
        ?? await meta(env, `${idDaConta(env)}/message_templates`, comoAMetaPede(modelo));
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
  // A situação geral pode vir "BLOCKED" só porque o número não recebe ligações por central (SIP), que o site não usa.
  const presa = saude?.entities?.find((e) => e.can_send_message === "BLOCKED");
  if (!presa) return "";
  const erro = presa.errors?.find((e) => !/\bSIP\b/.test(e.error_description));
  if (!erro) return "A Meta suspendeu os envios. Veja o motivo no Gerenciador do WhatsApp.";
  return EXPLICA[erro.error_code] ?? `${erro.error_description} ${erro.possible_solution ?? ""} (erro ${erro.error_code})`;
}

export const envia = (env, numero, tipo, telefone, valores) =>
  meta(env, `${numero}/messages`, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: `+55${telefone}`,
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
