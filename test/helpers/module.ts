// Temporary Terraform modules and a stand-in tflint for tests.
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { which } from '../../src/terraform.ts';

export const TERRAFORM = which('terraform', process.env['PATH'] ?? '') ?? which('tofu', process.env['PATH'] ?? '');
export const NO_CLI = TERRAFORM ? false : 'needs terraform or tofu on PATH';

export const CLEAN = {
  'main.tf': 'variable "name" {\n  type = string\n}\n\noutput "greeting" {\n  value = "hello ${var.name}"\n}\n',
};

export const BROKEN = {
  'main.tf': 'variable "name" {\n  type=string\n}\n\noutput "greeting" {\n  value = "hello ${var.missing}"\n}\n',
  'nested/extra.tf': 'locals {\n    a = 1\n}\n',
};

export function workspace(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'tfl-'));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  return root;
}

/** Writes an executable that answers `--init` and prints `report` otherwise. */
export function fakeTflint(dir: string, report: unknown, { initExit = 0, exit = 0 } = {}): string {
  const path = join(dir, 'tflint-fake');
  const json = JSON.stringify(report).replaceAll("'", "'\\''");
  writeFileSync(
    path,
    `#!/bin/sh\necho "$@" >> "$0.args"\nif [ "$1" = "--init" ]; then echo "init output"; echo "init failed" >&2; exit ${initExit}; fi\nprintf '%s' '${json}'\nexit ${exit}\n`,
  );
  chmodSync(path, 0o755);
  return path;
}
