import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { describe, it } from 'node:test';
import { Inputs } from '../src/lib/actions.ts';
import { readConfig } from '../src/config.ts';

const read = (inputs: Record<string, string> = {}, env: Record<string, string> = {}) =>
  readConfig(new Inputs(Object.fromEntries(Object.entries(inputs).map(([k, v]) => [`INPUT_${k.toUpperCase()}`, v]))), { GITHUB_WORKSPACE: '/w', ...env });

describe('readConfig', () => {
  it('applies defaults', () => {
    assert.deepEqual(read({}, { PATH: '/bin', RUNNER_TEMP: '/temp' }), {
      token: '',
      workspace: '/w',
      dir: '/w',
      cli: 'auto',
      fmt: { check: true, recursive: true },
      validate: { check: true, init: true },
      tflint: { check: true, recursive: false, config: '' },
      failSeverity: 'warning',
      toolDir: '/temp',
      path: '/bin',
    });
    assert.equal(read().toolDir, tmpdir());
    assert.equal(read().path, '');
  });

  it('reads every input', () => {
    const config = read({
      'github-token': 't',
      'working-directory': 'modules/a',
      'terraform-cli': 'tofu',
      'fmt-check': 'false',
      'fmt-recursive': 'false',
      'validate-check': 'false',
      'validate-init': 'false',
      'tflint-check': 'false',
      'tflint-recursive': 'true',
      'tflint-config': '../.tflint.hcl',
      'fail-severity': 'error',
    });
    assert.equal(config.token, 't');
    assert.equal(config.dir, '/w/modules/a');
    assert.equal(config.cli, 'tofu');
    assert.deepEqual(config.fmt, { check: false, recursive: false });
    assert.deepEqual(config.validate, { check: false, init: false });
    assert.deepEqual(config.tflint, { check: false, recursive: true, config: '/w/modules/.tflint.hcl' });
    assert.equal(config.failSeverity, 'error');
    assert.equal(read({ 'tflint-config': '/abs/.tflint.hcl' }).tflint.config, '/abs/.tflint.hcl');
  });

  it('rejects bad values', () => {
    assert.throws(() => read({ 'working-directory': '../elsewhere' }), /must be inside the workspace/);
    assert.throws(() => read({ 'working-directory': '/etc' }), /must be inside the workspace/);
    assert.throws(() => read({ 'terraform-cli': 'pulumi' }), /terraform-cli' must be one of auto, terraform, tofu/);
    assert.throws(() => read({ 'fail-severity': 'info' }), /fail-severity' must be one of error, warning, notice/);
  });
});
