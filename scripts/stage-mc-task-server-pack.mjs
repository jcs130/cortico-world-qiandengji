import { createRequire } from 'node:module';
import { access, cp, mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const world = join(root, 'integrations', 'mc-task-agent');
const pack = resolve(process.argv[2] ?? join(root, 'packages', 'qiandengji'));
const output = join(world, 'dist', 'qiandengji');
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const manifest = await json(join(world, 'package.json'));
const neutral = await json(join(pack, 'package.json'));
const version = manifest.dependencies['agent-mc-world'];
const core = createRequire(join(pack, 'package.json'))('agent-mc-world/package.json');
if (neutral.name !== 'agent-mc-qiandengji' || core.version !== version) {
  throw Error(`Build the neutral Qiandengji pack with the declared core ${version} before staging it.`);
}

for (const file of ['neutral.js', 'types/integrations/qiandengji/neutral.d.ts', 'data-packs/qiandengji/manifest.js']) {
  await access(join(pack, 'dist', file));
}
await mkdir(join(world, 'dist'), { recursive: true });
await mkdir(output);
await cp(join(pack, 'dist'), output, {
  recursive: true,
  filter: file => !/\.(?:spec|test)\.(?:[cm]?[jt]s)$/u.test(file),
});
await cp(join(pack, 'LICENSE'), join(output, 'LICENSE'));
console.log(`Staged ${neutral.name} ${neutral.version} for agent-mc-world ${version}.`);
