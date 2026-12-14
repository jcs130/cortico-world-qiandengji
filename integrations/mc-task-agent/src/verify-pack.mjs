import assert from 'node:assert/strict';
import { access, lstat, readFile } from 'node:fs/promises';

const pkg = new URL('../', import.meta.url);
const json = async name => JSON.parse(await readFile(new URL(name, pkg), 'utf8'));
const manifest = await json('package.json');
const directory = await lstat(new URL('node_modules/agent-mc-world', pkg));
assert.ok(directory.isDirectory() && !directory.isSymbolicLink(), 'Stage a physical copy of the pinned core before packing.');
const core = await json('node_modules/agent-mc-world/package.json');
assert.equal(core.name, 'agent-mc-world');
assert.equal(core.version, manifest.dependencies['agent-mc-world']);
assert.ok(manifest.bundledDependencies?.includes(core.name), 'The staged SDK must ship inside the World archive.');
for (const name of ['src', 'dist/qiandengji', manifest.cortico.describe]) {
  assert.ok(manifest.files.includes(name), 'Missing runtime package entry ' + name);
}
for (const name of ['src/index.ts', 'src/host-body.ts', 'src/ENV_PROMPT.md', 'src/BODY_ENV_PROMPT.md']) {
  const file = await lstat(new URL(name, pkg));
  assert.ok(file.isFile() && file.size > 0, 'Missing or linked World source ' + name);
}
for (const kind of ['default', 'types']) {
  const target = core.exports?.['./client']?.[kind];
  assert.match(target ?? '', /^\.\/dist\//, 'Expected a built public SDK client export for ' + kind);
  await access(new URL(target, new URL('node_modules/agent-mc-world/', pkg)));
}
const description = await json(manifest.cortico.describe);
const prompt = description.prompts.find(p => p.key === 'worlds.mc-task-agent.envPrompt' && p.role === 'envPrompt');
const genericPrompt = await readFile(new URL('src/ENV_PROMPT.md', pkg), 'utf8');
assert.equal(prompt?.content?.replaceAll('\r\n', '\n'), genericPrompt.replaceAll('\r\n', '\n'),
  'The public description must match the default World environment prompt.');
// A physical bundled core does not cause pnpm to install its transitive dependencies.
for (const [name, version] of Object.entries(core.dependencies ?? {})) {
  assert.equal(manifest.dependencies[name], version,
    'Missing or inconsistent runtime dependency ' + name + '. Use scripts/stage-mc-task-release.mjs before packing.');
}
await access(new URL('dist/qiandengji/neutral.js', pkg));
await access(new URL('dist/qiandengji/LICENSE', pkg));
