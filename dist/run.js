import { exec, ExecError } from './lib/exec.js';
import { install, pickAsset } from './lib/tool.js';
import { annotation, atLeast, describe, located, workspacePath } from './issues.js';
import { parseFmtDiff, parseValidate, resolveCli } from './terraform.js';
import { parseTflint, TFLINT_ASSETS, TFLINT_VERSION } from './tflint.js';
const installTflint = (config) => install(pickAsset(TFLINT_ASSETS, `${process.platform}-${process.arch}`, 'tflint'), {
    dir: config.toolDir,
});
const stderrOf = (error) => (error instanceof ExecError ? error.stderr || error.stdout : String(error)).trim();
async function fmt(cli, config, env) {
    const args = ['fmt', '-check', '-diff', '-write=false', '-no-color', ...(config.fmt.recursive ? ['-recursive'] : [])];
    let stdout;
    try {
        ({ stdout } = await exec(cli.path, args, { cwd: config.dir, env, okCodes: [0, 3] }));
    }
    catch (error) {
        return { issues: [{ check: 'fmt', severity: 'error', message: `${cli.name} fmt failed: ${stderrOf(error)}` }], files: [] };
    }
    const { files, hunks } = parseFmtDiff(stdout);
    const issues = hunks.map((h) => {
        const file = workspacePath(config.workspace, config.dir, h.file);
        return { check: 'fmt', severity: 'error', message: `Not formatted; run '${cli.name} fmt'`, ...(file ? { file, line: h.line, endLine: h.endLine } : {}) };
    });
    return { issues, files: files.map((f) => workspacePath(config.workspace, config.dir, f) ?? f) };
}
async function validate(cli, config, env, log) {
    if (config.validate.init) {
        try {
            await exec(cli.path, ['init', '-backend=false', '-input=false', '-no-color'], { cwd: config.dir, env });
        }
        catch (error) {
            return [{ check: 'validate', severity: 'error', message: `${cli.name} init failed: ${stderrOf(error)}` }];
        }
        log.info(`${cli.name} init -backend=false succeeded`);
    }
    const { stdout } = await exec(cli.path, ['validate', '-json', '-no-color'], { cwd: config.dir, env, okCodes: [0, 1] });
    return parseValidate(stdout).map((d) => located({ check: 'validate', severity: d.severity, message: d.detail ? `${d.summary}: ${d.detail}` : d.summary }, d.range, config.workspace, config.dir));
}
async function tflint(binary, config, env, log) {
    const shared = [...(config.tflint.recursive ? ['--recursive'] : []), ...(config.tflint.config ? [`--config=${config.tflint.config}`] : [])];
    // Plugins are downloaded from GitHub; the token only raises the rate limit.
    const initEnv = config.token ? { ...env, GITHUB_TOKEN: config.token } : env;
    try {
        const { stdout } = await exec(binary, ['--init', '--no-color', ...shared], { cwd: config.dir, env: initEnv });
        if (stdout.trim())
            log.info(stdout.trim());
    }
    catch (error) {
        return [{ check: 'tflint', severity: 'error', message: `tflint --init failed: ${stderrOf(error)}` }];
    }
    const { stdout, stderr } = await exec(binary, ['--format=json', '--no-color', '--force', ...shared], { cwd: config.dir, env, okCodes: [0, 1, 2] });
    return parseTflint(stdout || stderr).map(({ range, ...f }) => located({ check: 'tflint', ...f }, range, config.workspace, config.dir));
}
export async function run(config, { log, env, tflint: getTflint = installTflint }) {
    const toolEnv = { ...env, TF_IN_AUTOMATION: '1', TF_INPUT: '0' };
    const issues = [];
    let fmtFiles = [];
    const step = async (title, body) => {
        log.group(title);
        try {
            const found = await body();
            for (const issue of found)
                log.info(describe(issue));
            log.info(found.length ? `${found.length} issue(s)` : 'No issues');
            issues.push(...found);
        }
        finally {
            log.endGroup();
        }
    };
    if (config.fmt.check || config.validate.check) {
        const cli = resolveCli(config.cli, config.path);
        log.info(`Using ${cli.path}`);
        if (config.fmt.check) {
            await step(`${cli.name} fmt`, async () => {
                const result = await fmt(cli, config, toolEnv);
                fmtFiles = result.files;
                return result.issues;
            });
        }
        if (config.validate.check)
            await step(`${cli.name} validate`, () => validate(cli, config, toolEnv, log));
    }
    if (config.tflint.check) {
        const binary = await getTflint(config);
        await step(`tflint ${TFLINT_VERSION}`, () => tflint(binary, config, toolEnv, log));
    }
    for (const issue of issues)
        log.annotate(annotation(issue));
    const failing = issues.filter((i) => atLeast(i, config.failSeverity)).length;
    return {
        outputs: {
            'issue-count': issues.length,
            issues: JSON.stringify(issues),
            'fmt-files': JSON.stringify(fmtFiles),
        },
        ...(failing ? { failure: `${failing} issue(s) at or above ${config.failSeverity}` } : {}),
    };
}
