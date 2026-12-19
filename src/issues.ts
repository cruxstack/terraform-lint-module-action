import { relative, resolve, sep } from 'node:path';
import type { Annotation } from './lib/actions.ts';

export const SEVERITIES = ['error', 'warning', 'notice'] as const;
export type Severity = (typeof SEVERITIES)[number];
export type Check = 'fmt' | 'validate' | 'tflint';

export interface Position {
  line: number;
  column: number;
}

export interface Range {
  filename: string;
  start: Position;
  end?: Position;
}

export interface Issue {
  check: Check;
  severity: Severity;
  message: string;
  rule?: string;
  /** Path relative to the workspace. */
  file?: string;
  line?: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
}

const RANK: Record<Severity, number> = { error: 3, warning: 2, notice: 1 };

export const atLeast = (issue: Issue, threshold: Severity): boolean => RANK[issue.severity] >= RANK[threshold];

export function toSeverity(value: unknown): Severity {
  const lower = String(value).toLowerCase();
  return SEVERITIES.find((s) => s === lower) ?? (lower === 'info' ? 'notice' : 'warning');
}

/** Rebases a path reported relative to `dir` onto the workspace, keeping it inside. */
export function workspacePath(workspace: string, dir: string, file: string): string | undefined {
  const rel = relative(workspace, resolve(dir, file));
  return rel && rel !== '..' && !rel.startsWith(`..${sep}`) ? rel.split(sep).join('/') : undefined;
}

/** Fills the location fields of an issue from a tool's range. */
export function located(issue: Omit<Issue, 'file'>, range: Range | undefined, workspace: string, dir: string): Issue {
  if (!range?.filename) return issue;
  const file = workspacePath(workspace, dir, range.filename);
  if (!file) return issue;
  const located: Issue = { ...issue, file, line: range.start.line, column: range.start.column };
  if (range.end) Object.assign(located, { endLine: range.end.line, endColumn: range.end.column });
  return located;
}

export function annotation(issue: Issue): Annotation {
  const sameLine = issue.endLine === undefined || issue.endLine === issue.line;
  return {
    level: issue.severity,
    title: `${issue.check}${issue.rule ? `: ${issue.rule}` : ''}`,
    message: issue.message,
    ...(issue.file === undefined ? {} : { file: issue.file }),
    ...(issue.line === undefined ? {} : { line: issue.line }),
    ...(issue.endLine === undefined ? {} : { endLine: issue.endLine }),
    // Columns only apply to single-line annotations.
    ...(sameLine && issue.column !== undefined ? { col: issue.column } : {}),
    ...(sameLine && issue.endColumn !== undefined ? { endColumn: issue.endColumn } : {}),
  };
}

export function describe(issue: Issue): string {
  const where = issue.file ? `${issue.file}${issue.line === undefined ? '' : `:${issue.line}${issue.column === undefined ? '' : `:${issue.column}`}`}: ` : '';
  return `${where}${issue.severity}: ${issue.message}${issue.rule ? ` (${issue.rule})` : ''}`;
}
