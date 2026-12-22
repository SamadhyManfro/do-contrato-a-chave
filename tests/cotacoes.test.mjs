import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { cotacaoMensal } = createRequire(import.meta.url)('../src/main/indices.js');

test('cotação mensal: média nos meses fechados e última cotação no mês atual', () => {
  const dias = [['2026-11-03', 10], ['2026-11-04', 20], ['2026-11-05', 0], ['2026-12-01', 30], ['2026-12-02', 50]];
  assert.deepEqual(cotacaoMensal(dias, '2026-12'), { '2026-11': 15, '2026-12': 50 });
});
