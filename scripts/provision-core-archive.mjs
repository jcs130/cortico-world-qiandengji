import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

function verifyDigest(data, expected) {
  const actual = createHash('sha256').update(data).digest('hex');
  if (actual !== expected) throw new Error(`Pinned core archive SHA-256 differs: expected ${expected}, received ${actual}`);
}

export async function provisionCoreArchive(root) {
  const vendor = join(root, 'vendor');
  const source = JSON.parse(await readFile(join(vendor, 'core-source.json'), 'utf8'));
  if (!/^agent-mc-world-[a-z0-9.-]+\.tgz$/u.test(source.file) || !/^[a-f0-9]{64}$/u.test(source.sha256)) {
    throw new Error('Invalid pinned core file or SHA-256 in vendor/core-source.json');
  }

  const archive = join(vendor, source.file);
  const cached = await readFile(archive).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (cached) {
    verifyDigest(cached, source.sha256);
    return { source, archive };
  }

  const asset = new URL(source.assetUrl);
  if (asset.protocol !== 'https:') throw new Error('Pinned core archive URL must use HTTPS');
  const response = await fetch(asset, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`Cannot download pinned core archive (HTTP ${response.status})`);
  const data = Buffer.from(await response.arrayBuffer());
  verifyDigest(data, source.sha256);

  const temporary = await mkdtemp(join(vendor, '.core-'));
  const download = join(temporary, source.file);
  try {
    await writeFile(download, data);
    await rename(download, archive);
  } finally {
    await unlink(download).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await rmdir(temporary);
  }

  return { source, archive };
}
