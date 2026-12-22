import { DatabaseSync } from "node:sqlite";

/** Imita o D1 do Cloudflare com o SQLite do Node, na memória. */
export function bancoDeTeste() {
  const db = new DatabaseSync(":memory:");
  const preparar = (sql, valores = []) => {
    const executa = () => ({ meta: { changes: Number(db.prepare(sql).run(...valores).changes) } });
    return {
      executa,
      bind: (...v) => preparar(sql, v),
      all: async () => ({ results: db.prepare(sql).all(...valores) }),
      first: async () => db.prepare(sql).get(...valores) ?? null,
      run: async () => executa(),
    };
  };
  return {
    prepare: (sql) => preparar(sql),
    // Como no D1, o lote roda inteiro de uma vez, sem outro pedido no meio.
    batch: async (comandos) => comandos.map((c) => c.executa()),
  };
}
