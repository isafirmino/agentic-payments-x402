import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import type { FetchHttp } from '../src/autenticacao/cognito.js';
import {
  AGORA,
  CONFIG_OK,
  LOGIN_OK,
  URL_DO_COGNITO,
  createJsonResponse,
  fillLogin,
} from './apoio.js';

const PASSAGEIRO = { saldoCentavos: 100_000, reservas: [] };
const DESAFIO = {
  ChallengeName: 'NEW_PASSWORD_REQUIRED',
  Session: 'sessao-1',
  ChallengeParameters: { USER_ID_FOR_SRP: 'id-do-usuario' },
};

function renderApp(...respostas: [unknown, number][]) {
  const enviar = vi.fn<FetchHttp>();
  respostas.forEach(([corpo, status]) =>
    enviar.mockResolvedValueOnce(createJsonResponse(corpo, status)),
  );
  render(<App config={CONFIG_OK} enviar={enviar} agora={AGORA} />);
  return enviar;
}

function readPedido(enviar: ReturnType<typeof renderApp>, indice: number) {
  const opcoes = enviar.mock.calls[indice]?.[1];
  return {
    url: enviar.mock.calls[indice]?.[0],
    alvo: new Headers(opcoes?.headers).get('X-Amz-Target'),
    corpo: JSON.parse(opcoes?.body as string) as unknown,
  };
}

