// Tudo o que muda no dia a dia da barbearia fica neste arquivo.
export const config = {
  fuso: "America/Sao_Paulo",

  servicos: [
    { id: "corte", nome: "Corte", minutos: 35, preco: 40 },
    { id: "corte-sobrancelha", nome: "Corte + Sobrancelha", minutos: 55, preco: 50 },
    { id: "corte-barba", nome: "Corte + Barba", minutos: 60, preco: 75 },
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
  diasAFrente: 35, // até quantos dias à frente dá para marcar
  maxPorTelefone: 3, // horários futuros por telefone
};
