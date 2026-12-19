// Command runner: argv only (never a shell), captured output, optional stdin.
import { spawn } from 'node:child_process';

export class ExecError extends Error {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;

  constructor(command: string, code: number | null, stdout: string, stderr: string, cause?: unknown) {
    const detail = stderr.trim() || stdout.trim() || (cause instanceof Error ? cause.message : 'no output');
    super(`${command} failed${code === null ? '' : ` with ${code}`}: ${detail}`, cause === undefined ? undefined : { cause });
    this.name = 'ExecError';
    this.code = code;
    this.stdout = stdout;
    this.stderr = stderr;
  }
}

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface ExecOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Written to stdin, which is then closed. Use it for secrets so they never appear in argv. */
  input?: string | Uint8Array;
  /** Exit codes that resolve instead of rejecting. Defaults to `[0]`. */
  okCodes?: readonly number[];
}

export function exec(file: string, args: readonly string[], options: ExecOptions = {}): Promise<ExecResult> {
  const okCodes = options.okCodes ?? [0];
  const command = [file, ...args].join(' ');
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd: options.cwd, env: options.env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => err.push(d));
    child.stdin.on('error', () => {});
    child.on('error', (error) => reject(new ExecError(command, null, '', '', error)));
    child.on('close', (code) => {
      const stdout = Buffer.concat(out).toString('utf8');
      const stderr = Buffer.concat(err).toString('utf8');
      if (code === null || !okCodes.includes(code)) reject(new ExecError(command, code, stdout, stderr));
      else resolve({ code, stdout, stderr });
    });
    child.stdin.end(options.input ?? '');
  });
}

/** The environment without action inputs or the runner's tokens, for the tools an action starts. */
export function toolEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('INPUT_') && !name.startsWith('ACTIONS_')));
}
