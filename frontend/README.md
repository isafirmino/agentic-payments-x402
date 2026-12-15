# Frontend · Astra Companhia Aérea

Interface web em TypeScript (React + Vite + CSS próprio) da **Astra Companhia Aérea** (_"Da chegada ao último passeio."_), com página inicial (busca de voos, passeios), login no próprio cartão, saldo fictício, reservas simuladas e o chat com o agente.

Spec: [`specs/08-frontend/spec.md`](../specs/08-frontend/spec.md) · Decisões: [ADR 0018](../docs/adr/0018-construir-o-frontend-com-react-vite-e-token-em-memoria.md).

## Configuração local

Crie um `.env.local` (ignorado pelo Git) a partir de [`.env.example`](.env.example), usando as saídas do deploy do Cognito (`UrlDeLogin` e `AplicativoId`) e o endereço da API:

```bash
cp .env.example .env.local
```

| Variável                    | Descrição                                                                               |
| --------------------------- | --------------------------------------------------------------------------------------- |
| `VITE_API_URL`              | Endereço da API: a saída `ApiUrl` do deploy, ou `http://127.0.0.1:3002` com a API local |
| `VITE_COGNITO_URL_DE_LOGIN` | Saída `UrlDeLogin` do deploy; dela sai a região do Cognito                              |
| `VITE_COGNITO_CLIENT_ID`    | ID do aplicativo público no Cognito (`AplicativoId`)                                    |

Com a API publicada na AWS, pule este passo. Com a API local, suba-a com CORS liberado para a porta fixa do Vite:

```bash
cd ../api
ORIGEM_DO_FRONTEND=http://localhost:5173 \
  COGNITO_USER_POOL_ID=<UserPoolId> \
  COGNITO_CLIENT_ID=<AplicativoId> \
  npm run dev
```

Depois suba o frontend (porta fixa `5173`, `strictPort: true`, alinhada a `infra/lib/acesso.ts`):

```bash
npm ci
npm run dev
```

Abra `http://localhost:5173`.

## Verificações

```bash
npm run check
```

Roda, nesta ordem: formatação (`prettier`), lint (`eslint` estrito), tipos (`tsc --noEmit`), testes com cobertura ≥ 80% (`vitest`) e build estático (`vite build`).

## Segurança

- **Login obrigatório:** nenhuma rota da API é chamada antes de entrar. O cartão da página inicial vira e mostra o login, que fala direto com o Cognito por HTTPS; a senha não passa pela nossa API nem é guardada ([ADR 0023](../docs/adr/0023-entrar-pelo-cartao-da-astra-direto-no-cognito.md)).
- **Saldo e reserva:** preço, total e saldo vêm da API; a tela manda só o id da oferta, e só quando a pessoa toca em **Reservar** ([ADR 0022](../docs/adr/0022-reservar-passeio-simulado-com-saldo-em-reais.md)). Voos, hotéis e carros são vitrine simulada.
- **Token só em memória:** o `access_token` nunca é gravado em `localStorage`, `sessionStorage` ou cookie; o `refresh_token` é descartado.
- **Dado comprado é dado:** a resposta do agente é renderizada por um formatador próprio que aceita apenas parágrafos, listas e `**negrito**`, sem `dangerouslySetInnerHTML`, sem interpretar HTML bruto e sem links clicáveis oriundos do texto do agente.
- **Links da Base Sepolia:** exibidos apenas quando o `hash` da compra devolvido pela API casa exatamente com `^0x[0-9a-f]{64}$`, sempre com `rel="noopener noreferrer"`.
- **Conversa só sobre o passeio:** o texto aparece conforme é escrito, e o que o modelo escreve antes de uma consulta é descartado. Enquanto espera, o passageiro lê o que está sendo visto ("Vendo as vagas e os preços de hoje...").
- **Gastos em Opções avançadas:** a seção, fechada por padrão, reúne o teto, o total gasto, as compras e o quadro **O que o agente fez**. As etapas vêm do buyer, não do texto do modelo ([ADR 0021](../docs/adr/0021-transmitir-a-resposta-e-as-etapas-do-agente.md)).
- **Teto controlado pelo backend:** configurado em **Opções avançadas** apenas antes da primeira mensagem (`POST /tarefas`), travado depois e nunca enviado em `POST /tarefas/{id}/mensagens`.
