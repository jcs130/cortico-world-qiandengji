import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RecoveryLoop, harnessRecoveryTrainer, harness2CognitionBrief, parseHarness2ModelReply,
  type RecoveryReceipt, type RecoveryDelivery } from 'agent-mc-world/learning';
import type { MinecraftClientOptions } from 'agent-mc-world/client';
import type { MinecraftScope } from './scope.ts';

const paramsPath='skills/minecraft-method/scripts/params.json';
function single(value:unknown,key:string):unknown {
  if(!value || typeof value!=='object' || Array.isArray(value) ||
    Object.keys(value).length!==1 || !Object.hasOwn(value,key))throw Error('Unexpected recovery envelope');
  return (value as Record<string,unknown>)[key];
}

/** Accept only complete replies: the host order, or a native, params-only Harness² file update.
 * No prose extraction, partial JSON repair, code, paths chosen by the model or extra inference. */
export function parseRecoveryOrder(text:string):string[] {
  if(Buffer.byteLength(text)>40000)throw Error('Recovery answer over budget');
  const fenced=/^\s*\x60{3}(?:json)?\s*\n([\s\S]*?)\n\x60{3}\s*$/i.exec(text);
  let parsed=JSON.parse(fenced?fenced[1]:text);
  if(parsed && Object.hasOwn(parsed,'files')){
    const params=single(single(parsed,'files'),paramsPath);
    if(typeof params!=='string')throw Error('Expected full params file text');
    parsed=JSON.parse(params);
  }
  const order=single(parsed,'order');
  if(!Array.isArray(order)||order.length===0||order.length>5||new Set(order).size!==order.length||
    !order.every(v=>typeof v==='string'&&v!=='repeat'&&/^[a-z-]{1,24}$/.test(v)))
    throw Error('Bad recovery proposal');
  return order;
}

interface Settings {
  practice:NonNullable<MinecraftClientOptions['practice']>;
  cognition:NonNullable<MinecraftClientOptions['cognition']>;
  botDir:string; dataDir:string; agent:string;
  log:(message:string)=>void;
}
/** Re-state this job's closed set at the answer boundary. The full manual also
 * describes other probes. Core still enforces the actual allowed set and scores. */
export function recoveryChoices(mission:string):string[] {
  const groups=[...mission.matchAll(/Allowed probes \(unordered\): ([a-z-]+(?:, [a-z-]+)*)\./g)].map(m=>m[1]);
  const values=groups[0]?.split(', ')??[];
  if(values.length>5 || new Set(values).size!==values.length || groups.some(g=>g!==groups[0]))return [];
  return values;
}

export function createRecovery(settings:Settings) {
  const {botDir,dataDir,practice,cognition,agent,log}=settings;
  const cfg=JSON.parse(readFileSync(join(botDir,'runtime','mc-harness2.json'),'utf8').replace(/^\uFEFF/,''));
  if (cfg.enabled!==true || cfg.autoRecovery!==true) return;
  let loop:RecoveryLoop|undefined,identity='';
  const reset=()=>{loop?.close();loop=undefined;identity='';};
  const trainer=harnessRecoveryTrainer({directory:join(dataDir,'harness2','recoveries'),worker:practice.worker,
    model:{id:'host-cognition-recovery-v2',async generate(request,signal){
      const envelope=JSON.stringify(request);
      const allowed=recoveryChoices(envelope);
      const select=request.stage.startsWith('select.'),reflect=request.stage.startsWith('experience.');
      const instruction=select||reflect ? harness2CognitionBrief(request)+'\n按首行的输出契约，直接返回一个 JSON 对象，无额外文字。'
        : 'Return only JSON {"order":["probe-id","other-probe-id"]}. Choose an ordered list of allowed probes in params.json. No files wrapper, JS, prose or markdown. Do not include repeat. Preserve a fallback for missing evidence. This outer format overrides the mission file-edit format.\n'+envelope
        +'\n本轮只交付 params.json 的内容。只含 order 字段，值为上述 Allowed probes 中不重复的英文 ID 数组。保留备用项。第一个字符是 {，最后一个是 }。'
        +(allowed.length?'\n唯一允许的 ID 集合（无序）'+JSON.stringify(allowed)+'。按优先级排序，最多 '+allowed.length+' 项，其余说明中出现的任何其他 ID 都禁止输出。':'');
      const answer=await cognition({brief:instruction,tools:[],hint:{rounds:1}},signal);
      signal.throwIfAborted();
      if ('error' in answer) throw Error('Recovery cognition unavailable');
      if(select||reflect)return parseHarness2ModelReply(answer.text);
      const order=parseRecoveryOrder(answer.text);
      if(allowed.length && order.some(id=>!allowed.includes(id)))throw Error('Recovery order outside mission');
      return {files:{[paramsPath]:JSON.stringify({order})}};
    }}});
  return {reset,observe(scope:MinecraftScope,receipt:unknown):RecoveryDelivery|undefined {
    if(!scope.world||!scope.scope){reset();return;}
    const key=JSON.stringify([scope.scope,scope.realm,scope.world]);
    if(key!==identity){
      reset();
      loop=new RecoveryLoop({directory:join(dataDir,'harness2','field'),scope:{
        server:JSON.stringify([scope.scope,scope.realm]),agent,world:scope.world},
        train:trainer,adopt:({method})=>cfg.adoptRecovery===true && method.wins>=2 && !method.losses,
        notify:e=>{if(e.event!=='observed')log('Harness² recovery '+e.kind+' '+e.event+' '+e.job);}});
      identity=key;
    }
    return loop!.observe(receipt as RecoveryReceipt);
  }};
}
