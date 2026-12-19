import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import type { Annotation, Log } from '../src/lib/actions.ts';
import type { Config } from '../src/config.ts';
import { run } from '../src/run.ts';
import { BROKEN, CLEAN, fakeTflint, NO_CLI, workspace } from './helpers/module.ts';

function recorder() {
  const lines: string[] = [];
  const annotations: Annotation[] = [];
  const log: Log = {
    debug: () => {},
    info: (m) => lines.push(m),
    warning: (m) => lines.push(`warning: ${m}`),
    error: (m) => lines.push(`error: ${m}`),
    annotate: (a) => annotations.push(a),
    group: (name) => lines.push(`[${name}]`),
    endGroup: () => lines.push('[end]'),
  };
  return { log, lines, annotations };
}

const RANGE = { filename: 'main.tf', start: { line: 2, column: 3 }, end: { line: 2, column: 9 } };
const REPORT = { issues: [{ rule: { name: 'terraform_typed_variables', severity: 'warning' }, message: 'typed', range: RANGE }], errors: [] };

describe('run', () => {
  let root = '';
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const config = (over: Partial<Config> = {}): Config => ({
    token: '',
    workspace: root,
    dir: root,
    cli: 'auto',
    fmt: { check: true, recursive: true },
    validate: { check: true, init: true },
    tflint: { check: false, recursive: false, config: '' },
    failSeverity: 'warning',
    toolDir: root,
    path: process.env['PATH'] ?? '',
    ...over,
  });

  it('passes a clean module', { skip: NO_CLI }, async () => {
    root = workspace(CLEAN);
    const { log, lines, annotations } = recorder();
    const result = await run(config(), { log, env: process.env });
    assert.deepEqual(result, { outputs: { 'issue-count': 0, issues: '[]', 'fmt-files': '[]' } });
    assert.deepEqual(annotations, []);
    assert.ok(lines.some((l) => /init -backend=false succeeded/.test(l)));
  });

  it('reports formatting and validation issues with workspace paths', { skip: NO_CLI }, async () => {
    root = workspace({ 'modules/a/main.tf': BROKEN['main.tf'], 'modules/a/nested/extra.tf': BROKEN['nested/extra.tf'] });
    const { log, annotations } = recorder();
    const result = await run(config({ dir: join(root, 'modules/a') }), { log, env: process.env });

    assert.equal(result.failure, '3 issue(s) at or above warning');
    assert.equal(result.outputs['fmt-files'], JSON.stringify(['modules/a/main.tf', 'modules/a/nested/extra.tf']));
    const issues = JSON.parse(String(result.outputs['issues'])) as { check: string; file: string; line: number; message: string }[];
    assert.deepEqual(
      issues.map((i) => [i.check, i.file, i.line]),
      [
        ['fmt', 'modules/a/main.tf', 2],
        ['fmt', 'modules/a/nested/extra.tf', 2],
        ['validate', 'modules/a/main.tf', 6],
      ],
    );
    assert.match(issues[0]!.message, /^Not formatted; run '(terraform|tofu) fmt'$/);
    assert.match(issues[2]!.message, /^Reference to undeclared input variable: /);
    assert.equal(annotations.length, 3);
    assert.equal(annotations[2]!.title, 'validate');
  });

  it('runs fmt alone without recursion', { skip: NO_CLI }, async () => {
    root = workspace(BROKEN);
    const result = await run(config({ fmt: { check: true, recursive: false }, validate: { check: false, init: true } }), { log: recorder().log, env: process.env });
    assert.equal(result.outputs['fmt-files'], JSON.stringify(['main.tf']));
  });

  it('reports fmt and init failures as errors', { skip: NO_CLI }, async () => {
    root = workspace({ 'main.tf': 'resource "x" {\n' });
    const result = await run(config(), { log: recorder().log, env: process.env });
    const issues = JSON.parse(String(result.outputs['issues'])) as { check: string; message: string }[];
    assert.deepEqual(
      issues.map((i) => i.check),
      ['fmt', 'validate'],
    );
    assert.match(issues[0]!.message, /fmt failed: .*Unclosed configuration block/s);
    assert.match(issues[1]!.message, /init failed: /);
  });

  it('validates without init when asked', { skip: NO_CLI }, async () => {
    root = workspace(CLEAN);
    const { log, lines } = recorder();
    const result = await run(config({ fmt: { check: false, recursive: true }, validate: { check: true, init: false } }), { log, env: process.env });
    assert.equal(result.outputs['issue-count'], 0);
    assert.ok(!lines.some((l) => /init/.test(l)));
  });

  it('runs tflint without needing terraform', async () => {
    root = workspace(CLEAN);
    const binary = fakeTflint(root, REPORT);
    const { log, lines, annotations } = recorder();
    const result = await run(
      config({
        token: 'tok',
        fmt: { check: false, recursive: true },
        validate: { check: false, init: true },
        tflint: { check: true, recursive: true, config: '/cfg/.tflint.hcl' },
        failSeverity: 'error',
        path: '',
      }),
      { log, env: {}, tflint: async () => binary },
    );

    assert.equal(result.failure, undefined);
    assert.equal(result.outputs['issue-count'], 1);
    assert.deepEqual(annotations, [{ level: 'warning', title: 'tflint: terraform_typed_variables', message: 'typed', file: 'main.tf', line: 2, endLine: 2, col: 3, endColumn: 9 }]);
    assert.deepEqual(readFileSync(`${binary}.args`, 'utf8').trim().split('\n'), [
      '--init --no-color --recursive --config=/cfg/.tflint.hcl',
      '--format=json --no-color --force --recursive --config=/cfg/.tflint.hcl',
    ]);
    assert.ok(lines.includes('[tflint 0.66.0]'));
    assert.ok(lines.includes('init output'));
    assert.ok(lines.includes('main.tf:2:3: warning: typed (terraform_typed_variables)'));
  });

  it('reports tflint init failures and parse errors', async () => {
    root = workspace(CLEAN);
    const deps = (binary: string) => ({ log: recorder().log, env: {}, tflint: async () => binary });
    const only = config({ fmt: { check: false, recursive: true }, validate: { check: false, init: true }, tflint: { check: true, recursive: false, config: '' } });

    const failed = await run(only, deps(fakeTflint(root, {}, { initExit: 1 })));
    assert.match(String(failed.outputs['issues']), /tflint --init failed: init failed/);
    assert.equal(failed.failure, '1 issue(s) at or above warning');

    const broken = await run(only, deps(fakeTflint(root, { errors: [{ message: 'bad config' }] }, { exit: 1 })));
    assert.match(String(broken.outputs['issues']), /"severity":"error","message":"bad config"/);
  });

  it('fails when no CLI is found', async () => {
    root = workspace(CLEAN);
    await assert.rejects(run(config({ path: '' }), { log: recorder().log, env: {} }), /neither terraform nor tofu is on PATH/);
  });
});
