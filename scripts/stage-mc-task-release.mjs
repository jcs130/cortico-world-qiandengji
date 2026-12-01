import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { provisionCoreArchive } from './provision-core-archive.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = join(root, 'integrations', 'mc-task-agent');
const directory = process.argv[2];
if (!directory) throw Error('Usage: node scripts/stage-mc-task-release.mjs <new staging directory>');
const target = resolve(directory);
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const { source: record, archive } = await provisionCoreArchive(root);
const manifest = await json(join(source, 'package.json'));
assert.equal(manifest.dependencies['agent-mc-world'], record.version);

await mkdir(target);
const coreRoot = join(target, 'node_modules', 'agent-mc-world');
await mkdir(coreRoot, { recursive: true });
execFileSync('tar', ['-xzf', archive, '--strip-components', '1', '-C', coreRoot]);
const core = await json(join(coreRoot, 'package.json'));
assert.equal(core.name, 'agent-mc-world');
assert.equal(core.version, record.version);
// Only the first-party core is inside the archive. Its ordinary npm dependencies
// are installed once by the host package manager and resolved by both layers.
for (const [name, version] of Object.entries(core.dependencies)) {
  assert.match(version, /^\d+\.\d+\.\d+(?:-[a-z\d.-]+)?$/iu, `Unpinned core dependency: ${name}`);
  assert.equal(manifest.dependencies[name] ?? version, version, `Core dependency disagrees: ${name}`);
}
assert.ok(!Object.keys(core.optionalDependencies ?? {}).length && !Object.keys(core.peerDependencies ?? {}).length,
  'Handle core optional or peer dependencies explicitly in the release manifest.');
manifest.dependencies = { ...core.dependencies, ...manifest.dependencies };
for (const file of manifest.files) await cp(join(source, file), join(target, file), { recursive: true });
await writeFile(join(target, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Staged ${manifest.name}@${manifest.version} with core ${record.version}.`);
