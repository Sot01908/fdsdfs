# Brooklyn Barbearia

Site para marcar horário com a Daiane.

- **Cliente** (`/`): escolhe serviço, dia e hora, e se identifica só com nome e telefone. Em "Meus horários", consulta e cancela.
- **Daiane** (`/painel`): entra com senha, vê os clientes de cada dia, chama no WhatsApp, cancela, e fecha ou libera a agenda (férias, folga, compromisso).

## Mudar preços, serviços e horários

Está tudo em [`src/config.js`](src/config.js). Depois de mudar, publique de novo.

Para férias e folgas não precisa mexer no código: a Daiane faz pelo painel.

## Publicar (grátis, no Cloudflare)

1. Crie uma conta em [dash.cloudflare.com](https://dash.cloudflare.com).
2. Em **Workers & Pages**, crie um projeto importando este repositório do GitHub. O nome do projeto precisa ser `brooklyn-barbearia`, igual ao do arquivo `wrangler.jsonc`.
3. Publique. O banco de dados é criado sozinho.
4. No projeto, abra **Settings → Variables and Secrets** e adicione um **Secret** chamado `SENHA_PAINEL` com a senha da Daiane (8 ou mais caracteres). Sem ela, o painel fica fechado.

O endereço fica parecido com `brooklyn-barbearia.sua-conta.workers.dev`. Dá para usar um domínio próprio depois.

Se preferir o terminal:

```bash
npx wrangler login
```

```bash
npm run deploy
```

```bash
npx wrangler secret put SENHA_PAINEL
```

## Rodar no seu computador

Precisa do Node 22 ou mais novo. Copie `.dev.vars.example` para `.dev.vars` e escolha uma senha.

```bash
npm install
```

```bash
npm run dev
```

Testes:

```bash
npm test
```

## Bom saber

- **Entrar com nome e telefone é prático, mas não é uma senha.** Quem souber os dois consegue ver e cancelar os horários daquela pessoa. Por isso o painel, que mostra o telefone de todo mundo, pede senha.
- Dois clientes nunca ficam com o mesmo horário: o banco confere e grava num comando só.
- Cada telefone pode ter até 3 horários futuros.
