// Minimal GitHub Actions runtime: inputs, outputs, environment, masking, annotations and logging.
import { appendFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

export type Env = Readonly<Record<string, string | undefined>>;
export type OutputValue = string | number | boolean;
export type AnnotationLevel = 'error' | 'warning' | 'notice';

export interface Annotation {
  level: AnnotationLevel;
  message: string;
  title?: string;
  file?: string;
  line?: number;
  endLine?: number;
  col?: number;
  endColumn?: number;
}

export interface Log {
  debug(message: string): void;
  info(message: string): void;
  warning(message: string): void;
  error(message: string): void;
  annotate(annotation: Annotation): void;
  group(name: string): void;
  endGroup(): void;
}

export class InputError extends Error {
  readonly input: string;

  constructor(input: string, problem: string) {
    super(`input '${input}' ${problem}`);
    this.name = 'InputError';
    this.input = input;
  }
}

export class Inputs {
  readonly #env: Env;

  constructor(env: Env) {
    this.#env = env;
  }

  /** Trimmed raw value; empty when unset. */
  get(name: string): string {
    return (this.#env[`INPUT_${name.replaceAll(' ', '_').toUpperCase()}`] ?? '').trim();
  }

  string(name: string, fallback = ''): string {
    return this.get(name) || fallback;
  }

  required(name: string): string {
    const value = this.get(name);
    if (!value) throw new InputError(name, 'is required');
    return value;
  }

  boolean(name: string, fallback: boolean): boolean {
    const value = this.get(name);
    if (value === '') return fallback;
    const lower = value.toLowerCase();
    if (lower === 'true') return true;
    if (lower === 'false') return false;
    throw new InputError(name, `must be 'true' or 'false', got '${value}'`);
  }

  choice<const T extends string>(name: string, choices: readonly T[], fallback: T): T {
    const value = this.get(name);
    if (value === '') return fallback;
    const match = choices.find((c) => c === value);
    if (match === undefined) throw new InputError(name, `must be one of ${choices.join(', ')}; got '${value}'`);
    return match;
  }

  /** One value per line (and per comma when `commas`); blanks dropped. */
  list(name: string, { commas = false } = {}): string[] {
    const value = this.get(name);
    if (!value) return [];
    return value
      .split(commas ? /[\r\n,]+/ : /\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
}

const COMMAND_LIKE = /^\s*(::|##\[)/m;
const escapeData = (s: string): string => s.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const escapeProperty = (s: string): string => escapeData(s).replaceAll(':', '%3A').replaceAll(',', '%2C');

export function formatAnnotation({ level, message, ...props }: Annotation): string {
  const order = ['title', 'file', 'line', 'endLine', 'col', 'endColumn'] as const;
  const fields = order.flatMap((key) => (props[key] === undefined || props[key] === '' ? [] : [`${key}=${escapeProperty(String(props[key]))}`]));
  return `::${level}${fields.length ? ` ${fields.join(',')}` : ''}::${escapeData(message)}`;
}

export class Runtime {
  readonly env: Env;
  readonly inputs: Inputs;
  readonly log: Log;
  readonly #write: (line: string) => void;

  constructor(env: Env = process.env, write: (line: string) => void = (line) => void process.stdout.write(`${line}\n`)) {
    this.env = env;
    this.inputs = new Inputs(env);
    this.#write = write;
    const debugEnabled = env['RUNNER_DEBUG'] === '1';
    this.log = {
      debug: (m) => debugEnabled && write(`::debug::${escapeData(m)}`),
      info: (m) => {
        if (!COMMAND_LIKE.test(m)) return write(m);
        // Text from tools or users must not be read as workflow commands.
        const token = randomUUID();
        write(`::stop-commands::${token}`);
        write(m);
        write(`::${token}::`);
      },
      warning: (m) => write(`::warning::${escapeData(m)}`),
      error: (m) => write(`::error::${escapeData(m)}`),
      annotate: (a) => write(formatAnnotation(a)),
      group: (name) => write(`::group::${escapeData(name)}`),
      endGroup: () => write('::endgroup::'),
    };
  }

  mask(secret: string): void {
    for (const line of secret.split(/\r?\n/)) {
      if (line.trim()) this.#write(`::add-mask::${escapeData(line)}`);
    }
  }

  setOutputs(outputs: Readonly<Record<string, OutputValue>>): void {
    this.#append('GITHUB_OUTPUT', outputs);
  }

  /** Saves values for the action's post step, which reads them back as `STATE_<name>`. */
  saveState(values: Readonly<Record<string, string>>): void {
    this.#append('GITHUB_STATE', values);
  }

  /** Sets environment variables for the job's later steps. */
  exportVariables(variables: Readonly<Record<string, string>>): void {
    this.#append('GITHUB_ENV', variables);
  }

  #append(variable: string, values: Readonly<Record<string, OutputValue>>): void {
    const file = this.env[variable];
    if (!file) throw new Error(`${variable} is not set`);
    appendFileSync(file, formatOutputs(values), { encoding: 'utf8' });
  }
}

/** Heredoc format with a random delimiter so values cannot inject extra entries. */
export function formatOutputs(outputs: Readonly<Record<string, OutputValue>>, delimiter = `ghadelimiter_${randomUUID()}`): string {
  let text = '';
  for (const [name, raw] of Object.entries(outputs)) {
    const value = String(raw);
    if (name.includes(delimiter) || value.includes(delimiter)) throw new Error(`output '${name}' contains the delimiter`);
    text += `${name}<<${delimiter}\n${value}\n${delimiter}\n`;
  }
  return text;
}

/** Runs an action entrypoint, writes its outputs, and fails the step on error. */
export async function runAction(main: (rt: Runtime) => Promise<Record<string, OutputValue>>, rt = new Runtime()): Promise<void> {
  try {
    rt.setOutputs(await main(rt));
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    rt.log.error(err.message);
    if (err.stack) rt.log.debug(err.stack);
    process.exitCode = 1;
  }
}
