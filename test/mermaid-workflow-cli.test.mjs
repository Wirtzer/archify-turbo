import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../archify/bin/archify.mjs', import.meta.url));
const valid = 'flowchart LR\nstart["Receive"]\nfinish["Send"]\nstart --> finish\n';

function runImport(t, source, output = 'workflow.html') {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'archify-mermaid-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.writeFileSync(path.join(cwd, 'workflow.mmd'), source);
  const result = spawnSync(process.execPath, [cli, 'import-mermaid', 'workflow.mmd', 'Handoff', output], {
    cwd, encoding: 'utf8', timeout: 5000,
  });
  assert.equal(result.error, undefined);
  assert.deepEqual(fs.readdirSync(cwd), ['workflow.mmd'], 'Only the caller writes output files');
  return result;
}

test('the import command returns native workflow JSON on stdout', t => {
  const result = runImport(t, valid);
  assert.equal(result.status, 0, result.stderr);
  const document = JSON.parse(result.stdout);
  assert.equal(document.schema_version, 2);
  assert.equal(document.diagram_type, 'workflow');
  assert.deepEqual(document.meta, { title: 'Handoff', output: 'workflow.html', quality_profile: 'showcase' });
  assert.deepEqual(document.nodes.map(node => node.label), ['Receive', 'Send']);
});

test('the import command refuses unsupported input and output paths before writing JSON', async t => {
  for (const [source, output, diagnostic] of [
    [valid, '../workflow.html', /portable POSIX-relative path/],
    ['sequenceDiagram\nA->>B: Send\n', 'workflow.html', /Start with flowchart/],
    ['x'.repeat(65_537), 'workflow.html', /64 KiB/],
  ]) {
    await t.test(diagnostic.source, t => {
      const result = runImport(t, source, output);
      assert.notEqual(result.status, 0);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, diagnostic);
    });
  }
});
