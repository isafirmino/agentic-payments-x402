# Frontend · Astra Companhia Aérea

Interface web em TypeScript (React + Vite + CSS próprio) da **Astra Companhia Aérea** (_"Da chegada ao último passeio."_), simulando a área **Minhas Viagens** de uma estadia em Florianópolis com acesso ao Assistente de Passeios e ao painel de compras x402.

Spec: [`specs/08-frontend/spec.md`](../specs/08-frontend/spec.md) · Decisões: [ADR 0018](../docs/adr/0018-construir-o-frontend-com-react-vite-e-token-em-memoria.md).

## Configuração local

Crie um `.env.local` (ignorado pelo Git) a partir de [`.env.example`](.env.example), usando as saídas do deploy do Cognito (`UrlDeLogin` e `AplicativoId`) e o endereço da API:

```bash
cp .env.example .env.local
```

| Variável                    | Descrição                                                                               |
| --------------------------- | --------------------------------------------------------------------------------------- |
| `VITE_API_URL`              | Endereço da API: a saída `ApiUrl` do deploy, ou `http://127.0.0.1:3002` com a API local |
| `VITE_COGNITO_URL_DE_LOGIN` | URL `https://` da tela de login do Cognito (`UrlDeLogin`)                               |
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

- **Login obrigatório:** nenhuma rota da API é chamada antes de autenticar via Cognito Hosted UI com PKCE (`S256`) e `state`.
- **Token só em memória:** o `access_token` nunca é gravado em `localStorage`, `sessionStorage` ou cookie; o `refresh_token` é descartado. Apenas `state` e `code_verifier` passam pelo `sessionStorage` durante o redirecionamento e são apagados imediatamente no retorno em `/entrar`, junto com a limpeza de `?code=` da barra de endereço.
- **Dado comprado é dado:** a resposta do agente é renderizada por um formatador próprio que aceita apenas parágrafos, listas e `**negrito**`, sem `dangerouslySetInnerHTML`, sem interpretar HTML bruto e sem links clicáveis oriundos do texto do agente.
- **Links da Base Sepolia:** exibidos apenas quando o `hash` da compra devolvido pela API casa exatamente com `^0x[0-9a-f]{64}$`, sempre com `rel="noopener noreferrer"`.
- **Conversa só sobre o passeio:** o texto aparece conforme é escrito, e o que o modelo escreve antes de uma consulta é descartado. Enquanto espera, o passageiro lê o que está sendo visto ("Vendo as vagas e os preços de hoje...").
- **Gastos em Opções avançadas:** a seção, fechada por padrão, reúne o teto, o total gasto, as compras e o quadro **O que o agente fez**. As etapas vêm do buyer, não do texto do modelo ([ADR 0021](../docs/adr/0021-transmitir-a-resposta-e-as-etapas-do-agente.md)).
- **Teto controlado pelo backend:** configurado em **Opções avançadas** apenas antes da primeira mensagem (`POST /tarefas`), travado depois e nunca enviado em `POST /tarefas/{id}/mensagens`.
