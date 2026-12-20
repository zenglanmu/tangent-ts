import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';

const pluginSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../plugins/tch/src');

function objectKeys(source: string, marker: string): string[] {
  const start = source.indexOf(marker);
  const open = source.indexOf('{', start);
  const end = source.indexOf('\n};', open);
  const block = source.slice(open + 1, end);
  return [...block.matchAll(/^\s*(TCH_[A-Z0-9_]+)\s*:/gm)].map(match => match[1]);
}

function stringKeys(source: string, marker: string): string[] {
  const start = source.indexOf(marker);
  const end = source.indexOf('\n};', start);
  const block = source.slice(start, end);
  return [...block.matchAll(/'(TCH_[A-Z0-9_]+)'/g)].map(match => match[1]);
}

test('every geometry decoder is registered as decoded', () => {
  const index = fs.readFileSync(path.join(pluginSrc, 'decode/decoders.ts'), 'utf8');
  const classes = fs.readFileSync(path.join(pluginSrc, 'core/classes.ts'), 'utf8');
  const decoders = objectKeys(index, 'const DECODERS');
  const decoded = new Set(objectKeys(classes, 'const DECODED'));
  assert.ok(decoders.length > 0);
  for (const name of decoders) {
    assert.ok(decoded.has(name), `${name} has a decoder but is not in DECODED`);
  }
  const pending = new Set(stringKeys(classes, 'const PENDING'));
  for (const name of decoders) {
    assert.ok(!pending.has(name), `${name} is both decoded and pending`);
  }
});
test('pending class inventory document matches classes.ts', () => {
  const classes = fs.readFileSync(path.join(pluginSrc, 'core/classes.ts'), 'utf8');
  const pending = stringKeys(classes, 'const PENDING').sort();
  const doc = fs.readFileSync(path.join(pluginSrc, '../docs/pending.md'), 'utf8');
  const documented = [...doc.matchAll(/`(TCH_[A-Z0-9_]+)`/g)].map(match => match[1]).sort();
  assert.deepEqual(documented, pending);
});
test('README coverage summary matches the registry', async () => {
  const { coverageSummary } = await import('../../../plugins/tch/src/core/classes.ts');
  const readme = fs.readFileSync(path.join(pluginSrc, '../README.md'), 'utf8');
  for (const row of coverageSummary().split(' ')) {
    const [domain, counts] = row.split('=');
    const [decoded, pending, none] = counts.split('/');
    assert.ok(readme.includes('| ' + domain + ' | ' + decoded + ' | ' + pending + ' | ' + none + ' |'), domain);
  }
});
test('reference-only container classes are no-display', async () => {
  const { tchClassInfo } = await import('../../../plugins/tch/src/core/classes.ts');
  assert.equal(tchClassInfo('TCH_GROUP').geometry, 'none');
  assert.equal(tchClassInfo('TCH_STRUNODEPOINT').geometry, 'none');
});
