import {
  CreateTableCommand,
  DynamoDBClient,
  ResourceInUseException,
} from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { NOME_DA_TABELA } from '../src/config.js';

export const ENDPOINT =
  process.env.DYNAMODB_ENDPOINT === '' ? undefined : process.env.DYNAMODB_ENDPOINT;

if (
  ENDPOINT === undefined &&
  process.env.CI === 'true' &&
  process.env.EXIGIR_DYNAMODB_LOCAL === 'true'
) {
  throw new Error(
    'DYNAMODB_ENDPOINT ausente no CI: os testes de integração não podem ser pulados.',
  );
}

export function createDynamoLocal(): DynamoDBDocumentClient {
  return DynamoDBDocumentClient.from(
    new DynamoDBClient({
      endpoint: ENDPOINT ?? 'http://127.0.0.1:1',
      region: 'us-east-1',
      credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
    }),
  );
}

export async function createTabelaLocal(dynamo: DynamoDBDocumentClient): Promise<void> {
  try {
    await dynamo.send(
      new CreateTableCommand({
        TableName: NOME_DA_TABELA,
        KeySchema: [
          { AttributeName: 'pk', KeyType: 'HASH' },
          { AttributeName: 'sk', KeyType: 'RANGE' },
        ],
        AttributeDefinitions: [
          { AttributeName: 'pk', AttributeType: 'S' },
          { AttributeName: 'sk', AttributeType: 'S' },
        ],
        BillingMode: 'PAY_PER_REQUEST',
      }),
    );
  } catch (erro) {
    if (!(erro instanceof ResourceInUseException)) {
      throw erro;
    }
  }
}
