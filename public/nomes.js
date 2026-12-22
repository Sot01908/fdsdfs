// Como tratar o nome dos clientes. O site, o painel e o servidor usam este mesmo arquivo, para os três concordarem.

const TRATAMENTO = /^(?:seu|dona|d|sra?|senhora?|dra?)\.?\s+(?=\p{L}{2})/iu;

export const maiuscula = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);

/** Primeiro nome sem acento nem maiúscula: "João Silva" e "joao" são o mesmo cliente. "Seu Antônio" e "Antônio" também. */
export const chaveDoNome = (nome) =>
  nome.replace(TRATAMENTO, "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(" ")[0];

/**
 * Como chamar a pessoa numa mensagem: "Antônio" ou, se ela marcou assim, "Seu Antônio".
 * Só o primeiro nome, e só letras: ninguém pode mandar um link ou um recado em nome da barbearia.
 */
export function comoChamar(nome) {
  const [tratamento = ""] = nome.match(TRATAMENTO) ?? [];
  const [primeiro] = nome.slice(tratamento.length).match(/\p{L}[\p{L}\p{M}'’-]*\p{L}/u);
  return maiuscula(tratamento) + maiuscula(primeiro.slice(0, 25));
}
