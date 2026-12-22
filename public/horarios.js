// Contas e textos de dias e horários. O site, o painel e o servidor usam este mesmo arquivo, para os três concordarem.
// Datas são textos no horário da barbearia: "2027-01-06" e "2027-01-06 09:35". Meses, "2027-01".
// Nesse formato, comparar textos é o mesmo que comparar datas.

const emUTC = (data) => new Date(`${data}T00:00:00Z`);

/** 0 = domingo, 1 = segunda ... 6 = sábado. */
export const diaDaSemana = (data) => emUTC(data).getUTCDay();

export function somaDias(data, dias) {
  const d = emUTC(data);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export function somaMeses(mes, meses) {
  const d = emUTC(`${mes}-01`);
  d.setUTCMonth(d.getUTCMonth() + meses);
  return d.toISOString().slice(0, 7);
}

/** Escreve uma data em português: "6 de janeiro", "1º de dezembro". */
export const formato = (opcoes) => {
  const f = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", ...opcoes });
  return (data) => f.format(emUTC(data.slice(0, 10))).replace(/\b1 de/, "1º de");
};

/** A agenda chega até o ano que vem: sem o ano, "23 de dezembro" poderia ser amanhã ou daqui a um ano. */
export const anoSeOutro = (data, esteAno = String(new Date().getFullYear())) =>
  (data.startsWith(esteAno) ? "" : ` de ${data.slice(0, 4)}`);

const diaPorExtenso = formato({ weekday: "long", day: "numeric", month: "long" });
export const dataPorExtenso = (data, esteAno) => diaPorExtenso(data) + anoSeOutro(data, esteAno);

export const emMinutos = (hora) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));

export const emHora = (min) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Pedaços livres do dia, em minutos: o expediente menos o que já está ocupado. */
function vagas({ expediente }, data, ocupados) {
  const livres = [];
  for (const [abre, fecha] of expediente[diaDaSemana(data)] ?? []) {
    let cursor = `${data} ${abre}`;
    const limite = `${data} ${fecha}`;
    const noPeriodo = ocupados
      .filter((o) => o.inicio < limite && o.fim > cursor)
      .sort((a, b) => (a.inicio < b.inicio ? -1 : 1));
    for (const o of noPeriodo) {
      if (o.inicio > cursor) livres.push([cursor, o.inicio]);
      if (o.fim > cursor) cursor = o.fim;
    }
    if (cursor < limite) livres.push([cursor, limite]);
  }
  return livres.map(([a, b]) => [emMinutos(a.slice(11)), emMinutos(b.slice(11))]);
}

/** Horários que dá para oferecer num dia para um serviço dessa duração. */
export function horariosLivres(agenda, data, minutos, ocupados, aPartirDe = data) {
  const horarios = [];
  for (const [de, ate] of vagas(agenda, data, ocupados)) {
    for (let t = de; t + minutos <= ate; t += agenda.passo) {
      if (`${data} ${emHora(t)}` >= aPartirDe) horarios.push(emHora(t));
    }
  }
  return horarios;
}

/** Domingo, segunda, folga ou férias: mesmo sem nenhum cliente, não sobra um minuto aberto. */
export const estaFechado = (agenda, data) => !horariosLivres(agenda, data, 1, agenda.bloqueios).length;
