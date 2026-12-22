// Tudo o que muda no dia a dia da barbearia fica neste arquivo.
export const config = {
  fuso: "America/Sao_Paulo",
  site: "https://agenda.brooklynbarbearia.workers.dev", // usado nos botões das mensagens do WhatsApp

  // `corte: true` marca os serviços que contam como corte de cabelo no convite do WhatsApp.
  servicos: [
    { id: "corte", nome: "Corte", minutos: 35, preco: 40, corte: true },
    { id: "corte-sobrancelha", nome: "Corte + Sobrancelha", minutos: 55, preco: 50, corte: true },
    { id: "corte-barba", nome: "Corte + Barba", minutos: 60, preco: 75, corte: true },
    { id: "barba", nome: "Barba", minutos: 35, preco: 40 },
    { id: "sobrancelha", nome: "Sobrancelha", minutos: 10, preco: 15 },
    { id: "luzes", nome: "Luzes", minutos: 120, preco: 120 },
    { id: "platinado", nome: "Platinado", minutos: 225, preco: 150 },
  ],

  // 0 = domingo, 1 = segunda ... 6 = sábado. Dia que não aparece aqui está fechado.
  // Cada par é [abre, fecha]. O intervalo entre dois pares é o almoço.
  // Todo serviço precisa terminar até a hora de fechar.
  expediente: {
    2: [["09:00", "12:30"], ["14:30", "18:30"]],
    3: [["09:00", "12:30"], ["14:30", "19:00"]],
    4: [["09:00", "12:30"], ["14:30", "21:00"]],
    5: [["09:00", "12:30"], ["14:30", "21:00"]],
    6: [["09:00", "14:00"]],
  },

  // De quantos em quantos minutos os horários são oferecidos. É a duração de um
  // corte, então a agenda enche sem deixar buracos.
  passo: 35,

  antecedencia: 60, // minutos entre marcar e ser atendido
  mesesAFrente: 12, // até quantos meses à frente dá para marcar: 12 vai até o fim deste mesmo mês, no ano que vem
  maxPorTelefone: 3, // horários futuros por telefone

  // Mensagens automáticas no WhatsApp. Só saem depois de ligadas no painel (veja o README).
  whatsapp: {
    lembrete: 2, // horas antes do horário
    convite: 15, // dias depois do último corte
    horaDoConvite: "10:00",
  },
};
