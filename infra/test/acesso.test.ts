import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { DOMINIO_PADRAO, RETORNO_DA_CLI } from '../lib/acesso.js';
import { PAGADOR, buildStack } from './helpers.js';

const { stack } = buildStack({ pagadorLocal: PAGADOR });
const template = Template.fromStack(stack);

function getPropriedades(tipo: string): Record<string, unknown> {
  const recursos = Object.values(template.findResources(tipo));
  expect(recursos).toHaveLength(1);
  return (recursos[0] as { Properties: Record<string, unknown> }).Properties;
}

describe('usuários', () => {
  const usuarios = getPropriedades('AWS::Cognito::UserPool');

  it('só são criados pela administração', () => {
    expect(usuarios.AdminCreateUserConfig).toMatchObject({ AllowAdminCreateUserOnly: true });
  });

  it('têm MFA opcional por aplicativo autenticador, sem SMS', () => {
    expect(usuarios.MfaConfiguration).toBe('OPTIONAL');
    expect(usuarios.EnabledMfas).toEqual(['SOFTWARE_TOKEN_MFA']);
    expect(usuarios.SmsConfiguration).toBeUndefined();
  });

  it('entram com e-mail e recuperam a conta só por e-mail', () => {
    expect(usuarios.UsernameAttributes).toEqual(['email']);
    expect(usuarios.UsernameConfiguration).toEqual({ CaseSensitive: false });
    expect(usuarios.AccountRecoverySetting).toEqual({
      RecoveryMechanisms: [{ Name: 'verified_email', Priority: 1 }],
    });
  });

  it('têm senha forte e senha provisória de 7 dias', () => {
    expect(usuarios.Policies).toEqual({
      PasswordPolicy: {
        MinimumLength: 12,
        RequireLowercase: true,
        RequireUppercase: true,
        RequireNumbers: true,
        RequireSymbols: true,
        TemporaryPasswordValidityDays: 7,
      },
    });
  });
});

describe('aplicativo', () => {
  const aplicativo = getPropriedades('AWS::Cognito::UserPoolClient');

  it('é público, sem segredo, e só aceita código de autorização na tela do Cognito', () => {
    expect(aplicativo.GenerateSecret).toBe(false);
    expect(aplicativo.AllowedOAuthFlows).toEqual(['code']);
    expect(aplicativo.AllowedOAuthScopes).toEqual(['openid']);
    expect(aplicativo.SupportedIdentityProviders).toEqual(['COGNITO']);
  });

  it('aceita a senha enviada pela página da Astra e nenhum outro fluxo novo', () => {
    expect(aplicativo.ExplicitAuthFlows).toEqual([
      'ALLOW_USER_PASSWORD_AUTH',
      'ALLOW_REFRESH_TOKEN_AUTH',
    ]);
  });

  it('a tela do Cognito só volta para a CLI', () => {
    expect(aplicativo.CallbackURLs).toEqual([RETORNO_DA_CLI]);
    expect(aplicativo.LogoutURLs).toBeUndefined();
  });

  it('não revela se um usuário existe e emite access token de 1 hora e refresh token de 1 dia', () => {
    expect(aplicativo).toMatchObject({
      PreventUserExistenceErrors: 'ENABLED',
      EnableTokenRevocation: true,
      AccessTokenValidity: 60,
      IdTokenValidity: 60,
      RefreshTokenValidity: 1440,
      TokenValidityUnits: { AccessToken: 'minutes' },
    });
  });
});

describe('tela de login', () => {
  it('usa a versão nova, com a aparência padrão', () => {
    expect(getPropriedades('AWS::Cognito::UserPoolDomain')).toMatchObject({
      Domain: DOMINIO_PADRAO,
      ManagedLoginVersion: 2,
    });
    expect(getPropriedades('AWS::Cognito::ManagedLoginBranding')).toMatchObject({
      ClientId: { Ref: expect.stringMatching(/^AcessoUsuariosAplicativo/) as unknown },
      UseCognitoProvidedValues: true,
    });
  });

  it('aceita outro domínio por contexto', () => {
    const outra = buildStack({ dominioDeAcesso: 'viagens-convidados' });
    Template.fromStack(outra.stack).hasResourceProperties('AWS::Cognito::UserPoolDomain', {
      Domain: 'viagens-convidados',
    });
  });

  it.each(['', 'Viagens', '-viagens', 'viagens-', 'minha-aws', 'a'.repeat(64), 'com.ponto'])(
    'recusa o domínio "%s"',
    (dominioDeAcesso) => {
      expect(() => buildStack({ dominioDeAcesso })).toThrow('dominioDeAcesso deve ter');
    },
  );
});
