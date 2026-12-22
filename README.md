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

### Mensagens no WhatsApp

O site pode mandar três mensagens sozinho, pelo caminho oficial da Meta, dona do WhatsApp:

| Mensagem | Quando sai | Quem recebe | Preço por entrega |
| --- | --- | --- | --- |
| Confirmação | Assim que a pessoa marca | Quem marcou com um celular | R$ 0,035 |
| Lembrete | 2 horas antes do horário | Quem marcou com mais de 3 horas de antecedência | R$ 0,035 |
| Convite para cortar de novo | 15 dias depois do último corte, às 10h | Quem pediu na caixinha e não tem outro horário marcado | R$ 0,32 |

Elas vêm **desligadas**, e o site só fala delas depois de ligadas. Para ligar:

1. **Separe um número que não esteja no WhatsApp**, de preferência um chip novo. Um número já em uso teria que ser apagado do aplicativo antes, e as conversas iriam junto.
2. **Crie o app.** Em [Meta for Developers](https://developers.facebook.com/apps), clique em **Create App**, escolha **Connect with customers through WhatsApp** e, no fim, clique em **Start using the API**. Abre a tela **API Setup**.
3. **Crie a conta do WhatsApp e adicione o número** nessa tela. O número é confirmado com um código que chega por SMS ou ligação. Copie dali o **ID da conta** (*WhatsApp Business Account ID* ou *Messaging account ID*). Não é o *Phone number ID*.
4. **Cadastre o cartão** nas [contas do WhatsApp da empresa](https://business.facebook.com/latest/settings/whatsapp_account). Sem ele, a Meta não entrega.
5. **Gere a chave.** Em [Usuários do sistema](https://business.facebook.com/latest/settings/system_users), adicione um do tipo **Admin**. Em **Assign assets**, dê a ele o app, com **Manage app**. Depois clique em **Generate token**, escolha o app, a validade **sem vencimento** e as permissões `business_management`, `whatsapp_business_messaging` e `whatsapp_business_management`.
6. **Guarde no Cloudflare**, do mesmo jeito da senha do painel, mais dois itens do tipo **Secret**: `WHATSAPP_CONTA`, com o ID do passo 3, e `WHATSAPP_TOKEN`, com a chave do passo 5.
7. **Ligue.** No painel da Daiane, toque em **Ligar mensagens**. O site ativa o número e pede à Meta a aprovação dos textos, que costuma sair em minutos e leva no máximo um dia. Depois disso, as mensagens começam sozinhas.

Bom saber:

- **Quem faltar também é convidado depois de 15 dias**, porque o site não sabe quem veio. Para evitar, cancele o horário da pessoa no painel no mesmo dia.
- **As respostas não são lidas por ninguém**, e a mensagem avisa isso.
- Os prazos (2 horas, 15 dias, 10h) ficam em [`src/config.js`](src/config.js) e os textos em [`src/whatsapp.js`](src/whatsapp.js). Ao mudar um texto já aprovado, mude também o `nome` dele, para a Meta aprovar o novo.
- Se a Meta parar de aceitar os envios (cartão recusado, chave vencida, texto reprovado), o painel mostra o motivo, e o site deixa de prometer as mensagens.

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
