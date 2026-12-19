import { tmpdir } from 'node:os';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { SEVERITIES } from './issues.js';
import { CLIS } from './terraform.js';
export function readConfig(inputs, env) {
    const workspace = resolve(env['GITHUB_WORKSPACE'] || process.cwd());
    const dir = resolve(workspace, inputs.string('working-directory', '.'));
    const rel = relative(workspace, dir);
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel))
        throw new Error(`working-directory must be inside the workspace: ${dir}`);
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
