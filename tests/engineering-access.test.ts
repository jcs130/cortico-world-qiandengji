import { describe,expect,it } from 'vitest';
import { Housing, MARKET_CHANNEL } from '../integrations/qiandengji/engine/housing.ts';
import type { SkillCall } from 'agent-mc-world/extension';

const now=1700000000000;
const viewer={ownerUuid:'aaaaaaaa-0000-4444-aaaa-aaaaaaaaaaaa',worldKey:'minecraft:custom',revision:1,connection:1};
const signal={schemaVersion:1,type:'MC_MARKET_DETAIL',sessionId:'bbbbbbbb-0000-4000-bbbb-bbbbbbbbbbbb',sequence:1,observedAt:now};
const stage={index:1,site:'demo',siteState:'reserved_self',area:{worldKey:viewer.worldKey,
  min:'-10,64,5',max:'-4,70,11',materials:['PISTON'],components:{REDSTONE_WIRE:8}}};
const detail={...signal,id:'tm_demo',stepCount:1,currentStep:1,subjectUuid:viewer.ownerUuid,scope:'project',
  construction:{acceptState:'in_progress',role:'contractor',runId:'run-12'},steps:[stage]};
const b:SkillCall={skill:'build',on:[{at:[-10,63,5],face:'up'}],material:'piston'};
function admit(h:Housing,steps:SkillCall[]=[b],v=viewer,t=now,chest?:unknown){
  return h.admit(steps,v,()=>undefined,t,chest);
}
function read(h:Housing,d:unknown=detail,channel=MARKET_CHANNEL){
  h.engineering.observe(channel,Buffer.from(JSON.stringify(d)),viewer,now);
}
describe('contractor-only site access',()=>{
  it('checks all placement destinations, never grants a residence or project chest',()=>{
    const h=new Housing();
    expect(admit(h)).toContain('guild market');
    read(h);
    expect(admit(h)).toBeNull();
    expect(admit(h,[b,{...b,material:'redstone'}])).toBeNull();
    expect(admit(h,[b,{...b,on:[{at:[-4,68,10],face:'east'}]}])).toBeTruthy();
    expect(admit(h,[{...b,material:'stone'}])).toBeTruthy();
    expect(admit(h,[{...b,material:'torch'}])).toBeTruthy();
    expect(h.engineering.brief(viewer,now)).toContain('redstone_wire×8');
    expect(admit(h,[{skill:'build',material:'piston',anchors:[[-4,65,8]],shape:'box'}])).toBeTruthy();
    expect(admit(h,[{skill:'build',blueprint:'cabin'}])).toBeTruthy();
    expect(admit(h,[b],viewer,now,[-4,65,7])).toBeTruthy();
    expect(h.grade(viewer,now)).toBeUndefined();
    expect(h.engineering.brief(viewer,now)).toContain('tm_demo');
    expect(admit(h,[b],viewer,now+90000)).toBeTruthy();
    for(const change of [{worldKey:'minecraft:overworld'},{connection:2},{revision:3},{ownerUuid:signal.sessionId}])
      expect(admit(h,[b],{...viewer,...change})).toBeTruthy();
  });
  it('denies public text, wrong subject, another phase, stale snapshots and a revoked reservation',()=>{
    const h=new Housing();
    h.observe('MC_MARKET_DETAIL '+JSON.stringify(detail),viewer,now);
    read(h,detail,'mcagent:chat');
    expect(admit(h)).toBeTruthy();
    for(const change of [{subjectUuid:signal.sessionId},{construction:{...detail.construction,runId:''}},
      {currentStep:2},{steps:[{...stage,siteState:'available'}]},{observedAt:now-31000},
      {steps:[{...stage,area:{...stage.area,worldKey:'minecraft:another'}}]}]){
      h.clear();read(h,{...detail,...change});expect(admit(h)).toBeTruthy();
    }
    h.clear();read(h);expect(admit(h)).toBeNull();
    read(h,{...signal,type:'MC_MARKET_ACTION',sequence:2,task:detail.id,stage:1,progress:0,target:1,stepToken:'run-12:0'});
    expect(admit(h)).toBeNull();
    read(h,{...signal,type:'MC_MARKET_ACTION',sequence:3,task:detail.id,stage:1,progress:0,target:1,stepToken:'old:0'});
    expect(admit(h)).toBeTruthy();
    read(h,{...detail,sequence:4});
    expect(admit(h)).toBeNull();
    read(h,{...signal,type:'MC_MARKET_VERIFY',sequence:5});
    read(h);
    expect(admit(h)).toBeTruthy();
    read(h,{...detail,sequence:6});
    expect(admit(h)).toBeNull();
    h.clear();expect(admit(h)).toBeTruthy();
  });
});
