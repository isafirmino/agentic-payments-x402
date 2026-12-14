import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        'src/scripts/show-endereco.ts',
        'src/scripts/buy-agenda.ts',
        'src/scripts/reconcile-tarefa.ts',
        'src/scripts/buy-with-teto.ts',
      ],
      reporter: ['text', 'lcov'],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
