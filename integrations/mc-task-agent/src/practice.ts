import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MinecraftClientOptions } from 'agent-mc-world/client';
import { harness2WorkerPath } from 'agent-mc-world/decisions';
import { HARNESS2_PRACTICE_TOOL, createPhysicsMethodPractice, createResourceMethodPractice,
  resourcePracticeCapability, harness2CognitionBrief, parseHarness2ModelReply, RESOURCE_PRACTICE_ID } from 'agent-mc-world/learning';

// Use the SDK contract, but only advertise ports that this client actually supplies.
const schema = structuredClone(HARNESS2_PRACTICE_TOOL.parameters) as { properties: Record<string, any> };
delete schema.properties.caseIds;
schema.properties.op.enum = schema.properties.op.enum.filter((op: string) => !['stage','cases'].includes(op));
schema.properties.k.maximum = 1;
schema.properties.environment = { type:'string', enum:[RESOURCE_PRACTICE_ID] };
export const practiceTool = {
  name: 'mc_practice', tags: ['read','write'] as const,
  description: 'Harness² 后台改进已存的 mc_script 方法。重复失败先 help；start 需新 id、methodId、精确 revision、纯游戏 task。只支持平地走位或 environment=resource-acquisition 原木拾取/采集。等终态再 result，留出通过才可另存候选，真实净变化验收后再采用。禁止发聊天或私密信息。',
  parameters: { ...schema, type: 'object' as const },
};

type Practice = NonNullable<MinecraftClientOptions['practice']>;
type Cognition = NonNullable<MinecraftClientOptions['cognition']>;

/** Optional operator configuration outside the Agent workspace. No CLI, path or model from tool arguments. */
export function practiceOptions(botDir: string, dataDir: string, cognition: Cognition | undefined,
  settled: Practice['settled']): Practice | undefined {
  const file = join(botDir, 'runtime', 'mc-harness2.json');
  if (!cognition || !existsSync(file)) return;
  const cfg = JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/, ''));
  if (cfg?.enabled !== true) return;
  if (typeof cfg.python !== 'string' || !/^\/[\w./-]+\/bin\/python(?:3(?:\.\d+)?)?$/.test(cfg.python)
    || typeof cfg.workspace !== 'string' || !/^\/[\w./-]+$/.test(cfg.workspace)
    || [cfg.python,cfg.workspace].some(p=>p.split('/').includes('..'))) throw Error('Expected absolute Linux practice paths');
  const isWSL = process.platform === 'win32';
  if (isWSL && (typeof cfg.distro !== 'string' || !/^[A-Za-z0-9][\w.-]*$/.test(cfg.distro))) throw Error('Set the WSL distribution name');
  const packaged = harness2WorkerPath();
  if (!existsSync(packaged)) throw Error('Missing packaged practice bridge');
  const key = createHash('sha256').update(dataDir).digest('hex').slice(0,24);
  const worker = { command: isWSL ? 'wsl.exe' : cfg.python,
    args: isWSL ? ['-d',cfg.distro,'--exec',cfg.python] : [],
    script: isWSL ? packaged.replace(/^([a-z]):/i, (_,drive:string)=>'/mnt/'+drive.toLowerCase()).replaceAll('\\','/') : packaged,
    workspace: cfg.workspace+'/'+key };
  const directory=join(dataDir,'harness2');
  const binding = { instanceId:'practice-'+key, realm:'isolated-'+key, account:'practice',agent:'practice',isolated:true as const };
  const physics=createPhysicsMethodPractice({directory:join(directory,'motion'),binding,seeds:[1,2]});
  return { worker, directory:join(directory,'jobs'), practice:physics.executor, fixtures:physics.fixtures,
    capability:'Isolated flat ground physics only. No server effects, inventory, combat, oxygen or terrain hazards.',
    environments:{[RESOURCE_PRACTICE_ID]:{capability:resourcePracticeCapability(),prepare:()=>createResourceMethodPractice({
      directory:join(directory,'resources'),binding:{...binding,instanceId:'resources-'+key}})}},
    model:{id:'host-cognition',async generate(request,signal){
      signal.throwIfAborted();
      const brief='Strict JSON only. Return the JS body on ONE line with semicolon separators. Use single quotes within JS. Escape JSON strings. '
        + harness2CognitionBrief(request);
      const reply=await cognition({brief,tools:[],hint:{rounds:1}},signal);
      signal.throwIfAborted();
      if ('error' in reply) throw Error('Practice cognition unavailable');
      return parseHarness2ModelReply(reply.text);
    }},
    budget:{modelCalls:6,trials:8,wallMs:240000,trialMs:10000,contextBytes:400000},settled };
}
