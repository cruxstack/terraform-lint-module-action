import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { install, pickAsset, sha256, untarEntry, unzipEntry, type Asset } from '../../src/lib/tool.ts';
import { tarGz, zip } from '../helpers/archives.ts';

const BIN = Buffer.from('#!/bin/sh\necho hi\n'.repeat(20));

describe('unzipEntry', () => {
  it('reads deflated and stored entries', () => {
    const archive = zip([
      { name: 'README.md', data: Buffer.from('readme') },
      { name: 'tool', data: BIN },
      { name: 'raw', data: Buffer.from('stored'), store: true },
    ]);
    assert.deepEqual(unzipEntry(archive, 'tool'), BIN);
    assert.deepEqual(unzipEntry(archive, 'raw'), Buffer.from('stored'));
  });

  it('rejects missing entries and non-zip data', () => {
    assert.throws(() => unzipEntry(zip([{ name: 'a', data: BIN }]), 'tool'), /tool not found/);
    assert.throws(() => unzipEntry(Buffer.alloc(64), 'tool'), /not a zip archive/);
  });

  it('rejects corrupt archives', () => {
    const archive = zip([{ name: 'tool', data: BIN, method: 12 }]);
    assert.throws(() => unzipEntry(archive, 'tool'), /compression method 12/);
    const badSize = zip([{ name: 'tool', data: BIN, size: 1 }]);
    assert.throws(() => unzipEntry(badSize, 'tool'), /wrong size/);
    const good = zip([{ name: 'tool', data: BIN }]);
    const badCentral = Buffer.from(good);
    badCentral.writeUInt32LE(0, badCentral.readUInt32LE(badCentral.length - 6));
    assert.throws(() => unzipEntry(badCentral, 'tool'), /central directory/);
    const badLocal = Buffer.from(good);
    badLocal.writeUInt32LE(0, 0);
    assert.throws(() => unzipEntry(badLocal, 'tool'), /local header/);
  });
});

describe('untarEntry', () => {
  it('reads regular files, including long prefixed names', () => {
    const long = `${'d'.repeat(120)}/tool`;
    const archive = tarGz([
      { name: 'docs', type: '5' },
      { name: 'README.md', data: Buffer.from('x'.repeat(600)) },
      { name: './tool', data: BIN },
      { name: long, data: Buffer.from('long') },
    ]);
    assert.deepEqual(untarEntry(archive, 'tool'), BIN);
    assert.deepEqual(untarEntry(archive, long), Buffer.from('long'));
  });

  it('rejects missing entries', () => {
    assert.throws(() => untarEntry(tarGz([{ name: 'docs', type: '5' }]), 'tool'), /tool not found/);
    assert.throws(() => untarEntry(gzipSync(Buffer.alloc(0)), 'tool'), /tool not found/);
  });
});

describe('pickAsset', () => {
  it('picks the platform asset or names the supported ones', () => {
    const asset: Asset = { url: 'u', sha256: 's', entry: 'tool' };
    assert.equal(pickAsset({ 'linux-x64': asset }, 'linux-x64', 'tool'), asset);
    assert.throws(() => pickAsset({ 'linux-x64': asset }, 'win32-x64', 'tool'), /tool has no build for win32-x64; supported: linux-x64/);
  });
});

describe('install', () => {
  let dir = '';
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const serve = (body: Buffer, status = 200) => {
    const calls: string[] = [];
    const fetch = (async (url: string | URL | Request) => {
      calls.push(String(url));
      return new Response(new Uint8Array(body), { status });
    }) as typeof globalThis.fetch;
    return { fetch, calls };
  };

  it('downloads, verifies and extracts into a new directory every time', async () => {
    dir = mkdtempSync(join(tmpdir(), 'tool-'));
    const archive = zip([{ name: 'tool', data: BIN }]);
    const asset: Asset = { url: 'https://example.test/tool.zip', sha256: sha256(archive), entry: 'tool' };
    const { fetch, calls } = serve(archive);

    const first = await install(asset, { dir, fetch });
    assert.match(first, new RegExp(`^${dir}/tool-[^/]+/tool$`));
    assert.deepEqual(readFileSync(first), BIN);
    assert.equal(statSync(first).mode & 0o777, 0o755);

    const second = await install(asset, { dir: join(dir, 'nested'), fetch });
    assert.notEqual(second, first);
    assert.equal(calls.length, 2);
  });

  it('extracts from tar.gz archives', async () => {
    dir = mkdtempSync(join(tmpdir(), 'tool-'));
    const archive = tarGz([{ name: 'bin/tool', data: BIN }]);
    const asset: Asset = { url: 'https://example.test/tool.tar.gz', sha256: sha256(archive), entry: 'bin/tool' };
    assert.deepEqual(readFileSync(await install(asset, { dir, fetch: serve(archive).fetch })), BIN);
  });

  it('rejects failed downloads and checksum mismatches', async () => {
    dir = mkdtempSync(join(tmpdir(), 'tool-'));
    const archive = zip([{ name: 'tool', data: BIN }]);
    const asset: Asset = { url: 'https://example.test/tool.zip', sha256: 'f'.repeat(64), entry: 'tool' };
    await assert.rejects(install(asset, { dir, fetch: serve(archive, 404).fetch }), /failed with 404/);
    await assert.rejects(install(asset, { dir, fetch: serve(archive).fetch }), /checksum mismatch .* expected f{64}, got [0-9a-f]{64}/);
    assert.deepEqual(readdirSync(dir), []);
  });
});
