// TFLint: the pinned release and its JSON report.
import type { Asset, Platform } from './lib/tool.ts';
import { toSeverity, type Range, type Severity } from './issues.ts';
import { parseJson } from './terraform.ts';

export const TFLINT_VERSION = '0.66.0';

const url = (file: string) => `https://github.com/terraform-linters/tflint/releases/download/v${TFLINT_VERSION}/${file}`;

/** SHA-256 digests from the release's checksums.txt. */
export const TFLINT_ASSETS: Partial<Record<Platform, Asset>> = {
  'linux-x64': { url: url('tflint_linux_amd64.zip'), sha256: '22be11cadc25cd02401e94c0ccc91aa63467debb8485c2a755d98f4c0a9d1e2e', entry: 'tflint' },
  'linux-arm64': { url: url('tflint_linux_arm64.zip'), sha256: '1105a0a5ddee7cdac7957a3475571a946b839192ea1bc0c722c6c4686001067e', entry: 'tflint' },
  'darwin-arm64': { url: url('tflint_darwin_arm64.zip'), sha256: '859b26af07ead7e65cee7eec9d050b2e2571dc28395b7a39191cae088cd67803', entry: 'tflint' },
};

export interface TflintFinding {
  severity: Severity;
  message: string;
  rule?: string;
  range?: Range;
}

interface TflintJson {
  issues?: { rule?: { name?: string; severity?: string; link?: string }; message?: string; range?: Range }[];
  errors?: { summary?: string; message?: string; severity?: string; range?: Range }[];
}

export function parseTflint(text: string): TflintFinding[] {
  const report = parseJson<TflintJson>(text, 'tflint');
  const issues = (report.issues ?? []).map((i) => ({
    severity: toSeverity(i.rule?.severity),
    message: `${i.message ?? ''}${i.rule?.link ? `\n${i.rule.link}` : ''}`,
    ...(i.rule?.name ? { rule: i.rule.name } : {}),
    ...(i.range ? { range: i.range } : {}),
  }));
  const errors = (report.errors ?? []).map((e) => ({
    severity: toSeverity(e.severity ?? 'error'),
    message: [e.summary, e.message].filter(Boolean).join(': ') || 'tflint failed',
    ...(e.range ? { range: e.range } : {}),
  }));
  return [...errors, ...issues];
}
