import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { parseFmtDiff, parseJson, parseValidate, resolveCli, which } from '../src/terraform.ts';

describe('resolveCli', () => {
  const root = mkdtempSync(join(tmpdir(), 'cli-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  const bin = (dir: string, ...names: string[]) => {
    mkdirSync(join(root, dir), { recursive: true });
    for (const name of names) {
      writeFileSync(join(root, dir, name), '#!/bin/sh\n');
      chmodSync(join(root, dir, name), 0o755);
    }
    return join(root, dir);
  };
  const wrapped = bin('wrapped', 'terraform', 'terraform-bin');
  const plain = bin('plain', 'tofu');
  const notExec = bin('noexec');
  writeFileSync(join(notExec, 'terraform'), '');

  it('prefers terraform, and the real binary behind a setup wrapper', () => {
    assert.deepEqual(resolveCli('auto', [notExec, wrapped, plain].join(delimiter)), { name: 'terraform', path: join(wrapped, 'terraform-bin') });
    assert.deepEqual(resolveCli('auto', ['', plain].join(delimiter)), { name: 'tofu', path: join(plain, 'tofu') });
    assert.deepEqual(resolveCli('tofu', [wrapped, plain].join(delimiter)), { name: 'tofu', path: join(plain, 'tofu') });
  });

  it('fails when the CLI is missing', () => {
    assert.throws(() => resolveCli('auto', notExec), /neither terraform nor tofu is on PATH/);
    assert.throws(() => resolveCli('terraform', plain), /terraform is not on PATH/);
    assert.equal(which('missing', ''), undefined);
  });
});

describe('parseFmtDiff', () => {
  it('reads files and the changed lines of each hunk', () => {
    const text = [
      'main.tf',
      '--- old/main.tf',
      '+++ new/main.tf',
      '@@ -1,5 +1,5 @@',
      ' variable "name" {',
      '-  type=string',
      '+  type = string',
      ' }',
      ' ',
      ' output "x" {',
      '@@ -20,4 +20,5 @@',
      ' a',
      ' b',
      '+c',
      ' d',
      '\\ No newline at end of file',
      'nested/extra.tf',
      '--- old/nested/extra.tf',
      '+++ new/nested/extra.tf',
      '@@ -0,0 +1 @@',
      '+locals {}',
      '@@ -3,2 +3,2 @@',
      ' context',
      '',
    ].join('\n');
    assert.deepEqual(parseFmtDiff(text), {
      files: ['main.tf', 'nested/extra.tf'],
      hunks: [
        { file: 'main.tf', line: 2, endLine: 2 },
        { file: 'main.tf', line: 21, endLine: 21 },
        { file: 'nested/extra.tf', line: 1, endLine: 1 },
      ],
    });
    assert.deepEqual(parseFmtDiff('@@ -1 +1 @@\n-a\n'), { files: [], hunks: [] });
  });
});

describe('parseJson', () => {
  it('skips wrapper output around the document', () => {
    assert.deepEqual(parseJson('::debug::x\n{"a": [1]}\n::debug::exit 0\n', 'x'), { a: [1] });
    assert.deepEqual(parseJson('[1, 2]', 'x'), [1, 2]);
    assert.throws(() => parseJson('Error: boom\n', 'validate'), /validate printed no JSON: Error: boom/);
    assert.throws(() => parseJson('', 'validate'), /no output/);
  });
});

describe('parseValidate', () => {
  it('reads diagnostics', () => {
    const range = { filename: 'main.tf', start: { line: 6, column: 22 }, end: { line: 6, column: 33 } };
    const text = JSON.stringify({
      valid: false,
      diagnostics: [
        { severity: 'error', summary: 'Reference to undeclared input variable', detail: 'nope', range },
        { severity: 'warning', summary: 'Deprecated' },
        {},
      ],
    });
    assert.deepEqual(parseValidate(text), [
      { severity: 'error', summary: 'Reference to undeclared input variable', detail: 'nope', range },
      { severity: 'warning', summary: 'Deprecated' },
      { severity: 'warning', summary: 'validation failed' },
    ]);
    assert.deepEqual(parseValidate('{"valid": true}'), []);
  });

  it('reports warnings from downloaded modules as notices', () => {
    const at = (filename: string) => ({ filename, start: { line: 1, column: 1 } });
    const text = JSON.stringify({
      diagnostics: [
        { severity: 'warning', summary: 'Deprecated', range: at('.terraform/modules/x/main.tf') },
        { severity: 'warning', summary: 'Deprecated', range: at('./.terraform/modules/x/main.tf') },
        { severity: 'error', summary: 'Broken', range: at('.terraform/modules/x/main.tf') },
        { severity: 'warning', summary: 'Deprecated', range: at('modules/x/main.tf') },
        { severity: 'warning', summary: 'Deprecated', range: at('.terraformrc.tf') },
      ],
    });
    assert.deepEqual(
      parseValidate(text).map((d) => d.severity),
      ['notice', 'notice', 'error', 'warning', 'warning'],
    );
  });
});
