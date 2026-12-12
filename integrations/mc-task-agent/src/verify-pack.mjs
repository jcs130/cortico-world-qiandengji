import assert from 'node:assert/strict';
import { access, lstat, readFile } from 'node:fs/promises';

const pkg = new URL('../', import.meta.url);
const json = async name => JSON.parse(await readFile(new URL(name, pkg), 'utf8'));
const manifest = await json('package.json');
const directory = await lstat(new URL('node_modules/agent-mc-world/', pkg));
assert.ok(directory.isDirectory() && !directory.isSymbolicLink(), 'Stage a physical copy of the pinned core before packing.');
const core = await json('node_modules/agent-mc-world/package.json');
assert.equal(core.name, 'agent-mc-world');
assert.equal(core.version, manifest.dependencies['agent-mc-world']);
// A physical bundled core does not cause pnpm to install its transitive dependencies.
for (const [name, version] of Object.entries(core.dependencies ?? {})) {
  assert.equal(manifest.dependencies[name], version,
    'Missing or inconsistent runtime dependency ' + name + '. Use scripts/stage-mc-task-release.mjs before packing.');
}
await access(new URL('dist/qiandengji/neutral.js', pkg));
await access(new URL('dist/qiandengji/LICENSE', pkg));
