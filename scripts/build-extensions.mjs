/** Build the public API 6 World, with the private API 5 adapter by default. */
import { build, transform } from 'esbuild';
import { cp, mkdir, readFile, readdir, writeFile, rm, mkdtemp } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const publicOnly = process.argv.includes('--public-only');
const walk = async dir => (await Promise.all((await readdir(dir, { withFileTypes: true })).map(e =>
  e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))).flat();
const pack = join(root, 'packages/qiandengji');
const sourceBase = join(root, 'integrations/qiandengji');
const corticoAdapters = (await readdir(sourceBase)).filter(name => /^cortico-[a-z-]+\.ts$/.test(name));
await rm(join(pack, 'dist'), { recursive: true, force: true });
await mkdir(join(pack, 'dist'), { recursive: true });
await cp(join(root, 'LICENSE'), join(pack, 'LICENSE'));
for (const source of await walk(sourceBase)) {
  const name = relative(sourceBase, source).replaceAll('\\', '/');
  if (name.startsWith('dist/') || name.startsWith('node_modules/') || ['index.ts', 'cortico.ts', 'original-task-observer.ts'].includes(name)
    || /(?:^|\/)(?:package\.json|LICENSE)$/.test(name) || ['README.md', 'ENV_PROMPT_NUMEN.md'].includes(name)
    || corticoAdapters.includes(name)) continue;
  if(name.startsWith('data-packs/qiandengji/viewer-items/')&&/\.(?:png|json)$/.test(name)){
    const target=join(pack,'dist',name);await mkdir(dirname(target),{recursive:true});await cp(source,target);continue;
  }
  if(name==='portal/source.json'){
    const target=join(pack,'dist',name);await mkdir(dirname(target),{recursive:true});await cp(source,target);continue;
  }
  if (!/\.(?:ts|mjs|js|md)$/.test(name) || /\.d\.ts$/.test(name)) continue;
  const target = join(pack, 'dist', name.replace(/\.ts$/, '.js'));
  await mkdir(dirname(target), { recursive: true });
  let text = await readFile(source, 'utf8');
  if (name.endsWith('.ts')) {
    text = (await transform(text, { loader: 'ts', format: 'esm', target: 'node22', sourcefile: name })).code;
    text = text.replace(/(['"])([^'"\r\n]*?)\.ts\1/g, '$1$2.js$1');
    text = text.replace(/(from\s*|import\(\s*)(['"])(\.\.?\/[^'"\r\n]+)\2/g, (all, head, quote, spec) => {
      const outside = relative(root, resolve(dirname(source), spec)).replaceAll('\\', '/');
      if (outside.startsWith('integrations/qiandengji/')) return all;
      throw new Error(`Unpublished dependency in ${name}: ${spec}`);
    });
  }
  await writeFile(target, text);
}
const worldFolders = publicOnly ? ['integrations/qiandengji'] : ['adapters/cortico', 'integrations/qiandengji'];
for (const folder of worldFolders) {
  const base = join(root, folder);
  const browserName = folder === 'integrations/qiandengji' ? 'webui' : 'console';
  await rm(join(base, 'dist'), { recursive: true, force: true });
  await mkdir(join(base, 'dist'), { recursive: true });
  await build({ entryPoints: [join(root, 'src/console-client.ts')], outfile: join(base, `dist/${browserName}.js`),
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022' });
  await cp(join(root, 'src/console/style.css'), join(base, `dist/${browserName}.css`));
  await cp(join(root, 'LICENSE'), join(base, 'LICENSE'));
  await writeFile(join(base, 'dist/verify.mjs'), `import {readFile,access} from 'node:fs/promises';
const root=new URL('../',import.meta.url),p=JSON.parse(await readFile(new URL('package.json',root),'utf8'));
if(p.type!=='module'||p.cortico?.kind!=='world'||![5,6].includes(p.cortico.api)||!p.keywords?.includes('cortico-world'))throw Error('Invalid Cortico World manifest');
for(const file of [p.main,p.cortico.webUiClient??p.cortico.consoleClient,p.cortico.webUiStyle??p.cortico.consoleStyle,'LICENSE','README.md',...(p.cortico.api===6?[p.cortico.describe,p.types,...Object.values(p.exports).flatMap(value=>typeof value==='object'&&value.types?[value.types]:[])]:[])])await access(new URL(file,root));
console.log('Cortico World package files verified');
`);
  if (folder === 'adapters/cortico') {
    const adapter = (await transform(await readFile(join(root, 'src/adapters/minecraft.ts'), 'utf8'),
      { loader: 'ts', format: 'esm', target: 'node22' })).code;
    await writeFile(join(base, 'dist/index.js'), adapter + '\nexport default MC;\n');
    await cp(join(base, 'ENV_PROMPT.md'), join(base, 'dist/ENV_PROMPT.md'));
    continue;
  }
  await cp(join(root, 'scripts/verify-installed-webui.mjs'), join(base, 'dist/verify-webui.mjs'));
  const originalObserver = (await transform(await readFile(join(base, 'original-task-observer.ts'), 'utf8'),
    { loader: 'ts', format: 'esm', target: 'node22' })).code;
  await writeFile(join(base, 'dist/original-task-observer.js'), originalObserver);
  await mkdir(join(base, 'dist/world'), { recursive: true });
  let adapter = (await transform(await readFile(join(base, 'cortico.ts'), 'utf8'),
    { loader: 'ts', format: 'esm', target: 'node22' })).code;
  adapter = adapter.replace(/from (['"])\.\/([^'"\r\n]+)\1/g, (_all, _quote, source) =>
    corticoAdapters.includes(source.replace(/\.js$/, '.ts')) ? 'from "./' + source.replace(/\.ts$/, '.js') + '"' : 'from "agent-mc-qiandengji"');
  for (const file of corticoAdapters) {
    const activityAdapter = (await transform(await readFile(join(base, file), 'utf8'),
      { loader: 'ts', format: 'esm', target: 'node22' })).code.replace(/\.\/(cortico-[a-z-]+)\.ts/g, './$1.js')
      .replaceAll('from "./config.ts"', 'from "agent-mc-qiandengji"')
      .replaceAll('from "./server-guide.ts"', 'from "agent-mc-qiandengji"')
      .replaceAll('from "./task-actions.ts"', 'from "agent-mc-qiandengji"')
      .replaceAll('from "./life-loop.ts"', 'from "agent-mc-qiandengji"');
    await writeFile(join(base, 'dist/world/' + file.replace(/\.ts$/, '.js')), activityAdapter.replaceAll('from "./portal-access.ts"', 'from "agent-mc-qiandengji/portal"'));
  }
  await cp(join(base, 'ENV_PROMPT_NUMEN.md'), join(base, 'dist/world/ENV_PROMPT_NUMEN.md'));
  await writeFile(join(base, 'dist/world/cortico.js'), adapter);
  await writeFile(join(base, 'dist/world/index.js'), 'export { MYMC, MYMC as default } from "./cortico.js";\n');
  await writeFile(join(base, 'dist/host-decisions.js'), 'export * from "agent-mc-qiandengji/host-decisions";\n');
  await writeFile(join(base, 'dist/pack.js'), 'export * from "agent-mc-qiandengji/manifest";\n');
}

// Generate the market catalog from real generic, server, Java and Numen tool
// declarations in an empty temporary data directory, never a deployment.
const neutral = await import(pathToFileURL(join(pack, 'dist/neutral.js')).href);
const { describeMymcImplementations } = await import(pathToFileURL(join(pack, 'dist/describe.js')).href);
const { NumenClientWorld } = await import('agent-mc-world/client');
const temporary = await mkdtemp(join(tmpdir(), 'mymc-describe-'));
try {
  const context = cfg => ({ cfg, timezone: 'UTC', botName: 'DescribeOnly', botDir: temporary, dataDir: temporary });
  const generic = new neutral.GenericMymcWorld(context(structuredClone(neutral.WORLD_DEFAULTS)));
  const server = new neutral.MymcWorld(context({ ...structuredClone(neutral.WORLD_DEFAULTS), serverPack: 'qiandengji' }));
  const java = new neutral.JavaMymcWorld(context({ ...structuredClone(neutral.WORLD_DEFAULTS), provider: 'java-client', serverPack: 'qiandengji' }));
  const numenTool = new NumenClientWorld({}).tools()[0];
  const describe = describeMymcImplementations([generic, server, java, { tools: () => [{ ...numenTool, name: 'mymc_numen' }] }]);
  const prompts = [];
  for (const doc of generic.console?.('zh')?.promptDocs ?? []) if (doc.role === 'envPrompt')
    prompts.push({ key: doc.key, title: doc.title, role: doc.role, content: await readFile(doc.path, 'utf8') });
  const base = join(root, 'integrations/qiandengji');
  await writeFile(join(base, 'describe.json'), JSON.stringify({ ...describe, ...(prompts.length ? { prompts } : {}) }, null, 2) + '\n');
  const entry = join(base, 'dist/world/cortico.js');
  await writeFile(entry, (await readFile(entry, 'utf8')) + '\nMYMC.describe = ' + JSON.stringify(describe) + ';\n');
} finally {
  if (dirname(temporary) !== resolve(tmpdir()) || !temporary.split(/[\\/]/).at(-1).startsWith('mymc-describe-')) throw Error('Invalid description temporary path');
  await rm(temporary, { recursive: true, force: true });
}
console.log(publicOnly
  ? 'Built neutral server pack and public API 6 World.'
  : 'Built neutral server pack, public API 6 World and private compatibility adapter.');

// Emit the neutral server contract from its real source graph, without the host adapter.
const configFile = ts.readConfigFile(join(root, 'tsconfig.json'), ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, root);
const declarationDir = join(pack, 'dist/types');
const program = ts.createProgram({ rootNames: [join(sourceBase, 'neutral.ts'), join(sourceBase, 'engine/index.ts'), join(sourceBase, 'host/index.ts'),
  join(sourceBase, 'data-packs/qiandengji/manifest.ts')], options: { ...parsed.options, noEmit: false,
    declaration: true, emitDeclarationOnly: true, rootDir: root, outDir: declarationDir } });
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) throw new Error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
  getCurrentDirectory: () => root, getCanonicalFileName: name => name, getNewLine: () => '\n' }));
if (program.emit().emitSkipped) throw new Error('Neutral declaration emit was skipped');
// The pinned native ESM client has a hand-authored declaration which TypeScript
// resolves but does not emit. Keep it beside the emitted importing declarations.
await cp(join(sourceBase, 'engine/maid-port.d.mts'), join(declarationDir, 'integrations/qiandengji/engine/maid-port.d.mts'));
for (const file of await walk(declarationDir)) {
  const text = await readFile(file, 'utf8');
  if (/from\s+['"]cortico\//.test(text)) throw new Error('Host import in neutral declaration: ' + file);
}
const declaration = (await readFile(join(sourceBase, 'public-contract.d.ts'), 'utf8'))
  .replace("from './config.ts'", "from 'agent-mc-qiandengji'");
await writeFile(join(sourceBase, 'dist/world/index.d.ts'), declaration);
await writeFile(join(sourceBase, 'dist/host-decisions.d.ts'), 'export * from "agent-mc-qiandengji/host-decisions";\n');
await writeFile(join(sourceBase, 'dist/pack.d.ts'), 'export * from "agent-mc-qiandengji/manifest";\n');

const observerProgram = ts.createProgram({ rootNames: [join(sourceBase, 'original-task-observer.ts')], options: {
  ...parsed.options, noEmit: false, declaration: true, emitDeclarationOnly: true, rootDir: sourceBase, outDir: join(sourceBase, 'dist'),
} });
const observerDiagnostics = ts.getPreEmitDiagnostics(observerProgram);
if (observerDiagnostics.length) throw new Error(ts.formatDiagnosticsWithColorAndContext(observerDiagnostics, {
  getCurrentDirectory: () => root, getCanonicalFileName: name => name, getNewLine: () => '\n',
}));
if (observerProgram.emit().emitSkipped) throw new Error('Original-body observer declaration emit was skipped');

await cp(join(sourceBase, 'presentation.d.mts'), join(pack, 'dist/presentation.d.mts'));
