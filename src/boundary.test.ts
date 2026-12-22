import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const imports = (dir: string) =>
  readdirSync(new URL(`./${dir}/`, import.meta.url), { recursive: true })
    .filter(file => String(file).endsWith('.ts'))
    .flatMap(file => [...readFileSync(new URL(`./${dir}/${file}`, import.meta.url), 'utf8').matchAll(/from '([^']+)'/g)].map(m => m[1]));

test('ingest and dashboard never import each other', () => {
  assert.deepEqual(imports('ingest').filter(i => i!.includes('dashboard')), []);
  assert.deepEqual(imports('dashboard').filter(i => i!.includes('ingest')), []);
});
