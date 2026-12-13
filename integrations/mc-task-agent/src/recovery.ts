import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RecoveryLoop, harnessRecoveryTrainer, harness2CognitionBrief, parseHarness2ModelReply,
  type RecoveryReceipt, type RecoveryDelivery } from 'agent-mc-world/learning';
import type { MinecraftClientOptions } from 'agent-mc-world/client';
import type { MinecraftScope } from './scope.ts';

interface Settings {
  practice:NonNullable<MinecraftClientOptions['practice']>;
  cognition:NonNullable<MinecraftClientOptions['cognition']>;
  botDir:string; dataDir:string; agent:string;
  log:(message:string)=>void;
}
export function createRecovery(settings:Settings) {
  const {botDir,dataDir,practice,cognition,agent,log}=settings;
  const cfg=JSON.parse(readFileSync(join(botDir,'runtime','mc-harness2.json'),'utf8').replace(/^\uFEFF/,''));
  if (cfg.enabled!==true || cfg.autoRecovery!==true) return;
  let loop:RecoveryLoop|undefined,identity='';
  const reset=()=>{loop?.close();loop=undefined;identity='';};
  const trainer=harnessRecoveryTrainer({directory:join(dataDir,'harness2','recoveries'),worker:practice.worker,
    model:{id:'host-cognition-recovery-v1',async generate(request,signal){
      const select=request.stage.startsWith('select.'),reflect=request.stage.startsWith('experience.');
      const instruction=select||reflect ? harness2CognitionBrief(request)
        : 'Return only JSON {"order":["probe-id","other-probe-id"]}. Choose an ordered list of allowed probes in params.json. No files wrapper, JS, prose or markdown. Do not include repeat. Preserve a fallback for missing evidence. This outer format overrides the mission file-edit format.\n'+JSON.stringify(request);
      const answer=await cognition({brief:instruction,tools:[],hint:{rounds:1}},signal);
      signal.throwIfAborted();
      if ('error' in answer) throw Error('Recovery cognition unavailable');
      if(select||reflect)return parseHarness2ModelReply(answer.text);
      const parsed=JSON.parse(answer.text.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));
      if(!Array.isArray(parsed?.order)||parsed.order.length>5||!parsed.order.every((v:unknown)=>typeof v==='string'&&/^[a-z-]{1,24}$/.test(v)))
        throw Error('Bad recovery proposal');
      return {files:{'skills/minecraft-method/scripts/params.json':JSON.stringify({order:parsed.order})}};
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
