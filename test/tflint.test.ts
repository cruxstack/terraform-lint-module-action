import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseTflint, TFLINT_ASSETS, TFLINT_VERSION } from '../src/tflint.ts';

describe('TFLINT_ASSETS', () => {
  it('pins every build to the release and a SHA-256 digest', () => {
    assert.deepEqual(Object.keys(TFLINT_ASSETS).sort(), ['darwin-arm64', 'linux-arm64', 'linux-x64']);
    for (const asset of Object.values(TFLINT_ASSETS)) {
      assert.match(asset!.url, new RegExp(`^https://github\\.com/terraform-linters/tflint/releases/download/v${TFLINT_VERSION}/tflint_\\w+\\.zip$`));
      assert.match(asset!.sha256, /^[0-9a-f]{64}$/);
      assert.equal(asset!.entry, 'tflint');
    }
  });
});

describe('parseTflint', () => {
  it('reads errors first, then issues', () => {
    const range = { filename: 'main.tf', start: { line: 5, column: 51 }, end: { line: 5, column: 53 } };
    const report = {
      issues: [
        { rule: { name: 'terraform_deprecated_index', severity: 'warning', link: 'https://x/rule.md' }, message: 'Use brackets', range },
        { rule: { severity: 'notice' }, message: 'n' },
        {},
      ],
      errors: [{ summary: 'Unclosed configuration block', message: 'There is no closing brace', severity: 'error', range }, {}],
    };
    assert.deepEqual(parseTflint(`${JSON.stringify(report)}\n`), [
      { severity: 'error', message: 'Unclosed configuration block: There is no closing brace', range },
      { severity: 'error', message: 'tflint failed' },
      { severity: 'warning', message: 'Use brackets\nhttps://x/rule.md', rule: 'terraform_deprecated_index', range },
      { severity: 'notice', message: 'n' },
      { severity: 'warning', message: '' },
    ]);
    assert.deepEqual(parseTflint('{"issues": [], "errors": []}'), []);
    assert.deepEqual(parseTflint('{}'), []);
  });
});
