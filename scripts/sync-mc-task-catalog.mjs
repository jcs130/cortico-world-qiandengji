// Run in the staged source tree with Node --experimental-strip-types after
// pinning the SDK, before the independent catalog parity and package tests.
import { readFile, writeFile } from 'node:fs/promises';
import definition from '../integrations/mc-task-agent/src/index.ts';

const path = new URL('../integrations/mc-task-agent/describe.json', import.meta.url);
const previous = await readFile(path, 'utf8');
const { tools, events } = definition.describe;
if (!tools?.length || !events?.length || tools.some(tool => tool.name === 'mc_body')) {
  throw Error('Expected the default offline tool catalog without an attached body');
}
const next = JSON.stringify({ ...JSON.parse(previous), tools, events }, null, 2) + '\n';
if (previous.replaceAll('\r\n', '\n') !== next) await writeFile(path, next);
