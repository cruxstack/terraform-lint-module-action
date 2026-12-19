import assert from 'node:assert/strict';
import { describe as suite, it } from 'node:test';
import { annotation, atLeast, describe, located, toSeverity, workspacePath, type Issue } from '../src/issues.ts';

suite('toSeverity', () => {
  it('maps tool severities', () => {
    assert.equal(toSeverity('ERROR'), 'error');
    assert.equal(toSeverity('warning'), 'warning');
    assert.equal(toSeverity('notice'), 'notice');
    assert.equal(toSeverity('info'), 'notice');
    assert.equal(toSeverity(undefined), 'warning');
  });
});

suite('atLeast', () => {
  it('compares against a threshold', () => {
    const warning: Issue = { check: 'tflint', severity: 'warning', message: 'm' };
    assert.equal(atLeast(warning, 'notice'), true);
    assert.equal(atLeast(warning, 'warning'), true);
    assert.equal(atLeast(warning, 'error'), false);
  });
});

suite('workspacePath', () => {
  it('rebases paths and refuses ones outside the workspace', () => {
    assert.equal(workspacePath('/w', '/w/mod', 'main.tf'), 'mod/main.tf');
    assert.equal(workspacePath('/w', '/w', 'a/b.tf'), 'a/b.tf');
    assert.equal(workspacePath('/w', '/w/mod', '../../etc/passwd'), undefined);
    assert.equal(workspacePath('/w', '/w', '.'), undefined);
  });
});

suite('located', () => {
  const base = { check: 'validate', severity: 'error', message: 'm' } as const;

  it('adds the location from a range', () => {
    assert.deepEqual(located(base, { filename: 'main.tf', start: { line: 2, column: 3 }, end: { line: 2, column: 9 } }, '/w', '/w/mod'), {
      ...base,
      file: 'mod/main.tf',
      line: 2,
      column: 3,
      endLine: 2,
      endColumn: 9,
    });
    assert.deepEqual(located(base, { filename: 'main.tf', start: { line: 2, column: 3 } }, '/w', '/w'), { ...base, file: 'main.tf', line: 2, column: 3 });
  });

  it('leaves the issue unlocated without a usable range', () => {
    assert.deepEqual(located(base, undefined, '/w', '/w'), base);
    assert.deepEqual(located(base, { filename: '', start: { line: 1, column: 1 } }, '/w', '/w'), base);
    assert.deepEqual(located(base, { filename: '/elsewhere/x.tf', start: { line: 1, column: 1 } }, '/w', '/w'), base);
  });
});

suite('annotation', () => {
  it('keeps columns only on single-line issues', () => {
    const issue: Issue = { check: 'tflint', severity: 'warning', message: 'm', rule: 'r', file: 'a.tf', line: 1, column: 2, endLine: 1, endColumn: 5 };
    assert.deepEqual(annotation(issue), { level: 'warning', title: 'tflint: r', message: 'm', file: 'a.tf', line: 1, endLine: 1, col: 2, endColumn: 5 });
    assert.deepEqual(annotation({ ...issue, endLine: 3 }), { level: 'warning', title: 'tflint: r', message: 'm', file: 'a.tf', line: 1, endLine: 3 });
    assert.deepEqual(annotation({ check: 'fmt', severity: 'error', message: 'x' }), { level: 'error', title: 'fmt', message: 'x' });
  });
});

suite('describe', () => {
  it('formats a log line', () => {
    assert.equal(describe({ check: 'tflint', severity: 'warning', message: 'm', rule: 'r', file: 'a.tf', line: 1, column: 2 }), 'a.tf:1:2: warning: m (r)');
    assert.equal(describe({ check: 'fmt', severity: 'error', message: 'm', file: 'a.tf', line: 4 }), 'a.tf:4: error: m');
    assert.equal(describe({ check: 'fmt', severity: 'error', message: 'm', file: 'a.tf' }), 'a.tf: error: m');
    assert.equal(describe({ check: 'fmt', severity: 'error', message: 'm' }), 'error: m');
  });
});
