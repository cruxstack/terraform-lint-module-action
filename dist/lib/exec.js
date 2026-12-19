// Command runner: argv only (never a shell), captured output, optional stdin.
import { spawn } from 'node:child_process';
export class ExecError extends Error {
    code;
    stdout;
    stderr;
    constructor(command, code, stdout, stderr, cause) {
        const detail = stderr.trim() || stdout.trim() || (cause instanceof Error ? cause.message : 'no output');
        super(`${command} failed${code === null ? '' : ` with ${code}`}: ${detail}`, cause === undefined ? undefined : { cause });
        this.name = 'ExecError';
        this.code = code;
        this.stdout = stdout;
        this.stderr = stderr;
    }
}
export function exec(file, args, options = {}) {
    const okCodes = options.okCodes ?? [0];
    const command = [file, ...args].join(' ');
    return new Promise((resolve, reject) => {
        const child = spawn(file, args, { cwd: options.cwd, env: options.env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
        const out = [];
        const err = [];
        child.stdout.on('data', (d) => out.push(d));
        child.stderr.on('data', (d) => err.push(d));
        child.stdin.on('error', () => { });
        child.on('error', (error) => reject(new ExecError(command, null, '', '', error)));
        child.on('close', (code) => {
            const stdout = Buffer.concat(out).toString('utf8');
            const stderr = Buffer.concat(err).toString('utf8');
            if (code === null || !okCodes.includes(code))
                reject(new ExecError(command, code, stdout, stderr));
            else
                resolve({ code, stdout, stderr });
        });
        child.stdin.end(options.input ?? '');
    });
}
/** The environment without action inputs or the runner's tokens, for the tools an action starts. */
export function toolEnv(env = process.env) {
    return Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('INPUT_') && !name.startsWith('ACTIONS_')));
}
