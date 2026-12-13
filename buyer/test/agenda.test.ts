import { describe, expect, it } from 'vitest';
import { buildUrlDaAgenda, getDataNoDestino } from '../src/agenda.js';

describe('getDataNoDestino', () => {
  it('usa o dia de São Paulo, não o de UTC', () => {
    expect(getDataNoDestino(new Date('2026-12-14T02:30:00Z'))).toBe('2026-12-13');
    expect(getDataNoDestino(new Date('2026-12-14T03:00:00Z'))).toBe('2026-12-14');
  });
});

describe('buildUrlDaAgenda', () => {
  it('pede a agenda de hoje no seller configurado', () => {
    expect(buildUrlDaAgenda('http://localhost:3000', new Date('2026-12-13T15:00:00Z')).href).toBe(
      'http://localhost:3000/agenda/cotacoes?data=2026-12-13',
    );
  });
});
