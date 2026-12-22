# Brooklyn Barbearia

Site para marcar horário com a Daiane.

- **Cliente** (`/`): escolhe serviço, dia e hora, e se identifica só com nome e telefone. Em "Meus horários", consulta e cancela. Quem marca para mais de uma pessoa no mesmo celular vê todas juntas.
- **Daiane** (`/painel`): entra com senha e vê os clientes de cada dia. Marca quem liga ou chega sem hora, cancela e avisa no WhatsApp com o recado já escrito, e fecha ou libera a agenda (férias, folga, compromisso).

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

1. **Separe um chip novo**, com um número que não esteja no WhatsApp. Não o cadastre no aplicativo, nem no WhatsApp Business. Guarde o chip e mantenha a linha ativa: se precisar confirmar o número de novo, o código chega nele.
2. **Entre na Meta.** Abra [Meta for Developers](https://developers.facebook.com/apps) com uma conta do Facebook e faça o cadastro de desenvolvedor.
3. **Crie o app.** Clique em **Create App**, ponha um nome e o seu e-mail e escolha **Connect with customers through WhatsApp**. Depois escolha ou crie o **portfólio de negócios** da barbearia, com endereço no Brasil. Termine em **Create app** e clique em **Start using the API**. Abre a tela **API Setup**. Os botões podem aparecer em português.
4. **Adicione o número do chip** nessa tela. A Meta já cria uma conta e um número **de teste**, que não servem. Ao criar a conta de verdade, escolha a moeda **real (BRL)** e o fuso de **São Paulo**: a moeda não muda depois. Confirme o número com o código que chega por SMS ou ligação e deixe-o escolhido em **From**. Só então copie o **ID da conta** (*Messaging account ID* ou *WhatsApp Business Account ID*). Não é o *Phone number ID*.
5. **Confira se a moeda é o real e cadastre o cartão** nas [contas do WhatsApp da empresa](https://business.facebook.com/latest/settings/whatsapp_account). Sem ele, a Meta não entrega.
6. **Preencha o perfil do número** no [Gerenciador do WhatsApp](https://business.facebook.com/latest/whatsapp_manager/): nome da barbearia, endereço, site e um telefone em que alguém responda. No começo, o cliente pode ver o número no lugar do nome, até a Meta aprovar o nome.
7. **Gere a chave.** Em [Usuários do sistema](https://business.facebook.com/latest/settings/system_users), adicione um do tipo **Admin**. Em **Assign assets**, dê a ele o app, com **Manage app**. Depois clique em **Generate token**, escolha o app, a validade **sem vencimento** e as permissões `whatsapp_business_messaging` e `whatsapp_business_management`.
8. **Guarde no Cloudflare**, do mesmo jeito da senha do painel, mais dois itens do tipo **Secret**: `WHATSAPP_CONTA`, com o ID do passo 4, e `WHATSAPP_TOKEN`, com a chave do passo 7.
9. **Ligue.** No painel da Daiane, toque em **Ligar mensagens**. O site ativa o número e pede à Meta a aprovação dos textos, que costuma sair em minutos e leva no máximo um dia. Depois disso, as mensagens começam sozinhas.

Teste antes de divulgar, de preferência com a barbearia fechada, porque quem marcar já recebe a mensagem de verdade:

1. Quando o painel disser que estão ligadas, marque um horário com o seu celular. Confira nome, dia, hora e o botão da mensagem.
2. Repita com um celular que nunca foi cadastrado na Meta. Se só o seu receber, a conta é a de teste (volte ao passo 4) ou falta publicar o app: na Meta, abra o app e clique em **Publish** no menu. Ela pede um ícone e o endereço de uma página de privacidade, que o site ainda não tem.
3. Cancele um. Deixe o outro, para ver o lembrete 2 horas antes.

Se algo sair errado, **Desligar mensagens** para tudo na hora.

Bom saber:

- **Quem faltar também é convidado depois de 15 dias**, a não ser que a Daiane toque em **Faltou** no painel, no mesmo dia.
- **O painel avisa quando a Meta para tudo**: cartão, chave, conta ou texto. Mas o site não fica sabendo se uma mensagem deixou de chegar a uma pessoa, por exemplo porque ela não tem WhatsApp.
- **As respostas não são lidas por ninguém**, e a mensagem avisa isso. Se alguém pedir para não receber mais convites, abra **Meus horários** no site, digite o nome e o celular da pessoa e toque em **Parar convites**.
- **Trocou de número ou de conta?** Toque em **Desligar mensagens** e depois em **Ligar mensagens**.
- Uma conta nova pode escrever para até 250 pessoas diferentes por dia, sem precisar verificar a empresa.
- Os prazos (2 horas, 15 dias, 10h) ficam em [`src/config.js`](src/config.js) e os textos em [`src/whatsapp.js`](src/whatsapp.js). Ao mudar um texto já aprovado, mude também o `nome` dele, para a Meta aprovar o novo.

### Link no WhatsApp

Quem recebe o link vê a imagem [`public/previa.png`](public/previa.png), com o título e o texto das linhas `og:` no topo de [`public/index.html`](public/index.html). Se o endereço do site mudar, troque nessas linhas também.

### Publicar mudanças

O jeito mais fácil é uma vez só: em **agenda → Settings → Builds**, clique em **Connect** e escolha este repositório. Daí em diante, tudo o que for para o GitHub vai para o ar sozinho.

Ou pelo terminal, depois de `npm install`:

1. Confira se está tudo funcionando:

   ```bash
   npm test
   ```

2. Entre na sua conta do Cloudflare (só na primeira vez):

   ```bash
   npx wrangler login
   ```

3. Publique:

   ```bash
   npm run deploy
   ```

4. Abra o site no celular, marque um horário e cancele. Se deu certo, está no ar.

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
- Se a internet cair bem na hora de marcar, é só tocar em **Marcar horário** de novo: o horário não é marcado duas vezes.
- **A agenda abre até um ano à frente**, um mês por vez (`mesesAFrente`, em [`src/config.js`](src/config.js)). Feriado não fecha sozinho: feche o dia no painel, em **Fechar a agenda**.
- Domingo e segunda aparecem fechados para os clientes. No painel, a Daiane consegue encaixar alguém nesses dias, se quiser.
- Cada telefone pode ter até 3 horários futuros.
- Feito para iPhone com iOS 14, Chrome 86 e Samsung Internet 14, ou mais novos. Em celular mais antigo, a página avisa e sugere outro.
