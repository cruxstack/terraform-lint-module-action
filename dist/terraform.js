// Terraform and OpenTofu: CLI discovery and output parsing.
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, dirname, join, normalize } from 'node:path';
import { toSeverity } from './issues.js';
export const CLIS = ['terraform', 'tofu'];
function executable(path) {
    try {
        accessSync(path, constants.X_OK);
        return statSync(path).isFile();
    }
    catch {
        return false;
    }
}
export function which(name, pathEnv) {
    for (const dir of pathEnv.split(delimiter)) {
        if (dir && executable(join(dir, name)))
            return join(dir, name);
    }
    return undefined;
}
/**
 * Finds the CLI on PATH. Setup actions that wrap the CLI keep the real binary beside the
 * wrapper as `<name>-bin`; that one is used so output and exit codes are the CLI's own.
 */
export function resolveCli(choice, pathEnv) {
    for (const name of choice === 'auto' ? CLIS : [choice]) {
        const path = which(name, pathEnv);
        if (!path)
            continue;
        const real = join(dirname(path), `${name}-bin`);
        return { name, path: executable(real) ? real : path };
    }
    throw new Error(choice === 'auto' ? 'neither terraform nor tofu is on PATH' : `${choice} is not on PATH`);
}
/** Reads the files and the changed lines of each hunk, without context, from `fmt -diff` output. */
export function parseFmtDiff(text) {
    const files = [];
    const hunks = [];
    let file;
    let hunk;
    let oldLine = 0;
    const flush = () => {
        if (hunk && hunk.line > 0)
            hunks.push(hunk);
        hunk = undefined;
    };
    const mark = (line) => {
        if (!hunk)
            return;
        const at = Math.max(1, line);
        if (hunk.line === 0 || at < hunk.line)
            hunk.line = at;
        hunk.endLine = Math.max(hunk.endLine, at);
    };
    for (const line of text.split(/\r?\n/)) {
        const header = /^--- old\/(.+)$/.exec(line);
        const range = /^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/.exec(line);
        if (header) {
            flush();
            file = header[1];
            if (!files.includes(file))
                files.push(file);
        }
        else if (range && file) {
            flush();
            hunk = { file, line: 0, endLine: 0 };
            oldLine = Number(range[1]);
        }
        else if (line.startsWith('-') && !line.startsWith('---')) {
            mark(oldLine++);
        }
        else if (line.startsWith('+') && !line.startsWith('+++')) {
            // Added lines belong to the line before them, or to the lines they replace.
            mark(oldLine - 1);
        }
        else if (line.startsWith(' ')) {
            oldLine++;
        }
    }
    flush();
    return { files, hunks };
}
/** Parses the first JSON document in the output, skipping anything a wrapper printed around it. */
export function parseJson(text, what) {
    const start = text.search(/^[{[]/m);
    const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
    if (start < 0 || end < start)
        throw new Error(`${what} printed no JSON: ${text.trim().slice(0, 500) || 'no output'}`);
    return JSON.parse(text.slice(start, end + 1));
}
function isDownloaded(filename) {
    return normalize(filename).split(/[\\/]/)[0] === '.terraform';
}
/** Warnings from modules that init downloaded become notices: the caller cannot fix them. */
export function parseValidate(text) {
    return (parseJson(text, 'validate').diagnostics ?? []).map((d) => {
        const severity = toSeverity(d.severity);
        return {
            severity: severity === 'warning' && d.range && isDownloaded(d.range.filename) ? 'notice' : severity,
            summary: d.summary ?? 'validation failed',
            ...(d.detail ? { detail: d.detail } : {}),
            ...(d.range ? { range: d.range } : {}),
        };
    });
}