describe('login no cartão da Astra', () => {
  it('vira o cartão para o formulário, sem chamar ninguém antes de entrar', async () => {
    const enviar = renderApp();
    expect(screen.queryByRole('button', { name: 'Entrar' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Acessar minha viagem' }));
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled();
    expect(screen.getByLabelText('E-mail')).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Acessar minha viagem' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.getByRole('button', { name: 'Acessar minha viagem' })).toBeEnabled();
    expect(enviar).not.toHaveBeenCalled();
  });

  it('entra direto no Cognito, guarda o token só em memória e sai', async () => {
    const enviar = renderApp([LOGIN_OK, 200], [PASSAGEIRO, 200]);
    await fillLogin();
    expect(await screen.findByText('R$ 1.000,00')).toBeInTheDocument();
    expect(readPedido(enviar, 0)).toEqual({
      url: `${URL_DO_COGNITO}/`,
      alvo: 'AWSCognitoIdentityProviderService.InitiateAuth',
      corpo: {
        ClientId: 'cliente12345678',
        AuthFlow: 'USER_PASSWORD_AUTH',
        AuthParameters: { USERNAME: 'convidado@exemplo.com', PASSWORD: 'senha-de-teste' },
      },
    });
    expect(new Headers(enviar.mock.calls[1]?.[1].headers).get('Authorization')).toBe(
      'Bearer token-em-memoria',
    );
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);

    await userEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(screen.queryByText('R$ 1.000,00')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Acessar minha viagem' })).toBeInTheDocument();
  });

  it('troca a senha provisória e pede o código quando a conta tem autenticador', async () => {
    const user = userEvent.setup();
    const enviar = renderApp(
      [DESAFIO, 200],
      [{ __type: 'InvalidPasswordException', message: 'x' }, 400],
      [{ ChallengeName: 'SOFTWARE_TOKEN_MFA', Session: 'sessao-2' }, 200],
      [LOGIN_OK, 200],
      [PASSAGEIRO, 200],
    );
    await fillLogin();
    await user.type(await screen.findByLabelText('Nova senha'), 'troca-de-teste');
    await user.type(screen.getByLabelText('Repita a nova senha'), 'Outra');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(screen.getByRole('alert')).toHaveTextContent('precisam ser iguais');
    expect(enviar).toHaveBeenCalledTimes(1);

    await user.clear(screen.getByLabelText('Repita a nova senha'));
    await user.type(screen.getByLabelText('Repita a nova senha'), 'troca-de-teste');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText(/Essa senha não foi aceita/)).toBeInTheDocument();
    expect(readPedido(enviar, 1)).toMatchObject({
      alvo: 'AWSCognitoIdentityProviderService.RespondToAuthChallenge',
      corpo: {
        ChallengeName: 'NEW_PASSWORD_REQUIRED',
        Session: 'sessao-1',
        ChallengeResponses: { USERNAME: 'id-do-usuario', NEW_PASSWORD: 'troca-de-teste' },
      },
    });

    await user.type(screen.getByLabelText('Nova senha'), 'troca-de-teste');
    await user.type(screen.getByLabelText('Repita a nova senha'), 'troca-de-teste');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    await user.type(await screen.findByLabelText(/Código do aplicativo/), '123456');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText('R$ 1.000,00')).toBeInTheDocument();
    expect(readPedido(enviar, 3).corpo).toMatchObject({
      Session: 'sessao-2',
      ChallengeResponses: { USERNAME: 'id-do-usuario', SOFTWARE_TOKEN_MFA_CODE: '123456' },
    });
  });

  it('volta ao começo quando o prazo do desafio acaba', async () => {
    const user = userEvent.setup();
    renderApp([DESAFIO, 200], [{ __type: 'NotAuthorizedException' }, 400]);
    await fillLogin();
    await user.type(await screen.findByLabelText('Nova senha'), 'troca-de-teste');
    await user.type(screen.getByLabelText('Repita a nova senha'), 'troca-de-teste');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText(/O tempo para concluir a entrada acabou/)).toBeInTheDocument();
    expect(screen.getByLabelText('Senha')).toHaveValue('');
  });

  it.each([
    [{ __type: 'NotAuthorizedException' }, 400, /E-mail ou senha não conferem/],
    [{ __type: 'com.amazonaws#UserNotFoundException' }, 400, /E-mail ou senha não conferem/],
    [{ __type: 'TooManyRequestsException' }, 400, /muitas tentativas/],
    [{ __type: 'PasswordResetRequiredException' }, 400, /precisa ser redefinida/],
    [{ ChallengeName: 'SMS_MFA', Session: 's' }, 200, /etapa que esta página não tem/],
    [{ algo: 1 }, 200, /jeito inesperado/],
    [{ __type: 'InternalErrorException' }, 500, /jeito inesperado/],
  ])('explica a falha %j sem entrar', async (corpo, status, mensagem) => {
    const enviar = renderApp([corpo, status]);
    await fillLogin();
    expect(await screen.findByRole('alert')).toHaveTextContent(mensagem);
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it('avisa quando está sem rede', async () => {
    const enviar = renderApp();
    enviar.mockRejectedValueOnce(new Error('sem rede'));
    await fillLogin();
    expect(await screen.findByRole('alert')).toHaveTextContent(/Confira a conexão/);
  });

  it('não deixa entrar sem configuração', async () => {
    render(
      <App config={{ ok: false, erro: 'Configuração incompleta.' }} enviar={vi.fn<FetchHttp>()} />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Login' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Configuração incompleta.');
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeDisabled();
  });

  it('Voltar cancela o login em andamento e devolve o foco', async () => {
    let responder: (resposta: Response) => void = () => undefined;
    const enviar = renderApp();
    enviar.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          responder = resolve;
        }),
    );
    await fillLogin();
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.getByRole('button', { name: 'Acessar minha viagem' })).toHaveFocus();
    await act(async () => {
      responder(createJsonResponse(LOGIN_OK, 200));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByRole('button', { name: 'Sair' })).not.toBeInTheDocument();
    expect(enviar).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Login' }));
    expect(screen.getByLabelText('E-mail')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled();
  });

  it('não mostra a quem entra depois o saldo que chegou atrasado', async () => {
    let responder: (resposta: Response) => void = () => undefined;
    const enviar = renderApp([LOGIN_OK, 200]);
    enviar
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            responder = resolve;
          }),
      )
      .mockResolvedValueOnce(createJsonResponse(LOGIN_OK, 200))
      .mockResolvedValueOnce(createJsonResponse({ saldoCentavos: 30_000, reservas: [] }, 200));
    await fillLogin();
    await userEvent.click(await screen.findByRole('button', { name: 'Sair' }));
    await fillLogin();
    expect(await screen.findByText('R$ 300,00')).toBeInTheDocument();
    await act(async () => {
      responder(createJsonResponse(PASSAGEIRO, 200));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByText('R$ 300,00')).toBeInTheDocument();
  });

  it('recusa nova senha com espaço na ponta, sem alterá-la', async () => {
    const user = userEvent.setup();
    const enviar = renderApp([DESAFIO, 200]);
    await fillLogin();
    await user.type(await screen.findByLabelText('Nova senha'), 'troca-de-teste ');
    await user.type(screen.getByLabelText('Repita a nova senha'), 'troca-de-teste ');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(screen.getByRole('alert')).toHaveTextContent('não pode começar nem terminar');
    expect(enviar).toHaveBeenCalledTimes(1);
  });
});
