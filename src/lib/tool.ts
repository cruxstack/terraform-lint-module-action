// Installs a pinned release binary: download, verify its SHA-256, and extract one file.
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, inflateRawSync } from 'node:zlib';

export interface Asset {
  url: string;
  sha256: string;
  /** Path of the binary inside the archive. */
  entry: string;
}

export type Platform = `${NodeJS.Platform}-${NodeJS.Architecture}`;

export function pickAsset(assets: Partial<Record<Platform, Asset>>, platform: Platform, tool: string): Asset {
  const asset = assets[platform];
  if (!asset) throw new Error(`${tool} has no build for ${platform}; supported: ${Object.keys(assets).join(', ')}`);
  return asset;
}

export const sha256 = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');

/** Reads one file from a zip archive. Supports stored and deflated entries without ZIP64. */
export function unzipEntry(zip: Buffer, name: string): Buffer {
  const EOCD = 0x06054b50;
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (zip.readUInt32LE(i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip archive');
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('corrupt zip central directory');
    const method = zip.readUInt16LE(p + 10);
    const compressed = zip.readUInt32LE(p + 20);
    const size = zip.readUInt32LE(p + 24);
    const nameLength = zip.readUInt16LE(p + 28);
    const local = zip.readUInt32LE(p + 42);
    const entry = zip.toString('utf8', p + 46, p + 46 + nameLength);
    p += 46 + nameLength + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
    if (entry !== name) continue;
    if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error('corrupt zip local header');
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zip.subarray(start, start + compressed);
    const data = method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw) : undefined;
    if (!data) throw new Error(`unsupported zip compression method ${method}`);
    if (data.length !== size) throw new Error(`zip entry ${name} has the wrong size`);
    return data;
  }
  throw new Error(`${name} not found in archive`);
}

/** Reads one regular file from a gzipped ustar archive. */
export function untarEntry(tgz: Buffer, name: string): Buffer {
  const tar = gunzipSync(tgz);
  for (let p = 0; p + 512 <= tar.length; ) {
    const header = tar.subarray(p, p + 512);
    if (header.every((b) => b === 0)) break;
    const field = (start: number, length: number) => header.toString('utf8', start, start + length).replace(/\0.*$/s, '');
    const prefix = field(345, 155);
    const entry = (prefix ? `${prefix}/` : '') + field(0, 100);
    const size = parseInt(field(124, 12).trim() || '0', 8);
    const type = field(156, 1) || '0';
    p += 512;
    if (type === '0' && entry.replace(/^\.\//, '') === name) return Buffer.from(tar.subarray(p, p + size));
    p += Math.ceil(size / 512) * 512;
  }
  throw new Error(`${name} not found in archive`);
}

export interface InstallOptions {
  /** Directory a new, private install directory is created in. */
  dir: string;
  fetch?: typeof globalThis.fetch;
}

/** Downloads, verifies and extracts the asset into a new directory; returns the binary path. */
export async function install(asset: Asset, { dir, fetch = globalThis.fetch }: InstallOptions): Promise<string> {
  const response = await fetch(asset.url, { redirect: 'follow', signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`download of ${asset.url} failed with ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer());
  const actual = sha256(archive);
  if (actual !== asset.sha256) throw new Error(`checksum mismatch for ${asset.url}: expected ${asset.sha256}, got ${actual}`);

  const data = asset.url.endsWith('.zip') ? unzipEntry(archive, asset.entry) : untarEntry(archive, asset.entry);
  const name = asset.entry.split('/').at(-1)!;
  mkdirSync(dir, { recursive: true });
  const binary = join(mkdtempSync(join(dir, `${name}-`)), name);
  writeFileSync(binary, data, { mode: 0o755, flag: 'wx' });
  chmodSync(binary, 0o755);
  return binary;
}
