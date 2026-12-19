import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { afterEach, describe, it } from 'node:test';
import { runAction } from './helpers/action.ts';
import { BROKEN, CLEAN, NO_CLI, workspace } from './helpers/module.ts';

describe('action', () => {
  let root = '';
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const inputs = { 'tflint-check': 'false', 'github-token': 'secret-token' };

  it('passes a clean module', { skip: NO_CLI }, async () => {
    root = workspace(CLEAN);
    const result = await runAction(inputs, { cwd: root });
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.deepEqual(result.outputs, { 'issue-count': '0', issues: '[]', 'fmt-files': '[]' });
    assert.ok(result.stdout.includes('::add-mask::secret-token'));
  });

  it('annotates issues, sets outputs and fails the step', { skip: NO_CLI }, async () => {
    root = workspace(BROKEN);
    const result = await runAction(inputs, { cwd: root });
    assert.equal(result.code, 1);
    assert.equal(result.outputs['issue-count'], '3');
    assert.match(result.stdout, /^::error title=fmt,file=main\.tf,line=2,endLine=2::Not formatted/m);
    assert.match(result.stdout, /^::error title=validate,file=main\.tf,line=6,endLine=6,col=20,endColumn=31::Reference to undeclared input variable/m);
    assert.match(result.stdout, /^::error::3 issue\(s\) at or above warning$/m);
  });

  it('fails on bad input', async () => {
    root = workspace(CLEAN);
    const result = await runAction({ 'fail-severity': 'fatal' }, { cwd: root });
    assert.equal(result.code, 1);
    assert.match(result.stdout, /::error::input 'fail-severity' must be one of/);
  });
});
