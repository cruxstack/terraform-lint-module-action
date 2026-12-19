import type { Log, OutputValue } from './lib/actions.ts';
import { exec, ExecError } from './lib/exec.ts';
import { install, pickAsset, type Platform } from './lib/tool.ts';
import { annotation, atLeast, describe, located, workspacePath, type Issue } from './issues.ts';
import { parseFmtDiff, parseValidate, resolveCli, type Cli } from './terraform.ts';
import { parseTflint, TFLINT_ASSETS, TFLINT_VERSION } from './tflint.ts';
import type { Config } from './config.ts';

export interface Deps {
  log: Log;
  env: NodeJS.ProcessEnv;
  /** Returns the tflint binary; replaced in tests. */
  tflint?: (config: Config) => Promise<string>;
}

export interface Result {
  outputs: Record<string, OutputValue>;
  /** Set when an issue reaches `fail-severity`. */
  failure?: string;
}

const installTflint = (config: Config): Promise<string> =>
  install(pickAsset(TFLINT_ASSETS, `${process.platform}-${process.arch}` as Platform, 'tflint'), {
    dir: config.toolDir,
  });

const stderrOf = (error: unknown): string => (error instanceof ExecError ? error.stderr || error.stdout : String(error)).trim();

async function fmt(cli: Cli, config: Config, env: NodeJS.ProcessEnv): Promise<{ issues: Issue[]; files: string[] }> {
  const args = ['fmt', '-check', '-diff', '-write=false', '-no-color', ...(config.fmt.recursive ? ['-recursive'] : [])];
  let stdout: string;
  try {
    ({ stdout } = await exec(cli.path, args, { cwd: config.dir, env, okCodes: [0, 3] }));
  } catch (error) {
    return { issues: [{ check: 'fmt', severity: 'error', message: `${cli.name} fmt failed: ${stderrOf(error)}` }], files: [] };
  }
  const { files, hunks } = parseFmtDiff(stdout);
  const issues = hunks.map((h): Issue => {
    const file = workspacePath(config.workspace, config.dir, h.file);
    return { check: 'fmt', severity: 'error', message: `Not formatted; run '${cli.name} fmt'`, ...(file ? { file, line: h.line, endLine: h.endLine } : {}) };
  });
  return { issues, files: files.map((f) => workspacePath(config.workspace, config.dir, f) ?? f) };
}

async function validate(cli: Cli, config: Config, env: NodeJS.ProcessEnv, log: Log): Promise<Issue[]> {
  if (config.validate.init) {
    try {
      await exec(cli.path, ['init', '-backend=false', '-input=false', '-no-color'], { cwd: config.dir, env });
    } catch (error) {
      return [{ check: 'validate', severity: 'error', message: `${cli.name} init failed: ${stderrOf(error)}` }];
    }
    log.info(`${cli.name} init -backend=false succeeded`);
  }
  const { stdout } = await exec(cli.path, ['validate', '-json', '-no-color'], { cwd: config.dir, env, okCodes: [0, 1] });
  return parseValidate(stdout).map((d) =>
    located({ check: 'validate', severity: d.severity, message: d.detail ? `${d.summary}: ${d.detail}` : d.summary }, d.range, config.workspace, config.dir),
  );
}

async function tflint(binary: string, config: Config, env: NodeJS.ProcessEnv, log: Log): Promise<Issue[]> {
  const shared = [...(config.tflint.recursive ? ['--recursive'] : []), ...(config.tflint.config ? [`--config=${config.tflint.config}`] : [])];
  // Plugins are downloaded from GitHub; the token only raises the rate limit.
  const initEnv = config.token ? { ...env, GITHUB_TOKEN: config.token } : env;
  try {
    const { stdout } = await exec(binary, ['--init', '--no-color', ...shared], { cwd: config.dir, env: initEnv });
    if (stdout.trim()) log.info(stdout.trim());
  } catch (error) {
    return [{ check: 'tflint', severity: 'error', message: `tflint --init failed: ${stderrOf(error)}` }];
  }
  const { stdout, stderr } = await exec(binary, ['--format=json', '--no-color', '--force', ...shared], { cwd: config.dir, env, okCodes: [0, 1, 2] });
  return parseTflint(stdout || stderr).map(({ range, ...f }) => located({ check: 'tflint', ...f }, range, config.workspace, config.dir));
}

export async function run(config: Config, { log, env, tflint: getTflint = installTflint }: Deps): Promise<Result> {
  const toolEnv: NodeJS.ProcessEnv = { ...env, TF_IN_AUTOMATION: '1', TF_INPUT: '0' };
  const issues: Issue[] = [];
  let fmtFiles: string[] = [];
  const step = async (title: string, body: () => Promise<Issue[]>) => {
    log.group(title);
    try {
      const found = await body();
      for (const issue of found) log.info(describe(issue));
      log.info(found.length ? `${found.length} issue(s)` : 'No issues');
      issues.push(...found);
    } finally {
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
    if (config.validate.check) await step(`${cli.name} validate`, () => validate(cli, config, toolEnv, log));
  }
  if (config.tflint.check) {
    const binary = await getTflint(config);
    await step(`tflint ${TFLINT_VERSION}`, () => tflint(binary, config, toolEnv, log));
  }

  for (const issue of issues) log.annotate(annotation(issue));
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
