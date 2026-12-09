import test from 'node:test';
import assert from 'node:assert/strict';
import { prefixKvs } from './prefixKvs.js';

test('prefixKvs renames only the eval keys', async () => {
  const seen = [];
  const store = { get: async (k) => (seen.push(['get', k]), null), set: async (k, v, o) => void seen.push(['set', k, o]), delete: async (k) => void seen.push(['delete', k]) };
  const p = prefixKvs(store, 'auditor-evals');
  await p.set('evals:status:3', 1, { ttl: 1 });
  await p.get('evals:status:3');
  await p.delete('evals:claim:3');
  await p.get('llm:cap:2026-12-09');
  assert.deepEqual(seen, [['set', 'auditor-evals:status:3', { ttl: 1 }], ['get', 'auditor-evals:status:3'], ['delete', 'auditor-evals:claim:3'], ['get', 'llm:cap:2026-12-09']]);
});
