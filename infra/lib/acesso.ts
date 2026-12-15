import { CfnOutput, Duration, RemovalPolicy, Validations } from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import { Construct } from 'constructs';

export const DOMINIO_PADRAO = 'agentic-payments-x402';
export const RETORNO_DO_FRONTEND = 'http://localhost:5173/entrar';
export const RETORNO_DA_CLI = 'http://127.0.0.1:8976/entrar';
export const SAIDA_DO_FRONTEND = 'http://localhost:5173/';

const FORMATO_DO_DOMINIO = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TERMO_RESERVADO = /aws|amazon|cognito/;

export interface AcessoProps {
  readonly dominio?: string;
}

function validateDominio(dominio: string): void {
  if (!FORMATO_DO_DOMINIO.test(dominio) || TERMO_RESERVADO.test(dominio)) {
    throw new Error(
      'dominioDeAcesso deve ter de 1 a 63 letras minúsculas, números ou hifens, sem começar nem terminar com hífen e sem aws, amazon ou cognito.',
    );
  }
}

export class Acesso extends Construct {
  readonly usuarios: cognito.UserPool;
  readonly aplicativo: cognito.UserPoolClient;

  constructor(scope: Construct, id: string, props: AcessoProps = {}) {
    super(scope, id);
    const dominio = props.dominio ?? DOMINIO_PADRAO;
    validateDominio(dominio);

    this.usuarios = new cognito.UserPool(this, 'Usuarios', {
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      autoVerify: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      featurePlan: cognito.FeaturePlan.ESSENTIALS,
      mfa: cognito.Mfa.OPTIONAL,
      mfaSecondFactor: { otp: true, sms: false },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      passwordPolicy: {
        minLength: 12,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
        tempPasswordValidity: Duration.days(7),
      },
      removalPolicy: RemovalPolicy.DESTROY,
    });

    Validations.of(this.usuarios).acknowledge({
      id: 'AwsSolutions-COG2',
      reason:
        'Acesso só por convite com senha forte de 12+ caracteres e saldo pequeno de USDC de teste; MFA TOTP fica opcional para reduzir atrito na demonstração (ADR 0019).',
    });
    Validations.of(this.usuarios).acknowledge({
      id: 'AwsSolutions-COG8',
      reason:
        'O plano Plus cobra por usuário; o acesso é só de pessoas convidadas, com senha forte e MFA TOTP opcional (ADR 0016, ADR 0019).',
    });

    const dominioDeLogin = this.usuarios.addDomain('Dominio', {
      cognitoDomain: { domainPrefix: dominio },
      managedLoginVersion: cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN,
    });

    this.aplicativo = this.usuarios.addClient('Aplicativo', {
      generateSecret: false,
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID],
        callbackUrls: [RETORNO_DO_FRONTEND, RETORNO_DA_CLI],
        logoutUrls: [SAIDA_DO_FRONTEND],
      },
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      accessTokenValidity: Duration.hours(1),
      idTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(1),
    });

    (this.aplicativo.node.defaultChild as cognito.CfnUserPoolClient).explicitAuthFlows = [
      'ALLOW_REFRESH_TOKEN_AUTH',
    ];

    new cognito.CfnManagedLoginBranding(this, 'Aparencia', {
      userPoolId: this.usuarios.userPoolId,
      clientId: this.aplicativo.userPoolClientId,
      useCognitoProvidedValues: true,
    });

    new CfnOutput(this, 'UserPoolId', {
      description: 'Id do user pool (COGNITO_USER_POOL_ID)',
      value: this.usuarios.userPoolId,
    });
    new CfnOutput(this, 'AplicativoId', {
      description: 'Id do aplicativo no Cognito (COGNITO_CLIENT_ID)',
      value: this.aplicativo.userPoolClientId,
    });
    new CfnOutput(this, 'UrlDeLogin', {
      description: 'URL da tela de login, com https (COGNITO_URL_DE_LOGIN)',
      value: dominioDeLogin.baseUrl(),
    });
  }
}
