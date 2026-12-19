import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { exec, ExecError, toolEnv } from '../../src/lib/exec.ts';

const node = process.execPath;

describe('exec', () => {
  it('captures output and passes stdin', async () => {
    const result = await exec(node, ['-e', 'process.stdin.pipe(process.stdout); console.error("e")'], { input: 'hello' });
    assert.deepEqual(result, { code: 0, stdout: 'hello', stderr: 'e\n' });
  });

  it('resolves allowed exit codes', async () => {
    assert.equal((await exec(node, ['-e', 'process.exit(3)'], { okCodes: [0, 3] })).code, 3);
  });

  it('rejects other exit codes with the output', async () => {
    await assert.rejects(exec(node, ['-e', 'console.error("nope"); process.exit(2)']), (e) => {
      assert.ok(e instanceof ExecError);
      assert.equal(e.code, 2);
      assert.match(e.message, /failed with 2: nope$/);
      return true;
    });
  });

  it('rejects when the command is missing', async () => {
    await assert.rejects(exec('definitely-not-a-command-xyz', []), (e) => e instanceof ExecError && e.code === null && /ENOENT/.test(e.message));
  });
});

describe('toolEnv', () => {
  it('drops inputs and runner tokens', () => {
    assert.deepEqual(toolEnv({ PATH: '/bin', 'INPUT_GITHUB-TOKEN': 't', ACTIONS_RUNTIME_TOKEN: 'r', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'i', TF_LOG: 'x' }), {
      PATH: '/bin',
      TF_LOG: 'x',
    });
    assert.equal(typeof toolEnv().PATH, 'string');
  });
});
