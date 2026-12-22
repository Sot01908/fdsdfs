# Brooklyn Barbearia

Site para marcar horário com a Daiane.

- **Cliente** (`/`): escolhe serviço, dia e hora, e se identifica só com nome e telefone. Em "Meus horários", consulta e cancela.
- **Daiane** (`/painel`): entra com senha, vê os clientes de cada dia, chama no WhatsApp, cancela, e fecha ou libera a agenda (férias, folga, compromisso).

## Mudar preços, serviços e horários

Está tudo em [`src/config.js`](src/config.js). Depois de mudar, publique de novo.

Para férias e folgas não precisa mexer no código: a Daiane faz pelo painel.

## No ar

O site está em **https://agenda.brooklynbarbearia.workers.dev** e o painel da Daiane em **/painel**, no plano grátis do Cloudflare.

### Senha do painel

Sem ela, o painel fica fechado. Para criar ou trocar:

1. Em [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages), abra **agenda** e vá em **Settings**.
2. Em **Variables and Secrets**, clique em **Add**.
3. Escolha o tipo **Secret**, com o nome `SENHA_PAINEL` e a senha da Daiane no valor (8 ou mais caracteres).
4. Clique em **Deploy**.

### Proteção contra robôs

Ao marcar, consultar, cancelar e entrar no painel, o [Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile) do Cloudflare confere se é uma pessoa. Quase ninguém percebe: uma caixinha para marcar só aparece quando ele desconfia.

- A chave pública fica em [`public/comum.js`](public/comum.js). A secreta fica só no Cloudflare, em **Variables and Secrets**, com o nome `TURNSTILE_SECRET`. Sem ela, ninguém consegue marcar.
- Se o endereço do site mudar, inclua o novo em **Turnstile → Brooklyn Barbearia (agenda) → Hostname Management**. Sem isso, o site para de aceitar marcações.

### Link no WhatsApp

Quem recebe o link vê a imagem [`public/previa.png`](public/previa.png), com o título e o texto das linhas `og:` no topo de [`public/index.html`](public/index.html). Se o endereço do site mudar, troque nessas linhas também.

### Publicar mudanças

Para publicar sozinho a cada envio ao GitHub: em **agenda → Settings → Builds**, clique em **Connect** e escolha este repositório.

Ou pelo terminal:

```bash
npx wrangler login
```

```bash
npm run deploy
```

## Rodar no seu computador

Precisa do Node 22 ou mais novo. Copie `.dev.vars.example` para `.dev.vars` e escolha uma senha. A proteção contra robôs usa ali uma chave de teste, que aprova todo mundo.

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
