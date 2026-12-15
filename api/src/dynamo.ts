import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { REGIAO } from 'buyer/src/config.js';
import type { ClienteDynamo } from 'buyer/src/tarefa.js';

export function createDynamo(): ClienteDynamo {
  return DynamoDBDocumentClient.from(new DynamoDBClient({ region: REGIAO }));
}
