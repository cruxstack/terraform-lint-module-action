import { tmpdir } from 'node:os';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { Env, Inputs } from './lib/actions.ts';
import { SEVERITIES, type Severity } from './issues.ts';
import { CLIS, type CliName } from './terraform.ts';

export interface Config {
  token: string;
  workspace: string;
  /** Absolute module directory, inside the workspace. */
  dir: string;
  cli: CliName | 'auto';
  fmt: { check: boolean; recursive: boolean };
  validate: { check: boolean; init: boolean };
  tflint: { check: boolean; recursive: boolean; config: string };
  failSeverity: Severity;
  /** Where downloaded tools are kept for the rest of the job. */
  toolDir: string;
  path: string;
}

export function readConfig(inputs: Inputs, env: Env): Config {
  const workspace = resolve(env['GITHUB_WORKSPACE'] || process.cwd());
  const dir = resolve(workspace, inputs.string('working-directory', '.'));
  const rel = relative(workspace, dir);
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error(`working-directory must be inside the workspace: ${dir}`);
  const tflintConfig = inputs.get('tflint-config');
  return {
    token: inputs.get('github-token'),
    workspace,
    dir,
    cli: inputs.choice('terraform-cli', ['auto', ...CLIS], 'auto'),
    fmt: { check: inputs.boolean('fmt-check', true), recursive: inputs.boolean('fmt-recursive', true) },
    validate: { check: inputs.boolean('validate-check', true), init: inputs.boolean('validate-init', true) },
    tflint: {
      check: inputs.boolean('tflint-check', true),
      recursive: inputs.boolean('tflint-recursive', false),
      config: tflintConfig && !isAbsolute(tflintConfig) ? resolve(dir, tflintConfig) : tflintConfig,
    },
    failSeverity: inputs.choice('fail-severity', SEVERITIES, 'warning'),
    toolDir: env['RUNNER_TEMP'] || tmpdir(),
    path: env['PATH'] ?? '',
  };
}
