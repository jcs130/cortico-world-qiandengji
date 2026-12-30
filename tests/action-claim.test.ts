import { expect, it } from 'vitest';
import { QiandengjiEngine } from '../integrations/qiandengji/engine/world.ts';
import { RpgProgress } from '../integrations/qiandengji/engine/rpg-progress.ts';

const owner='00000000-0000-4000-8000-000000000011', world='test:sky';
const status='/mycli guild status', claim='/mycli guild claim';
const base={schemaVersion:1,task:'test_peak',progress:0,target:1,command:status,nextCommand:status};
const report={...base,type:'MC_MARKET_STATUS',phase:'explore_mountain',remaining:1};
const denied={...base,type:'MC_MARKET_CHECK',phase:'perform_action',reason:'action_progress_incomplete',ready:false};
const ready={...base,type:'MC_MARKET_CHECK',phase:'ready_to_submit',reason:'ready',ready:true,progress:1,command:claim};
function fixture(){
  const r=new RpgProgress();
  r.bind(world);
  const now=Date.now(), see=(data:object|string,offset=0)=>r.observe(typeof data==='string'?data:JSON.stringify(data),'Test',owner,now+offset);
  const w=Object.assign(Object.create(QiandengjiEngine.prototype),{
    housingViewer:()=>({ownerUuid:owner,worldKey:world}),rpgProgress:r,
    circuitAdmission:()=>null,checkStore:()=>null,
  });
  return {r,see,now,admit:(s=claim)=>w.extensionCommandAdmission(s)};
}
it('honors a direct personal action check before journal refresh without consuming a claim or blocking reads',()=>{
  const {see,admit}=fixture();
  see(report);
  expect(admit(status)).toBeFalsy();
  expect(admit(claim+' --json')).toContain('0/1');
  expect(admit()).toContain('山脊');
  see(denied);
  see({schemaVersion:1,type:'MC_MARKET_VERIFY',reason:'verification_throttled',command:status});
  expect(admit()).toContain('0/1');
  see(ready);
  expect(admit()).toBeFalsy();
});
it('does not turn a negative into a persistent cooldown, a goal or a success receipt',()=>{
  const {r,now,see}=fixture();
  see(denied);
  const check=(t:number)=>r.guildClaimHold(owner,world,now+t);
  expect(check(9000)).toContain('0/1');
  expect(check(15001)).toBeFalsy();
  expect(check(-1)).toBeFalsy();
  expect(r.guildClaimHold('other',world,now)).toBeFalsy();
  expect(r.guildClaimHold(owner,'elsewhere',now)).toBeFalsy();
  expect(r.contractIdentity({text:'委托「测试」',target:'test_peak'},now)).toBeUndefined();
  r.bind('other'); r.bind(world);
  expect(check(0)).toBeFalsy();
});
it.each(['当前没有在办的委托。','已接公会委托：测试。','阶段已交付，继续：测试',
  '正在进行：第二段 2/2 [1/1]；可交付领取',
  {...report,progress:1,remaining:0},{...report,phase:'supply',task:'another'},ready])(
  'drops the old hold on a replacement, stage change or readiness (%#)',next=>{
    const {admit,see}=fixture();
    see(denied);
    expect(admit()).toContain('0/1');
    see(next);
    expect(admit()).toBeFalsy();
  });
it('keeps an action refusal on an incomplete chain label or an unrelated ready echo',()=>{
  const {r,see,admit}=fixture();
  see(report);
  see('正在进行：第二段 2/2 [0/1]');
  see({...ready,worldKey:'other'});
  see({...ready,subjectUuid:'other'});
  see(ready,-1000);
  expect(admit()).toContain('0/1');
  r.reset();
  r.bind(world);
  expect(admit()).toBeFalsy();
});
it.each([{schemaVersion:2},{subjectUuid:'other'},{scope:'party'},{worldKey:'other'},{runId:'wrong'},
  {progress:-1},{progress:1},{target:0},{ready:true},{phase:'occupied'},{command:claim},{reason:'not_at_site'}])(
  'does not throttle unrelated checks, unsupported identities or malformed progress (%#)',patch=>{
    const {admit,see}=fixture();
    see({...denied,...patch});
    expect(admit()).toBeFalsy();
  });
