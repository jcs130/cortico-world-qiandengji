import { describe,expect,it } from 'vitest';
import {attemptScope} from '../integrations/qiandengji/engine/rpg-progress.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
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
  it('diagnoses the exact rejected step against the stage material list without granting or changing it',()=>{
    const h=new Housing();
    const project={...detail,steps:[{...stage,area:{...stage.area,materials:['PISTON','STONE_BRICKS']}}]};
    read(h,project);
    const wrong:SkillCall={skill:'build',material:'stone_brick',anchors:[[-5,65,6],[-4,65,6]]};
    const steps=[{...b,material:'redstone'},wrong,b];
    const orig=structuredClone(steps);
    const msg=admit(h,steps);
    expect(msg).toContain('第 2 步');
    expect(msg).toContain('stone_brick 不在');
    expect(msg).toContain('material:"stone_bricks"');
    expect(msg).toContain('整批未执行');
    expect(msg).not.toContain('housing.status');
    expect(steps).toEqual(orig);
    expect(admit(h,[{...wrong,material:'minecraft:stone_bricks'}])).toBeNull();
    expect(admit(h,[{...wrong,material:'gold_block'}])).not.toContain('material:"');
    expect(admit(h,[{...wrong,anchors:[[-8,65,12]]}])).toContain('越界');
    expect(admit(h,[wrong],viewer,now+90_000)).toContain('guild market tm_demo');
    expect(admit(h,[wrong],{...viewer,revision:2})).not.toContain('stone_bricks');
    expect(admit(h,[wrong],viewer,now+600_000)).not.toContain('stone_bricks');
  });
  it('distinguishes residential and active project evidence without using either as a universal permission',()=>{
    const h=new Housing();
    const args={action:'remember',summary:'工地地权不在授权范围',content:
      'housing.status 显示本人地块只到 [4,68,5]，工地坐标 (-10,64,5)~(-4,70,11) 不在授权范围。'};
    const claims=(extra={},time=now,v=viewer)=>h.engineering.homeConflict({...args,...extra},v,time);
    expect(h.engineering.homeContext(viewer,now)).toBeUndefined();
    expect(claims()).toBeNull();
    read(h);
    expect(h.engineering.homeContext(viewer,now)).toContain('本人承包');
    expect(claims()).toContain('独立');
    expect(claims({action:'revise'})).toContain('tm_demo');
    expect(claims({action:'search'})).toBeNull();
    expect(claims({content:'housing.status 列出的工地坐标 (-10,64,5)~(-4,70,111) 不在授权范围。'})).toBeNull();
    expect(claims({content:'住宅与工地分开，住宅界外不能推断 tm_demo 工地没有授权。'})).toBeNull();
    expect(claims({content:'housing.status 只查住宅。tm_demo 的工地服务端明确拒绝放置。'})).toBeNull();
    expect(claims({},now+90_000)).toBeNull();
    expect(h.engineering.homeContext(viewer,now+90_000)).toContain('刷新');
    expect(h.engineering.homeContext(viewer,now+600_000)).toBeUndefined();
    for (const change of [{ownerUuid:signal.sessionId},{worldKey:'minecraft:other'},{connection:2},{revision:2}]) {
      expect(claims({},now,{...viewer,...change})).toBeNull();
      expect(h.engineering.homeContext({...viewer,...change},now)).toBeUndefined();
    }
  });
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

describe('bounded engineering reads and private circuit checks',()=>{
  const verify='/mycli guild verify';
  const result={...signal,sequence:2,type:'MC_MARKET_CHECK',task:detail.id,step:1,
    ready:false,reason:'signal_not_observed',evidence:{site:'demo',signalOutputsVerified:3,signalOutputsRequired:4}};
  const circuit={...detail,steps:[{...stage,area:{...stage.area,materials:['STONE_BUTTON','PISTON','REDSTONE_LAMP'],
    outputs:[{at:'-5,65,7',material:'PISTON'},{at:'-4,65,7',material:'REDSTONE_LAMP'}]}}]};
  const failed={...result,evidence:{site:'demo',signalOutputsVerified:1,signalOutputsRequired:2}};
  it('does not let a premature claim erase pending or failed verification; releases after success',()=>{
    const h=new Housing(),e=h.engineering,claim='/mycli guild claim';
    read(h,circuit);
    expect(e.verificationIssue(claim,viewer,now)).toBeUndefined();
    e.submitted(verify,now);
    expect(e.verificationIssue(claim,viewer,now+100)).toContain('尚未收到');
    expect(e.verificationIssue(claim,viewer,now+12_000)).toBeUndefined();
    read(h,failed);
    expect(e.verificationIssue(claim,viewer,now+1)).toContain('1/2');
    expect(e.verificationIssue(claim,viewer,now+60_000)).toBeTruthy();
    expect(e.verificationIssue(claim,{...viewer,connection:2},now+1)).toBeUndefined();
    expect(e.verificationIssue(claim+' another',viewer,now+1)).toBeUndefined();
    read(h,{...failed,sequence:3,ready:true,reason:'verified'});
    expect(e.verificationIssue(claim,viewer,now+3)).toBeUndefined();
    expect(e.recovery(viewer,now+3)).toBeUndefined();
  });
  it('checks fractional feet at both inclusive site limits on every axis',()=>{
    const h=new Housing(),e=h.engineering;
    read(h,circuit);
    const gate=(feet:[number,number,number])=>e.verificationIssue(verify+' --json',{...viewer,at:[-7,65,9],feet},now);
    expect(gate([-22,52,-7])).toBeUndefined();
    expect(gate([9,84,24])).toBeUndefined();
    for(let i=0;i<3;i++){
      const lo:[number,number,number]=[-22,52,-7],hi:[number,number,number]=[9,84,24];
      lo[i]!-=0.01;
      hi[i]!+=0.01;
      expect(gate(lo)).toContain('过远');
      expect(gate(hi)).toContain('过远');
    }
    expect(gate([-5,81,40])).toContain('未发验收');
  });
  it('retains only a previous negative result on a correlated sparse out-of-range reply',()=>{
    for(const mode of ['same','other-run','other-owner','unsolicited','late']){
      const h=new Housing(),e=h.engineering;
      read(h,circuit);read(h,failed);
      if(mode!=='unsolicited')e.submitted(verify,now,viewer);
      const t=mode==='late'?now+12_000:now+2;
      const away={...result,sequence:3,observedAt:t,reason:'not_at_site',evidence:{},
        ...(mode==='other-run'?{runId:'another'}:mode==='other-owner'?{subjectUuid:signal.sessionId}:{})};
      e.observe(MARKET_CHANNEL,Buffer.from(JSON.stringify(away)),viewer,t);
      expect(e.current(viewer,t)).toBeUndefined();
      const held=e.verificationIssue(verify,viewer,t+1);
      if(mode==='same')expect(held).toContain('未重复验收');
      else expect(held).toBeUndefined();
    }
  });
  it('avoids remote verification of the active circuit only; accepts arrival and expires stale scope',()=>{
    const h=new Housing(),e=h.engineering;
    const far={...viewer,at:[-7,65,82] as const},near={...viewer,at:[-8,65,13] as const};
    read(h,circuit);
    expect(e.verificationIssue(verify,far,now)).toContain('未发验收');
    expect(e.verificationIssue(verify,near,now)).toBeUndefined();
    expect(e.verificationIssue(verify,{...far,worldKey:'elsewhere'},now)).toBeUndefined();
    expect(e.verificationIssue(verify,far,now+90_000)).toBeUndefined();
    read(h,failed);
    expect(e.verificationIssue(verify,far,now+61_000)).toContain('过远');
    expect(e.verificationIssue(verify,near,now+61_000)).toBeTruthy();
    expect(e.verificationIssue(verify,far,now+180_000)).toBeTruthy();
    const other=new Housing();read(other);
    expect(other.engineering.verificationIssue(verify,far,now)).toBeUndefined();
  });
  const press=(x:number)=>({skill:'use',outcome:'ok',observedEffect:{at:[x,65,8] as const,before:{target:{name:'stone_button'}},changed:{target:true}}});
  it('distinguishes a pending check from a settled one and stops retrying the identical input',()=>{
    const h=new Housing(),e=h.engineering;
    read(h,circuit); e.changed([press(-5)],viewer,now);e.submitted(verify,now);
    expect(e.verificationIssue(verify,viewer,now+200)).toContain('已发起');
    expect(e.verificationIssue(verify,viewer,now+12000)).toBeUndefined();
    read(h,failed);
    expect(e.recovery(viewer,now)).toContain('没有待回执');
    e.changed([press(-5)],viewer,now+1);
    expect(e.verificationIssue(verify,viewer,now+2)).toContain('1/2');
    read(h,{...failed,sequence:3});
    const again:SkillCall={skill:'use',at:[-5,65,8]};
    expect(e.switchIssue([again],viewer,now+4)).toContain('本组未执行');
    expect(e.switchIssue([again],{...viewer,connection:9},now+4)).toBeUndefined();
    expect(e.switchIssue([again],viewer,now+60_000)).toBeTruthy();
    expect(e.switchIssue([again],viewer,now+180_000)).toBeTruthy();
    expect(e.verificationIssue(verify,viewer,now+65_000)).toBeTruthy();
    expect(e.verificationIssue(verify,viewer,now+180_000)).toBeTruthy();
    e.changed([press(-4)],viewer,now+5);
    expect(e.verificationIssue(verify,viewer,now+6)).toBeUndefined();
    expect(e.recovery(viewer,now+6)).toBeUndefined();
  });
  it('schedules other work on repeated evidence only, without granting rights on a range rejection',()=>{
    const h=new Housing(),e=h.engineering;
    read(h,circuit);read(h,failed);
    expect(e.stalledCircuit(viewer,now+1)).toBeUndefined();
    read(h,{...failed,sequence:3});
    expect(e.stalledCircuit(viewer,now+2)).toMatchObject({task:detail.id,run:'run-12'});
    const brief=e.parkedBrief(viewer,(task,run)=>task===detail.id&&run==='run-12',now+2);
    expect(brief).toContain('1/2');
    expect(brief).not.toMatch(/复验|按钮|调试|verify|检查/);
    expect(e.parkedBrief(viewer,()=>false,now+2)).toBeUndefined();
    expect(e.parkedBrief({...viewer,connection:2},()=>true,now+2)).toBeUndefined();
    expect(e.stalledCircuit({...viewer,connection:2},now+2)).toBeUndefined();
    expect(e.stalledCircuit({...viewer,worldKey:'minecraft:overworld'},now+2)).toBeUndefined();
    expect(e.verificationIssue('/mycli guild claim',viewer,now+100_000)).toContain('1/2');
    read(h,{...circuit,sequence:4});
    const away={...result,sequence:5,reason:'not_at_site',runId:'run-12',subjectUuid:viewer.ownerUuid,evidence:{}};
    read(h,away);
    expect(e.current(viewer,now+3)).toBeUndefined();
    expect(e.stalledCircuit(viewer,now+3)?.reason).toContain('1/2');
    expect(e.stalledCircuit(viewer,now+180_000)).toBeTruthy();
    read(h,{...away,sequence:6,runId:'run-13'});
    expect(e.stalledCircuit(viewer,now+4)).toBeUndefined();
  });
  it('treats a reduced readout as a fresh circuit rather than carrying over the old high water mark',()=>{
    const h=new Housing(),e=h.engineering;
    read(h,circuit);read(h,result);read(h,{...result,sequence:3});
    expect(e.stalledCircuit(viewer,now)?.reason).toContain('3/4');
    read(h,{...result,sequence:4,evidence:{...result.evidence,signalOutputsVerified:0}});
    expect(e.stalledCircuit(viewer,now+1)).toBeUndefined();
    expect(e.recovery(viewer,now+1)).toContain('0/4');
    expect(e.verificationIssue(verify,viewer,now+1)).toContain('此前 3 路');
    read(h,{...result,sequence:5,ready:true,reason:'verified'});
    expect(e.recovery(viewer,now+2)).toBeUndefined();
  });
  it('holds concurrent verify calls before a site is loaded, scoped to the sender',()=>{
    const e=new Housing().engineering;
    e.submitted(verify,now,viewer);
    expect(e.verificationIssue(verify,viewer,now+1)).toContain('不重复发包');
    expect(e.verificationIssue(verify,{...viewer,connection:93},now+1)).toBeUndefined();
    expect(e.verificationIssue(verify,viewer,now+12_000)).toBeUndefined();
  });
  it('requires a real change across elapsed time, browsing and re-reading the same site',()=>{
    const h=new Housing(),e=h.engineering;read(h,circuit);read(h,failed);
    const t=now+1_800_000;
    expect(e.current(viewer,t)).toBeUndefined();
    expect(e.verificationIssue(verify,viewer,t)).toContain('1/2');
    expect(e.verificationIssue(verify+' --verbose --json',viewer,t)).toContain('1/2');
    e.submitted('/mycli guild claim',t);
    const update=(row:object,sequence:number)=>e.observe(MARKET_CHANNEL,
      Buffer.from(JSON.stringify({...row,observedAt:t,sequence})),viewer,t);
    update({...detail,id:'tm_other',scope:'offer'},3);
    expect(e.current(viewer,t)).toBeUndefined();
    update(circuit,4);
    expect(e.verificationIssue(verify,viewer,t)).toContain('1/2');
    e.changed([{...press(-5),outcome:'fail'}],viewer,t);
    expect(e.verificationIssue(verify,viewer,t)).toBeTruthy();
    expect(e.verificationIssue(verify,{...viewer,connection:2},t)).toBeUndefined();
    e.changed([press(-5)],viewer,t);
    expect(e.verificationIssue(verify,viewer,t)).toBeUndefined();
    update({...failed},5);
    expect(e.verificationIssue(verify,viewer,t)).toBeTruthy();
    update({...circuit,construction:{...detail.construction,runId:'new-run'}},6);
    expect(e.verificationIssue(verify,viewer,t)).toBeUndefined();
  });
  it('tracks complete visible cycles once per layout; a new edge is not a passing grade',()=>{
    const h=new Housing(),e=h.engineering;
    read(h,circuit);read(h,failed);
    const edge=(t:number,value:boolean)=>e.visibleEdge(viewer,now+t,[-4,65,7],'redstone_lamp',!value,value);
    edge(1,true);
    expect(e.verificationIssue(verify,viewer,now+2)).toBeTruthy();
    edge(3,false);
    expect(e.verificationIssue(verify,viewer,now+4)).toBeUndefined();
    expect(e.brief(viewer,now+4)).toContain('已有新操作或通断证据');
    read(h,{...failed,sequence:3});edge(5,true);edge(6,false);
    expect(e.stalledCircuit(viewer,now+7)).toBeTruthy();
    expect(e.verificationIssue(verify,viewer,now+7)).toBeTruthy();
    expect(e.recovery(viewer,now+7)).toContain('piston@-5,65,7');
    expect(e.recovery({...viewer,worldKey:'another'},now+7)).toBeUndefined();
    expect(e.recovery(viewer,now+600000)).toBeUndefined();
    e.changed([{skill:'build',outcome:'ok',observedEffect:{at:[-5,65,8],before:{target:null},changed:{target:true}}}],viewer,now+8);
    expect(e.recovery(viewer,now+9)).toBeUndefined();
    expect(e.verificationIssue(verify,viewer,now+9)).toBeUndefined();
  });
  it('does not suggest a tried button or a button on the extending face as the solution',()=>{
    const h=new Housing(),e=h.engineering,v={...viewer,at:[-5,65,8] as const};
    read(h,circuit);e.changed([press(-5)],v,now);read(h,failed);
    const hint=e.circuitHint(v,q=>q[0]===-5&&q[2]===7&&q[1]===65?{pistonFacing:'up'}:
      q.join(',')==='-5,66,7'||q.join(',')==='-5,65,8'?'button':q[0]===-6?'floor':undefined,now);
    expect(hint).toContain('伸出面');
    expect(hint).not.toContain('先 use');
    expect(hint).toContain('-5,65,7→-6,65,7');
    expect(e.brief(v,now)).not.toContain('到场复测');
  });
  it.each([
    ['north',-5,65,6],['south',-5,65,8],['west',-6,65,7],
    ['east',-4,65,7],['up',-5,66,7],['down',-5,64,7],
  ] as const)('excludes a visible %s extension cell and keeps parked advice passive',(face,x,y,z)=>{
    const h=new Housing(),v={...viewer,at:[-5,65,9] as const};
    read(h,{...detail,steps:[{...stage,area:{...stage.area,materials:['STONE_BUTTON'],outputs:[
      {at:'-5,65,7',material:'PISTON'}]}}]});
    const front=[x,y,z].join(',');
    const sample=(p:readonly number[])=>p.join(',')==='-5,65,7'?{pistonFacing:face}:p.join(',')===front?'button' as const:undefined;
    const note=h.engineering.circuitHint(v,sample,now);
    expect(note).toContain('伸出面有按钮 '+front);
    expect(note).not.toContain('先 use');
    const passive=h.engineering.circuitHint(v,sample,now,true);
    expect(passive).toContain(front);
    expect(passive).not.toMatch(/先查|调整|use|候选|复验/);
    expect(h.engineering.circuitHint(v,p=>p.join(',')===front?'button':undefined,now,true)).toBeUndefined();
    expect(h.engineering.circuitHint(v,sample,now+600000,true)).toBeUndefined();
  });
  it('uses an expired grant only for a single scoped read and never for a placement',()=>{
    const h=new Housing(),t=now+91_000;
    read(h);
    expect(admit(h,[b],viewer,t)).toContain('guild market tm_demo');
    expect(h.engineering.refreshFor([b],{...viewer,connection:3},t)).toBeUndefined();
    expect(h.engineering.refreshFor([{...b,material:'lava'}],viewer,t)).toBeUndefined();
    const ticket=h.engineering.refreshFor([b],viewer,t)!;
    expect(ticket.valid(viewer,t)).toBe(true);
    expect(ticket.valid({...viewer,revision:4},t)).toBe(false);
    expect(ticket.valid(viewer,t+5001)).toBe(false);
    expect(h.engineering.refreshFor([b],viewer,t+1)).toBeUndefined();
    expect(admit(h,[b],viewer,t)).toBeTruthy();
    h.engineering.observe(MARKET_CHANNEL,Buffer.from(JSON.stringify({...detail,observedAt:t,sequence:2})),viewer,t);
    expect(ticket.valid(viewer,t)).toBe(false);
    expect(admit(h,[b],viewer,t)).toBeNull();
  });
  it('fresh details never erase a matching failed proof, switches release the hold',()=>{
    const h=new Housing();read(h);h.engineering.submitted(verify);
    expect(admit(h)).toBeTruthy();
    read(h,result);
    expect(h.engineering.verificationIssue(verify,viewer,now)).toContain('3/4');
    expect(h.engineering.verificationIssue(verify,{...viewer,worldKey:'different'},now)).toBeUndefined();
    expect(h.engineering.verificationIssue(verify,viewer,now+60_000)).toBeTruthy();
    read(h,{...detail,sequence:3});
    expect(h.engineering.brief(viewer,now)).toContain('3/4');
    const use={skill:'use',outcome:'ok',observedEffect:{at:[10,65,7] as [number,number,number],before:{target:{name:'lever'}},changed:{target:true}}};
    h.engineering.changed([use],viewer,now);
    expect(h.engineering.verificationIssue(verify,viewer,now)).toBeTruthy();
    use.observedEffect.at=[-5,65,7];
    h.engineering.changed([{...use,outcome:'fail'}],viewer,now);
    expect(h.engineering.verificationIssue(verify,viewer,now)).toBeTruthy();
    h.engineering.changed([use],viewer,now);
    expect(h.engineering.verificationIssue(verify,viewer,now)).toBeUndefined();
    read(h,{...result,sequence:4,evidence:{...result.evidence,signalOutputsVerified:1}});
    expect(h.engineering.brief(viewer,now)).toContain('此前 3');
    read(h,{...detail,sequence:5,construction:{...detail.construction,runId:'another'}});
    expect(h.engineering.verificationIssue(verify,viewer,now)).toBeUndefined();
  });
  it('declines a wire that would require a foundation outside the contract, never an existing wire',()=>{
    const h=new Housing();
    read(h,{...detail,steps:[{...stage,area:{...stage.area,outputs:[{at:'-4,65,7',material:'PISTON'}]}}]});
    const wire={...b,material:'redstone'};
    expect(h.engineering.outsideSupport([wire],viewer,now,()=>true)).toContain('在承包区外');
    expect(h.engineering.outsideSupport([wire],viewer,now,at=>at[1]===64)).toBeUndefined();
    expect(h.engineering.outsideSupport([wire],viewer,now,at=>at[1]===63)).toBeUndefined();
    expect(h.engineering.outsideSupport([{skill:'build',material:'redstone',anchors:[[-5,65,7]]}],viewer,now,()=>true)).toBeUndefined();
    expect(h.engineering.outsideSupport([wire],{...viewer,revision:3},now,()=>true)).toBeUndefined();
    expect(h.engineering.outsideSupport([b],viewer,now,()=>true)).toBeUndefined();
  });
  it('keeps wire out of reserved device cells but permits using that same face for an adjacent wire',()=>{
    const h=new Housing(),e=h.engineering;
    read(h,circuit);
    const wire:SkillCall={skill:'build',material:'redstone',anchors:[[-4,65,7]]};
    expect(e.outsideSupport([wire],viewer,now,()=>false)).toContain('redstone_lamp');
    expect(e.outsideSupport([{skill:'build',material:'redstone',on:[{at:[-4,64,7],face:'up'}]}],viewer,now,()=>false)).toContain('指定输出');
    expect(e.outsideSupport([{skill:'build',material:'redstone',on:[{at:[-4,65,7],face:'up'}]}],viewer,now,()=>false)).toBeUndefined();
    expect(e.outsideSupport([wire],viewer,now+90_001,()=>false)).toBeUndefined();
  });
  it('uses visible supported cells inside the assigned site, giving existing buttons priority',()=>{
    const h=new Housing(),v={...viewer,at:[-5,65,7] as const};
    read(h,{...detail,steps:[{...stage,area:{...stage.area,materials:['STONE_BUTTON'],outputs:[
      {at:'-4,65,7',material:'PISTON'}]}}]});
    const seen:string[]=[];
    expect(h.engineering.circuitHint(v,q=>{seen.push(q.join(','));return q[2]===8?'floor':undefined;},now)).toContain('-4,65,7→-4,65,8');
    expect(seen).not.toContain('-3,65,7');
    const hint=h.engineering.circuitHint(v,q=>q[2]===8?'button':'floor',now);
    expect(hint).toContain('先 use');
    expect(hint).not.toContain('候选格');
    expect(h.engineering.circuitHint(v,()=>undefined,now)).toBeUndefined();
    expect(h.engineering.circuitHint({...v,connection:9},()=>'floor',now)).toBeUndefined();
  });
  it('labels visible signal changes without inventing proof from missing edges',()=>{
    const h=new Housing();
    read(h,{...detail,steps:[{...stage,area:{...stage.area,outputs:[
      {at:'-5,65,7',material:'PISTON'},{at:'-4,65,7',material:'REDSTONE_LAMP'}]}}]});
    const x=h.engineering;
    x.visibleEdge(viewer,now,[-5,65,7],'piston',false,false);
    x.visibleEdge({...viewer,revision:2},now,[-5,65,7],'piston',false,true);
    x.visibleEdge(viewer,now,[-5,65,7],'redstone_lamp',false,true);
    expect(x.brief(viewer,now)).not.toContain('目视切换');
    x.visibleEdge(viewer,now,[-5,65,7],'piston',false,true);
    expect(x.brief(viewer,now)).toContain('目视切换 1/2，未见切换 -4,65,7');
    expect(x.brief(viewer,now+30001)).not.toContain('目视切换');
  });
  it('rejects mismatched, out-of-order and malformed evidence',()=>{
    for(const invalid of [{step:2},{subjectUuid:'wrong'},{runId:'stale'},{task:'other'},{sequence:1},{ready:true},{evidence:{...result.evidence,signalOutputsVerified:-1}}]){
      const h=new Housing();read(h);read(h,{...result,...invalid});
      expect(h.engineering.verificationIssue(verify,viewer,now)).toBeUndefined();
    }
  });
});

describe('read-only engineering reentry from a current personal journal',()=>{
  const item={group:'guild',sourceSystem:'contract',sourceId:detail.id,itemId:'contract:'+detail.id,
    state:'active',phase:'active',sourceState:'active',journalState:'in_progress',
    readOnly:true,requiresVerification:true,nextCommand:'/mycli guild verify',
    stage:1,runId:detail.construction.runId};
  const page={schemaVersion:1,type:'journal',scope:'self',subjectUuid:viewer.ownerUuid,filter:'mine',readOnly:true,
    page:1,pages:1,storageUncertain:false,counts:{sourcesPending:0,accepted:1},observedAt:now,items:[item]};
  it('asks once, without granting a write, and only a matching private detail restores the site',()=>{
    const h=new Housing(),p=h.engineering;
    const req=p.onSelfJournal(page,viewer,now)!;
    expect(req.command).toBe('/mycli guild market tm_demo');
    expect(req.valid(viewer,now)).toBe(true);
    expect(req.valid(viewer,now+5001)).toBe(false);
    for(const drift of [{connection:2},{revision:4},{worldKey:'minecraft:other'},{ownerUuid:'changed'}])
      expect(req.valid({...viewer,...drift},now)).toBe(false);
    expect(admit(h)).toBeTruthy();
    expect(p.onSelfJournal({...page,observedAt:now+24000},viewer,now+24000)).toBeUndefined();
    read(h,{...detail,steps:[{...stage,area:{...stage.area,outputs:[{material:'PISTON',at:'-10,64,5'}]}}]});
    expect(req.valid(viewer,now)).toBe(false);
    expect(p.brief(viewer,now)).toContain('旧笔记');
    expect(admit(h)).toBeFalsy();
    expect(p.brief(viewer,now+91000)).toContain('施工前重查');
    expect(admit(h,[b],viewer,now+91000)).toBeTruthy();
  });
  it('rejects ambiguous, stale, borrowed or non-engineering records',()=>{
    const p=new Housing().engineering;
    for(const change of [{filter:'all'},{scope:'peer'},{subjectUuid:'x'},{observedAt:now-30001},{storageUncertain:true},
       {pages:2},{items:[item,item],counts:{accepted:2,sourcesPending:0}},
       ...[{stage:0},{phase:'ready'},{blockedBy:'wait'},{verified:true},{worldKey:'elsewhere'},{sourceId:'tm_x /kill'},
       {nextCommand:'/mycli guild status'},{requiresVerification:false},{runId:undefined}].map(q=>({items:[{...item,...q}]}))])
      expect(p.onSelfJournal({...page,...change},viewer,now)).toBeUndefined();
  });
  it('invalidates queued requests on cancellation, a closed contract or another session',()=>{
    for(const action of ['drop','page','reset']){
      const p=new Housing().engineering,req=p.onSelfJournal(page,viewer,now)!;
      if(action==='drop')p.submitted('/mycli guild abandon');
      else if(action==='page')p.onSelfJournal({...page,items:[],counts:{accepted:0,sourcesPending:0}},viewer,now+10);
      else p.reset();
      expect(req.valid(viewer,now+50)).toBe(false);
    }
  });
});

it('rejects shorthand duplicate work without turning player requests into guild progress',async()=>{
  const {matchingContractSlot}=await import('../integrations/qiandengji/engine/guild-contracts.ts');
  const owner={slot:1,text:'完成公会门外自动门示范。',target:'公会委托 tm_demo',evidenceScope:'contract:'+'d'.repeat(64)};
  const draft={text:'自动门委托调试收尾。先备料',target:'minecraft:overworld'};
  expect(matchingContractSlot(draft,[owner])).toBe(owner);
  expect(matchingContractSlot({text:'自动门示范区施工'},[owner])).toBe(owner);
  expect(matchingContractSlot({text:'自动门调试收尾：核对材料'},[owner])).toBe(owner);
  expect(matchingContractSlot({...draft,text:'自动门委托调试收尾 tm_demo'},[owner])).toBe(owner);
  expect(matchingContractSlot({...draft,text:'自动门委托调试收尾 tm_other'},[owner])).toBeUndefined();
  expect(matchingContractSlot({...draft,text:'玩家委托自动门施工'},[owner])).toBeUndefined();
  expect(matchingContractSlot({...draft,text:'为自动门采集木料'},[owner])).toBeUndefined();
  expect(matchingContractSlot(draft,[owner,{...owner,slot:2}])).toBeUndefined();
});

describe('bound signal and supplies from the private market receipt',()=>{
  const site={...detail,steps:[{...stage,area:{...stage.area,
    materials:['PISTON','STONE_BUTTON'],components:{PISTON:2,REDSTONE_WIRE:8},
    outputs:[{at:'-7,65,8',material:'PISTON'},{at:'-7,65,9',material:'PISTON'}]}}]};
  const evidence={site:'demo',signalOutputsRequired:2,signalOutputsVerified:1,
    added:{REDSTONE_WIRE:6,PISTON:2},missingComponents:{REDSTONE_WIRE:2},signalOutputs:[
      {at:'-7,65,8',material:'PISTON',seenOff:true,seenOn:true,verified:true,reason:'verified'},
      {at:'-7,65,9',material:'PISTON',seenOff:true,seenOn:false,verified:false,reason:'missing_on'}]};
  const response={...signal,sequence:2,type:'MC_MARKET_CHECK',ready:false,reason:'missing_components',
    task:'tm_demo',runId:'run-12',step:1,subjectUuid:viewer.ownerUuid,evidence};
  it('shares the flight and the negative receipt only with the exact engineering task, then allows real edits',()=>{
    const h=new Housing(),e=h.engineering;
    const verify='/mycli guild verify',named=verify+' tm_demo';
    read(h,site);
    expect(e.verificationIssue(named,viewer,now)).toBeUndefined();
    e.submitted(named,now,viewer);
    for(const command of [verify,named,named+' --verbose',named+' --json','/mycli guild claim tm_demo']){
      expect(e.verificationIssue(command,viewer,now+100)).toContain('验收');
    }
    for(const command of [verify+' another',named+'_v2',named+' extra',named+' --force',verify+' --unknown'])
      expect(e.verificationIssue(command,viewer,now+100)).toBeUndefined();
    expect(e.verificationIssue(named,{...viewer,connection:2},now+100)).toBeUndefined();
    expect(e.verificationIssue(named,viewer,now+12_000)).toBeUndefined();
    read(h,response);
    expect(e.current(viewer,now+1)).toBeUndefined();
    expect(e.verificationIssue(named,viewer,now+2)).toContain('未重复验收');
    expect(e.verificationIssue(named,viewer,now+44_000)).toContain('未重复验收');
    expect(e.verificationIssue('/mycli guild claim tm_demo',viewer,now+4)).toContain('未交付');
    expect(e.verificationIssue(named,viewer,now+600_000)).toBeUndefined();
    const edit={skill:'build',outcome:'ok',observedEffect:{at:[-7,65,8] as const,before:{target:null},changed:{target:true}}};
    e.changed([edit],viewer,now+45_000);
    expect(e.verificationIssue(named,viewer,now+45_001)).toBeUndefined();
    expect(e.planningSite(viewer,now+45_001)).toBeUndefined();
    read(h,{...site,sequence:3,construction:{...site.construction,runId:'new-run'}});
    expect(e.verificationIssue(named,viewer,now+45_002)).toBeUndefined();
  });

  it('links a structured circuit draft to one attested attempt after the grant expires, never grants or closes it',()=>{
    const h=new Housing(),e=h.engineering;
    read(h,site);e.submitted('/mycli guild verify tm_demo',now,viewer);
    read(h,response);
    const p=Object.create(QiandengjiEngine.prototype);
    const owner={slot:2,revision:6,text:'在办的机关委托',evidenceScope:attemptScope(viewer.worldKey,'contract',site.id,site.construction.runId)};
    const draft={slot:4,revision:1,text:'调试工地机关并验收，按冻结布局核对活塞通断并领取阶段奖励',plan:{steps:[
      {state:'pending',do:'核对布局',verify:[{source:'position',region:{dimension:viewer.worldKey,min:[-11,64,7],max:[-6,67,10]}}]},
      {do:'试拉开关',judgment:'实测两次通断'},
      {do:'到工地验收并领取本阶段奖励',verify:[{source:'block',at:[-8,64,8],is:'stone_bricks'}]}
    ]}};
    const before=JSON.stringify([owner,draft]);
    p.housingViewer=()=>viewer;
    p.goalTable=()=>({list:[owner,draft]});
    // Supply a clock only at the boundary of the actual engineering tracker.
    p.housing={engineering:{current:()=>e.current(viewer,now+55_000),planningSite:()=>e.planningSite(viewer,now+55_000)}};
    expect(e.current(viewer,now+55_000)).toBeUndefined();
    let reference;
    expect(p.extensionGoalAdmission(draft,[owner],undefined,(row:unknown)=>reference=row)).toContain('原槽 #2 v6');
    expect(reference).toBe(owner);
    expect(p.extensionGoalAdmission(draft,[owner],draft.slot)).toContain('原槽 #2');
    expect(p.extensionGoalRejection(draft,'done')).toContain('未绑定');
    expect(p.draftAdvice([owner,draft])).toContain('#4');
    expect(p.draftAdvice([owner,draft])).toContain('#2 v6');
    expect(JSON.stringify([owner,draft])).toBe(before);
    expect(e.current(viewer,now+55_001)).toBeUndefined();
    for(const change of [{connection:2},{worldKey:'minecraft:elsewhere'},{revision:2},{ownerUuid:signal.sessionId}])
      expect(e.planningSite({...viewer,...change},now+60_000)).toBeUndefined();
    expect(e.planningSite(viewer,now+90_000)).toBeUndefined();
    read(h,{...response,sequence:3,ready:true,reason:'verified'});
    expect(e.planningSite(viewer,now+1000)).toBeUndefined();
  });
  it('does not use a bare aggregate or pending check as a planning authority',()=>{
    const h=new Housing(),e=h.engineering;
    read(h,site);e.submitted('/mycli guild verify',now,viewer);
    expect(e.planningSite(viewer,now+1)).toBeUndefined();
    read(h,{...response,runId:undefined,subjectUuid:undefined});
    expect(e.planningSite(viewer,now+2)).toBeUndefined();
  });
  const checkFirst=(h:Housing,d:unknown=response,send=true)=>{
    if(send)h.engineering.submitted('/mycli guild verify',now-100,viewer);
    return h.engineering.observe(MARKET_CHANNEL,Buffer.from(JSON.stringify(d)),viewer,now);
  };
  const currentCircuit=(e:typeof evidence,extra:Record<string,unknown>={})=>({...site,runId:'run-12',sequence:3,
    engineeringEvidence:{schemaVersion:1,scope:'current_step',readOnly:true,task:'tm_demo',runId:'run-12',step:1,site:'demo',
      lastCheck:{checkedAt:now-1,reason:'missing_components',evidence},
      current:{status:'observed',observedAt:now,evidence:e},...extra}});
  const wired={...evidence,added:{PISTON:2,REDSTONE_WIRE:8},missingComponents:{}} as typeof evidence;
  const deckCircuit=(connected:unknown=false,fully=false)=>{
    const c=currentCircuit({...wired,signalOutputsVerified:fully?2:1,
      signalOutputs:wired.signalOutputs.map(o=>fully?{...o,seenOn:true,verified:true,reason:'verified'}:o)});
    return {...c,steps:[{...stage,area:{...site.steps[0]!.area,deckY:65,start:'-5,65,5',end:'-5,65,11',
      materials:['PISTON','LEVER','STONE_BRICKS','OAK_PLANKS']}}],
      engineeringEvidence:{...c.engineeringEvidence,current:{status:'observed',observedAt:now,
        evidence:{...c.engineeringEvidence.current.evidence,connected}}}};
  };
  const nearViewer={...viewer,at:[-5,66,7] as const};
  const survey={wireSites:[],fragileDust:[],controls:[],switches:[]};
  const wrong={...survey,actuators:[{at:[-7,65,9] as const,name:'piston',facing:'west',stroke:[-8,65,9] as const}]};
  it.each(['wrong_material','unchanged_baseline'])('does not send a player to switches with a full bill and a %s output',fault=>{
    const h=new Housing(),g=h.engineering,d=deckCircuit(false);
    const c=d.engineeringEvidence.current.evidence;
    c.signalOutputsVerified=0;
    c.signalOutputs=c.signalOutputs.map((o,i)=>({...o,seenOff:false,seenOn:false,verified:false,reason:i?fault:'not_sampled'}));
    read(h,d);
    const note=g.recovery(nearViewer,now);
    expect(note).toContain('桥面未连通');
    expect(note).toContain('现场通断 0/2');
    expect(note).toContain('场内部件总数够');
    expect(note).toContain('-7,65,8 未采样');
    expect(note).toContain('-7,65,9 '+(fault==='wrong_material'?'器件不符':'仍是底图')+'（需 piston）');
    expect(note).not.toMatch(/本次缺路|上次验收部件/);
    expect(g.materialNeeds(nearViewer,now)).toEqual([]);
    const tip=g.repairHint(nearViewer,now,()=>wrong);
    expect(tip).toContain('指定输出 [-7,65,9] 需 piston');
    expect(tip).toContain('核对是否装错位置');
    expect(tip).not.toMatch(/先关|试开关|按已通过|facing|缺的是通断/);
    expect(g.verificationIssue('/mycli guild claim',nearViewer,now)).toContain('未交付');
    expect(g.repairHint({...nearViewer,connection:4},now,()=>wrong)).toBeUndefined();
    expect(g.repairHint(nearViewer,now+30_001,()=>wrong)).toBeUndefined();
    g.changed([{skill:'build',outcome:'ok',observedEffect:{at:[-7,65,9],before:{target:null},changed:{target:true}}}],nearViewer,now+1);
    expect(g.repairHint(nearViewer,now+2,()=>wrong)).toBeUndefined();
  });
  it('reports an unsampled output without inferring wrong placement or a disconnected path',()=>{
    const h=new Housing(),g=h.engineering,d=deckCircuit(true);
    const c=d.engineeringEvidence.current.evidence;
    c.signalOutputs=c.signalOutputs.map((o,i)=>i?{...o,seenOff:false,reason:'not_sampled'}:o);
    read(h,d);
    expect(g.recovery(nearViewer,now)).toContain('-7,65,9 未采样');
    expect(g.recovery(nearViewer,now)).not.toMatch(/桥面未连通|器件不符|缺路/);
    expect(g.repairHint(nearViewer,now,()=>wrong)??'').not.toMatch(/装错位置|器件不符|先关拉杆/);
  });
  it('distinguishes a disconnected deck, a reversed actuator and an unseen actuator on the same live site',()=>{
    const h=new Housing(),g=h.engineering;
    read(h,deckCircuit());
    const diagnosis=g.repairHint(nearViewer,now,()=>wrong);
    expect(diagnosis).toContain('facing=west');
    expect(diagnosis).toContain('facing=east');
    expect(diagnosis).toContain('-8,65,9');
    expect(diagnosis).toContain('关');
    expect(g.recovery(viewer,now)).toContain('未连通');
    expect(g.recovery(viewer,now)).toContain('[-5,65,5]');
    expect(g.recovery(viewer,now)).toContain('[-5,65,11]');
    expect(g.verificationIssue('/mycli guild verify',viewer,now)).toContain('未连通');
    const unseen=g.repairHint(nearViewer,now,()=>survey);
    expect(unseen).not.toContain('facing=west');
    expect(unseen).toContain('核对');
    expect(g.repairHint({...nearViewer,connection:4},now,()=>wrong)).toBeUndefined();
    expect(g.repairHint(nearViewer,now+30_001,()=>wrong)).toBeUndefined();
    expect(g.verificationIssue('/mycli guild verify',viewer,now+30_001)).toBeUndefined();
    expect(g.repairHint(nearViewer,now,()=>({...wrong,actuators:[{...wrong.actuators[0]!,at:[-7,65,8] as const}]}))).not.toContain('facing=west');
  });
  it('does not infer deck damage or approval from a missing flag, a stale check, or a wiring score',()=>{
    for(const [flag,expected] of [[false,true],[true,false],['false',false],[null,false]] as const){
      const h=new Housing(),g=h.engineering;
      read(h,deckCircuit(flag,true));
      expect(!!g.verificationIssue('/mycli guild verify',viewer,now)).toBe(expected);
      expect(g.verificationIssue('/mycli guild claim',viewer,now)).toContain('未交付');
      const note=g.recovery(viewer,now)??'';
      expect(note.includes('未连通')).toBe(expected);
      if(flag!==true)expect(note).not.toContain('到场验一次');
    }
    const h=new Housing(),d=deckCircuit();
    d.steps[0]!.area.start='-500,65,5';
    read(h,d);
    expect(h.engineering.recovery(viewer,now)).not.toContain('-500');
    expect(h.engineering.repairHint(nearViewer,now,()=>wrong)??'').not.toContain('facing=east');
  });
  it('invalidates the old deck check after a measured site edit without granting a claim',()=>{
    const h=new Housing(),g=h.engineering;
    read(h,deckCircuit(false,true));
    expect(g.verificationIssue('/mycli guild verify',viewer,now)).toContain('未连通');
    g.changed([{skill:'build',outcome:'ok',observedEffect:{at:[-5,65,5],before:{target:{name:'air'}},changed:{target:true}}}],viewer,now+1);
    expect(g.verificationIssue('/mycli guild verify',viewer,now+2)).toBeUndefined();
    expect(g.recovery(viewer,now+2)??'').not.toContain('未连通');
  });
  it('distinguishes current wiring from a failed formal inspection and does not grant a claim',()=>{
    const h=new Housing(),g=h.engineering;
    read(h,site);read(h,response);
    expect(g.materialNeeds(viewer,now)).toEqual([{item:'redstone',need:2}]);
    read(h,currentCircuit(wired));
    expect(g.materialNeeds(viewer,now)).toEqual([]);
    expect(g.brief(viewer,now)).toContain('现场通断 1/2');
    const probe=()=>({fragileDust:[[-7,66,9] as const],wireSites:[[-10,64,5] as const],
      switches:[{ref:[-7,65,9] as const,at:[-8,65,9] as const}],controls:[]});
    const hint=g.repairHint({...viewer,at:[-8,65,8]},now,probe,()=>0);
    expect(hint).toContain('相邻按钮');
    expect(hint).not.toMatch(/备石按钮|先备|上次工地缺线|另备|anchors/u);
    expect(g.recovery(viewer,now)).toContain('-7,65,9');
    expect(g.verificationIssue('/mycli guild claim',viewer,now)).toContain('未交付');
    expect(g.verificationIssue('/mycli guild verify',viewer,now)).toBeUndefined();
    expect(g.recovery(viewer,now+30001)).toContain('待核');
    expect(g.materialNeeds(viewer,now+30001)).toEqual([]);
    expect(g.recovery({...viewer,revision:3},now)).toBeUndefined();
  });
  it('coalesces real switches to a single delayed read in the same grant and respects verification',()=>{
    const h=new Housing(),g=h.engineering;
    const pressAt=(z:number)=>({skill:'use',outcome:'ok',observedEffect:{at:[-9,65,z] as [number,number,number],
      before:{target:{name:'stone_button'}},changed:{target:true}}});
    read(h,currentCircuit(wired));
    const first=g.changed([pressAt(7)],viewer,now);
    expect(first?.command).toBe('/mycli guild market tm_demo');
    expect(first?.valid(viewer,now+50)).toBe(false);
    const next=g.changed([pressAt(8)],viewer,now+150);
    expect(first?.valid(viewer,now+1500)).toBe(false);
    expect(next?.valid({...viewer,revision:3},now+1550)).toBe(false);
    expect(next?.valid(viewer,now+1550)).toBe(true);
    expect(next?.valid(viewer,now+1551)).toBe(false);
    expect(g.changed([pressAt(8)],viewer,now+2000)).toBeUndefined();
    const last=g.changed([pressAt(9)],viewer,now+7000);
    g.submitted('/mycli guild verify',now+7100,viewer);
    expect(last?.valid(viewer,now+8500)).toBe(false);
    const legacy=new Housing();
    read(legacy,site);
    expect(legacy.engineering.changed([pressAt(7)],viewer,now)).toBeUndefined();
  });
  it('cannot use an observed all-green detail as a terminal or ignore the following official check',()=>{
    const h=new Housing(),g=h.engineering;
    const done={...wired,signalOutputsVerified:2,signalOutputs:wired.signalOutputs.map(o=>({...o,seenOn:true,verified:true,reason:'verified'}))};
    read(h,currentCircuit(done));
    expect(g.recovery(viewer,now)).toContain('现场通断 2/2');
    expect(g.verificationIssue('/mycli guild claim',viewer,now)).toContain('未交付');
    expect(g.verificationIssue('/mycli guild verify',viewer,now)).toBeUndefined();
    expect(g.repairKit(viewer,now)).toEqual([]);
    read(h,{...response,sequence:4});
    expect(g.materialNeeds(viewer,now)).toEqual([{item:'redstone',need:2}]);
  });
  it.each([{step:2},{runId:'different'},{site:'other'},{scope:'board'},{readOnly:false},
    {current:{status:'unknown',reason:'scan_busy'}},{current:{status:'observed',observedAt:now-31000,evidence}},
    {current:{status:'observed',observedAt:now,evidence:{...evidence,missingComponents:{}}}},
    {current:{status:'observed',observedAt:now,evidence:{...evidence,signalOutputsVerified:2}}}])
    ('never fills an absent live scan with old stock or failures %o',patch=>{
      const h=new Housing(),g=h.engineering;
      read(h,site);read(h,response);read(h,currentCircuit(evidence,patch));
      expect(g.recovery(viewer,now)).toContain('待核');
      expect(g.repairKit(viewer,now)).toEqual([]);
      expect(g.materialNeeds(viewer,now)).toEqual([]);
    });
  it('rejoins a fresh self check received before the site detail, without conferring any write authority',()=>{
    const h=new Housing(),g=h.engineering;
    const readOnly=checkFirst(h);
    expect(readOnly?.command).toBe('/mycli guild market tm_demo');
    expect(readOnly?.valid(viewer,now+1)).toBe(true);
    expect(readOnly?.valid({...viewer,connection:2},now+1)).toBe(false);
    expect(readOnly?.valid(viewer,now+5001)).toBe(false);
    expect(g.current(viewer,now)).toBeUndefined();
    expect(g.materialNeeds(viewer,now)).toEqual([]);
    read(h,{...site,sequence:3});
    expect(readOnly?.valid(viewer,now)).toBe(false);
    expect(g.current(viewer,now)?.task).toBe('tm_demo');
    expect(g.materialNeeds(viewer,now)).toEqual([{item:'redstone',need:2}]);
    expect(g.verificationIssue('/mycli guild verify',viewer,now)).toContain('本次未重复验收');
    expect(g.recovery(viewer,now)).toContain('1/2');
    expect(checkFirst(h,{...response,sequence:4})).toBeUndefined();
    expect(g.current(viewer,now)).toBeUndefined();
  });
  it('never auto-fetches on unsolicited, stale, summarized, unrelated or malformed evidence',()=>{
    for(const bad of [{summaryOnly:true},{subjectUuid:signal.sessionId},{observedAt:now-31000},{step:0},
      {task:'tm_x claim'},{runId:null},{evidence:{...evidence,signalOutputs:undefined}},{reason:'not_at_site'},{ready:true}]){
      const h=new Housing();
      expect(checkFirst(h,{...response,...bad})).toBeUndefined();
      read(h,{...site,sequence:3});
      expect(h.engineering.materialNeeds(viewer,now)).toEqual([]);
    }
    const h=new Housing();
    expect(checkFirst(h,response,false)).toBeUndefined();
    read(h,{...site,sequence:3});
    expect(h.engineering.materialNeeds(viewer,now)).toEqual([]);
  });
  it('cancels pending reads across transitions and rejects stale or wrong-run detail joins',()=>{
    for(const event of ['change','reset','claim','timeout','bad','action']){
      const h=new Housing(),g=h.engineering,t=checkFirst(h);
      expect(t).toBeDefined();
      if(event==='reset')g.reset();
      if(event==='claim')g.submitted('/mycli guild claim',now,viewer);
      if(event==='action')read(h,{...signal,type:'MC_MARKET_ACTION',sequence:3});
      if(event==='bad')g.observe(MARKET_CHANNEL,Buffer.from('{'),viewer,now);
      const d=event==='change'?{...site,construction:{...site.construction,runId:'other'}}:site;
      const at=event==='timeout'?now+31000:now;
      g.observe(MARKET_CHANNEL,Buffer.from(JSON.stringify({...d,sequence:4,observedAt:at})),viewer,at);
      expect(t!.valid(viewer,at)).toBe(false);
      expect(g.materialNeeds(viewer,at)).toEqual([]);
    }
  });
  it('preserves a controller on a stalled output and does not send the actor to lay excess wire',()=>{
    const h=new Housing(),g=h.engineering;
    const near={...viewer,at:[-9,65,9] as const};
    const observe=()=>({fragileDust:[[-7,66,9] as const],wireSites:[[-10,64,5] as const],switches:[],
      controls:[{ref:[-7,65,9] as const,at:[-6,65,9] as const,face:'east' as const,back:false}],
      fixedControls:[{ref:[-7,65,9] as const,support:[-6,65,9] as const,at:[-6,66,9] as const,face:'east' as const,supportName:'stone'}]});
    const sufficient={...response,reason:'signal_not_observed',evidence:{...evidence,
      added:{REDSTONE_WIRE:10,PISTON:2},missingComponents:{}}};
    read(h,site);
    read(h,sufficient);
    expect(g.repairKit(viewer,now)).toEqual(['stone_button']);
    expect(g.materialNeeds(viewer,now)).toEqual([]);
    expect(g.repairKit({...near,connection:12},now)).toEqual([]);
    expect(g.repairKit(viewer,now+600_001)).toEqual([]);
    read(h,{...site,sequence:3});
    expect(g.repairSupply(near,now)).toMatchObject({item:'stone_button',measuredAt:now});
    expect(g.repairSupply({...near,at:[60,65,13]},now)).toBeUndefined();
    expect(g.repairSupply({...near,revision:22},now)).toBeUndefined();
    expect(g.repairSupply(near,now+90_000)).toBeUndefined();
    const zero=g.repairHint(near,now,observe,()=>0,()=> 'read correct item page');
    expect(zero).toContain('read correct item page');
    expect(zero).not.toContain('build material:"redstone"');
    expect(zero).toContain('缺通电');
    expect(zero).toContain('[-6,65,9]');
    const ready=g.repairHint(near,now,observe,()=>1);
    expect(ready).toContain('on:[{"at":[-6,65,9],"face":"up"}]');
    expect(ready).toContain('use at:[-6,66,9]');
    expect(ready).not.toContain('"face":"east"');
    expect(g.repairHint(near,now,()=>({...observe(),fixedControls:undefined}),()=>1)).not.toContain('build material:"stone_button"');
    expect(ready).not.toContain('anchors:');
    g.visibleEdge(near,now+1,[-7,65,8],'piston',false,true);
    g.visibleEdge(near,now+2,[-7,65,8],'piston',true,false);
    expect(g.verificationIssue('/mycli guild verify',near,now+3)).toContain('本次未重复验收');
    g.visibleEdge(near,now+4,[-7,65,9],'piston',false,true);
    g.visibleEdge(near,now+5,[-7,65,9],'piston',true,false);
    expect(g.repairKit(near,now+6)).toEqual([]);
    expect(g.verificationIssue('/mycli guild verify',near,now+6)).toBeUndefined();
  });
  it('rejects only visible strokes and moving mounts, then retests all visible switches after an edit',()=>{
    const h=new Housing(),g=h.engineering;
    read(h,site);read(h,response);read(h,{...site,sequence:3});
    const near={...viewer,at:[-9,65,9] as const};
    const inspect=()=>({fragileDust:[],wireSites:[],controls:[],strokes:[[-8,65,9] as const],
      switches:[{ref:[-7,65,9] as const,at:[-7,66,10] as const},
        {ref:[-7,65,8] as const,at:[-7,66,10] as const},{ref:[-7,65,8] as const,at:[-6,65,8] as const}]});
    const build=(face:'north'|'east'|'west'|'up'):SkillCall=>({skill:'build',material:'stone_button',on:[{at:[-7,65,9],face}]});
    const gate=(s:SkillCall,v=near,t=now)=>g.placementConflict([s],v,t,inspect,()=>'west');
    expect(gate(build('west'))).toContain('伸展位');
    expect(gate(build('up'))).toContain('失去支撑');
    expect(gate(build('east'))).toBeUndefined();
    expect(gate(build('up'),near,now+90_000)).toBeUndefined();
    expect(gate(build('up'),{...near,connection:2})).toBeUndefined();
    expect(g.placementConflict([build('up')],near,now,inspect,()=>undefined)).toBeUndefined();
    expect(gate({skill:'build',material:'stone_button',on:[{at:[-7,65,10],face:'up'}]})).toBeUndefined();
    g.changed([{skill:'build',outcome:'ok',observedEffect:{at:[-7,66,10],before:{target:{name:'air'}},changed:{target:true}}}],near,now+1);
    const hint=g.repairHint(near,now+2,inspect);
    expect(hint).toContain('[-7,66,10]、[-6,65,8]');
    expect(hint).not.toContain('缺线');
    g.changed([{skill:'use',outcome:'ok',observedEffect:{at:[-7,66,10],before:{target:{name:'stone_button'}},changed:{target:true}}}],near,now+3);
    expect(g.repairHint(near,now+4,inspect)).not.toContain('[-7,66,10]');
    g.reset();
    expect(g.repairHint(near,now+5,inspect)).toBeUndefined();
  });
  it('never counts toggling an existing wire as a placement or a new verification opportunity',()=>{
    const h=new Housing(),g=h.engineering;read(h,site);read(h,response);
    g.changed([{skill:'use',outcome:'ok',observedEffect:{at:[-8,65,8],before:{target:{name:'redstone_wire'}},
      changed:{target:true}}}],viewer,now+5);
    expect(g.recovery(viewer,now+6)).toContain('redstone×2');
    expect(g.verificationIssue('/mycli guild verify',viewer,now+7)).toContain('本次未重复验收');
  });
  it('joins a verified site deficit to carried items and safe separate placement candidates, never awarding credit',()=>{
    const h=new Housing(),g=h.engineering; read(h,site);read(h,response);
    const near={...viewer,at:[-9,65,9] as const};
    let sampled=0;
    const look=()=>{
      sampled++;
      return {wireSites:[[-10,64,5] as const,[-7,65,9] as const,[-40,64,6] as const],
        fragileDust:[[-7,66,9] as const],
        controls:[{ref:[-7,65,9] as const,at:[-6,65,9] as const,face:'east' as const,back:true}],
        switches:[]};
    };
    expect(g.repairHint(near,now,look)).toBeUndefined();
    read(h,{...site,sequence:3});
    for(const v of [{...near,worldKey:'elsewhere'},{...near,revision:2},{...near,at:[-64,64,64] as const},
      {...near,connection:2},{...near,ownerUuid:signal.sessionId}])expect(g.repairHint(v,now,look)).toBeUndefined();
    expect(g.repairHint(near,now+90_000,look)).toBeUndefined();
    expect(sampled).toBe(0);
    const hint=g.repairHint(near,now,look,k=>k==='redstone'?16:1);
    expect(hint).toContain('上次工地缺线×2，背包红石粉×16');
    expect(hint).toContain('活塞顶线');
    expect(hint).toContain('anchors:[[-10,64,5]]');
    expect(hint).toContain('on:[{"at":[-7,65,9],"face":"east"}]');
    expect(hint).toContain('use at:[-6,65,9]');
    expect(g.repairHint(near,now,look,()=>0)).not.toContain('build');
    expect(g.brief(viewer,now)).toContain('总要求（非缺口）');
    expect(g.verificationIssue('/mycli guild verify',viewer,now)).toContain('redstone×2');
    expect(g.materialNeeds(viewer,now)).toEqual([{item:'redstone',need:2}]);
    g.visibleEdge(near,now+10,[-7,65,9],'piston',false,true);
    g.visibleEdge(near,now+100,[-7,65,9],'piston',true,false);
    expect(g.repairHint(near,now+111,look)).not.toContain('stone_button');
  });
  it('replays just the plot on a repeated engineering route read without extending permissions',()=>{
    const h=new Housing(),g=h.engineering;read(h,site);
    const command='/mycli guild engineering tm_demo';
    expect(g.recentInspection(command,viewer,now)).toBeUndefined();
    g.submitted(command,now+1,viewer);
    g.expireGrant();
    expect(g.recentInspection(command,viewer,now+3)?.text).toContain('仅作定位');
    expect(g.recentInspection(command,viewer,now+4)?.feedback.terminalNoRetry).toBe(true);
    expect(g.current(viewer,now+4)).toBeUndefined();
    expect(g.recentInspection(command,{...viewer,revision:9},now+5)).toBeUndefined();
    expect(g.recentInspection(command+' accept',viewer,now+5)).toBeUndefined();
    expect(g.recentInspection(command,viewer,now+12_001)).toBeUndefined();
    g.submitted('/mycli guild abandon',now+6,viewer);
    expect(g.recentInspection(command,viewer,now+7)).toBeUndefined();
  });
  it('coalesces the exact sent route for 12s before a grant, without fabricating owner evidence',()=>{
    const h=new Housing(),g=h.engineering,cmd='/mycli guild engineering tm_demo';
    expect(g.recentInspection(cmd,viewer,now)).toBeUndefined();
    g.submitted(cmd,now,viewer);
    const result=g.recentInspection(cmd,viewer,now+10);
    expect(result).toMatchObject({data:{sent:false,status:'already_requested',requestedAt:now},feedback:{terminalNoRetry:true}});
    expect(result!.text).not.toContain('本人承包工地');
    expect(result!.text).toContain('engineering 和 market 同源');
    expect(g.recentInspection('/mycli guild market tm_demo',viewer,now+20)?.data)
      .toMatchObject({sent:false,status:'already_requested'});
    expect(g.current(viewer,now+10)).toBeUndefined();
    for(const v of [{...viewer,ownerUuid:'other'},{...viewer,connection:2},{...viewer,worldKey:'minecraft:other'},{...viewer,revision:3}])
      expect(g.recentInspection(cmd,v,now+30)).toBeUndefined();
    for(const other of [cmd+' accept',cmd+'2',cmd+' --force','/mycli guild verify','/mycli guild market tm_other'])
      expect(g.recentInspection(other,viewer,now+40)).toBeUndefined();
    expect(g.recentInspection(cmd,viewer,now-1)).toBeUndefined();
    expect(g.recentInspection(cmd,viewer,now+11_999)?.data.sent).toBe(false);
    expect(g.recentInspection(cmd,viewer,now+12_000)).toBeUndefined();
    g.invalidate();
    expect(g.recentInspection(cmd,viewer,now+100)).toBeUndefined();
  });
  it('compares attempts and views, not the object address of a repeated detail response',()=>{
    const h=new Housing(),g=h.engineering,cmd='/mycli guild engineering tm_demo';
    read(h);
    g.submitted(cmd,now+1,viewer);
    const packet=(seq:number,runId:string)=>g.observe(MARKET_CHANNEL,Buffer.from(JSON.stringify({...detail,
      sequence:seq,observedAt:now+seq,construction:{...detail.construction,runId}})),viewer,now+seq);
    packet(2,'run-12');
    expect(g.recentInspection(cmd,viewer,now+3)).toMatchObject({
      data:{status:'recent_read',stage:1,observedAt:now+2,sent:false},feedback:{terminalNoRetry:true}});
    expect(g.current(viewer,now+3)?.at).toBe(now+2);
    packet(4,'new-run');
    expect(g.recentInspection(cmd,viewer,now+5)).toBeUndefined();
    g.submitted(cmd,now+6,viewer);
    g.submitted('/mycli guild verify',now+7,viewer);
    expect(g.recentInspection(cmd,viewer,now+8)).toBeUndefined();
  });
  it('folds both spellings after the first detail, but leaves a changed stage and mutations alone',()=>{
    const h=new Housing(),g=h.engineering,cmd='/mycli guild market tm_demo';
    const alt='/mycli guild engineering tm_demo';
    g.submitted(cmd,now,viewer);
    expect(g.recentInspection(alt,viewer,now+1)?.data.status).toBe('already_requested');
    g.observe(MARKET_CHANNEL,Buffer.from(JSON.stringify({...detail,observedAt:now+2})),viewer,now+2);
    for(const alias of [cmd,alt,'/mycli  guild   engineering tm_demo']){
      const r=g.recentInspection(alias,viewer,now+4);
      expect(r?.data).toMatchObject({sent:false,task:'tm_demo',stage:1,observedAt:now+2});
      expect(r?.text).toContain('[本人承包]');
      expect(r?.feedback.terminalNoRetry).toBe(true);
    }
    expect(g.recentInspection(alt+' resume',viewer,now+5)).toBeUndefined();
    expect(g.recentInspection(cmd+' claim',viewer,now+6)).toBeUndefined();
    expect(g.recentInspection(alt,viewer,now+12_005)).toBeUndefined();
    expect(g.current(viewer,now+90_002)).toBeUndefined();
  });
  it('lets an actual change inside the site invalidate both read spellings without granting credit',()=>{
    const h=new Housing(),g=h.engineering,cmd='/mycli guild market tm_demo';
    const alt='/mycli guild engineering tm_demo';
    read(h);g.submitted(alt,now+1,viewer);
    const change=(at:[number,number,number],ok:boolean)=>g.changed([{skill:'build',outcome:ok?'ok':'blocked',
      observedEffect:{at,before:{target:null},changed:{target:true}}}],viewer,now+2);
    change([-8,65,7],false);
    change([110,65,7],true);
    expect(g.recentInspection(cmd,viewer,now+3)?.data.sent).toBe(false);
    change([-8,65,7],true);
    for(const c of [cmd,alt])expect(g.recentInspection(c,viewer,now+4)).toBeUndefined();
    expect(g.current(viewer,now+5)?.at).toBe(now);
    g.submitted(cmd,now+6,viewer);
    expect(g.recentInspection(alt,viewer,now+7)?.data.sent).toBe(false);
  });
  it('reuses only exact short-lived owner detail, never changes the grant or suppresses a check',()=>{
    const h=new Housing(),g=h.engineering;read(h,site);
    const command='/mycli guild market tm_demo';
    for(const raw of [command+' accept',command+'2','/mycli guild verify',command+' --force'])
      expect(g.recentInspection(raw,viewer,now)).toBeUndefined();
    expect(g.recentInspection(command,{...viewer,revision:2},now)).toBeUndefined();
    expect(g.recentInspection(command,viewer,now+1)?.data).toMatchObject({sent:false,task:'tm_demo'});
    expect(g.recentInspection(command,viewer,now+11_999)?.feedback.terminalNoRetry).toBe(true);
    expect(g.recentInspection(command,viewer,now+12_000)).toBeUndefined();
    expect(g.current(viewer,now+90_000)).toBeUndefined();
    read(h,response);
    expect(g.recentInspection(command,viewer,now)).toBeUndefined();
  });
  it('uses real detail after a failed completion without simulating a query, granting access or hiding command changes',()=>{
    const h=new Housing(),g=h.engineering;read(h,site);
    const cmd='/mycli guild market tm_demo';
    expect(g.completionFallback(cmd,viewer,now)).toBeUndefined();
    expect(g.completionFallback(cmd,viewer,now,true)).toMatchObject({failed:true,data:{executed:false,reused:false}});
    expect(g.completionFallback(cmd,viewer,now+1)?.feedback.terminalNoRetry).toBe(true);
    expect(g.completionFallback(cmd+' ',viewer,now+1)).toBeUndefined();
    expect(g.completionFallback(cmd,{...viewer,connection:2},now+1)).toBeUndefined();
    expect(g.completionFallback(cmd,viewer,now+45_000)).toBeUndefined();
    expect(g.completionFallback('/mycli protect place -7 65 9',viewer,now,true)?.text).toContain('只预检');
    expect(g.completionFallback('/mycli protect place -7 65 25',viewer,now,true)).toBeUndefined();
    expect(g.completionFallback(cmd+' accept',viewer,now,true)).toBeUndefined();
    read(h,response);
    expect(g.completionFallback(cmd,viewer,now,true)?.text).toContain('需要施工时');
    expect(admit(h)).toBeTruthy();
    read(h,{...site,sequence:3});
    expect(g.completionFallback(cmd,viewer,now)).toBeUndefined();
  });
  it('only states the last bill was satisfied if every server-reported part count supports it',()=>{
    for(const n of [7,8]){
      const h=new Housing();read(h,site);
      read(h,{...response,reason:'signal_not_observed',evidence:{...evidence,added:{PISTON:2,REDSTONE_WIRE:n},missingComponents:{}}});
      expect(h.engineering.brief(viewer,now)?.includes('上次验收部件数量已够')).toBe(n===8);
    }
  });
  it('only reserves the remaining items, revokes writing, names the failed output and invalidates on edits',()=>{
    const h=new Housing(),g=h.engineering;read(h,site);read(h,response);
    expect(admit(h)).toBeTruthy();
    expect(g.materialNeeds(viewer,now)).toEqual([{item:'redstone',need:2}]);
    expect(g.brief(viewer,now)).toContain('-7,65,9 缺通电');
    expect(g.brief(viewer,now)).not.toContain('-7,65,8 缺');
    expect(g.verificationIssue('/mycli guild verify',viewer,now)).toContain('redstone×2');
    expect(g.verificationIssue('/mycli guild claim',viewer,now)).toBeTruthy();
    expect(g.materialNeeds({...viewer,revision:5},now)).toEqual([]);
    expect(g.materialNeeds(viewer,now+610000)).toEqual([]);
    read(h,{...site,sequence:3});
    expect(admit(h)).toBeNull();
    expect(g.materialNeeds(viewer,now)).toEqual([{item:'redstone',need:2}]);
    g.changed([{skill:'build',outcome:'ok',observedEffect:{at:[-8,65,9],before:{target:null},changed:{target:true}}}],viewer,now);
    expect(g.materialNeeds(viewer,now)).toEqual([]);
    expect(g.verificationIssue('/mycli guild verify',viewer,now)).toBeUndefined();
  });
  it('does not trust a different run, player, revision, bad counts, duplicate outputs or inconsistent edges',()=>{
    for(const change of [{runId:'other'},{subjectUuid:signal.sessionId},{runId:undefined},{step:3},
      {evidence:{...evidence,added:{REDSTONE_WIRE:1}}},{evidence:{...evidence,missingComponents:{DIRT:1}}},
      {evidence:{...evidence,signalOutputs:[evidence.signalOutputs[0],evidence.signalOutputs[0]]}},
      {evidence:{...evidence,signalOutputs:[evidence.signalOutputs[0],{...evidence.signalOutputs[1],seenOn:true}]}}]){
      const h=new Housing();read(h,site);read(h,{...response,...change});
      expect(h.engineering.materialNeeds(viewer,now)).toEqual([]);
      expect(h.engineering.brief(viewer,now)??'').not.toContain('缺通电');
      expect(admit(h)).toBeTruthy();
    }
  });
  it('keeps the operator on the contract when landing outside by one or mixing movement, interaction and building',()=>{
    const h=new Housing();read(h,site);
    const walk={skill:'goto',at:[-8,65,9]} as SkillCall;
    expect(admit(h,[walk,b])).toContain('分单');
    expect(admit(h,[walk,b],viewer,now+91_000)).toContain('分单');
    expect(admit(h,[{skill:'build',material:'redstone',anchors:[[-11,65,9]]}])).toContain('越界');
    expect(admit(h,[{...b,temporary:true}])).toContain('非临时');
    expect(admit(h,[b],viewer,now+91_000)).toContain('/mycli guild market');
    expect(admit(h,[b],{...viewer,revision:2})).not.toContain('分单');
  });
  it('excludes already proven outputs, flags an obstructed piston face and prefers a supported rear control',()=>{
    const h=new Housing();read(h,site);read(h,response);
    const note=h.engineering.circuitHint({...viewer,at:[-7,65,7]},p=>{
      if(p.join()==='-7,65,9')return {pistonFacing:'north'};
      if(p[1]===65)return 'floor';
    },now);
    expect(note).toContain('另一指定输出');
    expect(note).toContain('-7,65,9→-7,65,10');
    expect(note).not.toContain('-7,65,8→');
  });
});

describe('remote engineering directions',()=>{
  const away={...viewer,at:[1000,64,100] as const};
  const move={skill:'goto' as const,at:[-8,64,7] as const};
  const cmd='/mycli guild engineering tm_demo';
  const line='场地 demo world：-10,64,5 至 -4,70,11；材料 PISTON,REDSTONE_WIRE';
  function inspect(){
    const h=new Housing();
    h.engineering.submitted(cmd,now,away);
    h.engineering.noteSiteLine(line,away,now+12);
    return h.engineering;
  }
  it('uses a correlated server location as a negative travel fact, never as permission',()=>{
    const e=inspect();
    expect(e.current(away,now+30)).toBeUndefined();
    expect(e.brief(away,now+30)).toContain('minecraft:overworld');
    expect(e.routeIssue(move,away,now+34_000)).toContain('不能步行跨世界');
    expect(e.routeIssue({...move,at:[-4,0,11],groundY:true},away,now+34_100)).toBeTruthy();
    expect(e.recentInspection(cmd,away,now+33_000)).toMatchObject({data:{sent:false},feedback:{terminalNoRetry:true}});
    expect(e.recentInspection(cmd,away,now+46_000)).toBeUndefined();
    expect(e.recentInspection('/mycli guild market tm_demo',away,now+30)?.feedback.code).toBe('foreign_engineering_site');
    expect(e.routeIssue(move,away,now+121_000)).toBeUndefined();
  });
  it('leaves unrelated, explicit same-world and local movements available',()=>{
    const e=inspect();
    for(const v of [{...away,at:[-12,64,6] as const},{...away,connection:2},{...away,revision:2},
        {...away,ownerUuid:signal.sessionId},{...away,worldKey:'minecraft:overworld'}])
      expect(e.routeIssue(move,v,now+100)).toBeUndefined();
    for(const call of [{...move,at:[-11,64,7] as const},{...move,at:[-8,71,7] as const},
        {...move,dimension:away.worldKey},{...move,dryRun:true}])
      expect(e.routeIssue(call,away,now+100)).toBeUndefined();
    e.submitted('/mycli guild abandon tm_demo',now+20,away);
    expect(e.routeIssue(move,away,now+30)).toBeUndefined();
    const h=inspect();h.reset();
    expect(h.routeIssue(move,away,now+100)).toBeUndefined();
  });
  it('rejects stale, unbound, malformed and unknown-world strings',()=>{
    const e=new Housing().engineering;
    e.noteSiteLine(line,away,now);
    e.submitted(cmd,now,away);
    e.noteSiteLine(line,{...away,connection:3},now+10);
    for(const s of ['<user> '+line,line+' something',line.replace('world','elsewhere'),line.replace('-10,','-5000,')])
      e.noteSiteLine(s,away,now+10);
    e.noteSiteLine(line,away,now+6_000);
    expect(e.routeIssue(move,away,now+6_001)).toBeUndefined();
    e.submitted(cmd,now+7_000,away);
    e.noteSiteLine(line.replace('world',away.worldKey),away,now+7_100);
    expect(e.routeIssue(move,away,now+7_200)).toBeUndefined();
  });
  it('uses local authenticated detail over a prior remote direction',()=>{
    const e=inspect();
    e.observe(MARKET_CHANNEL,Buffer.from(JSON.stringify(detail)),away,now+50);
    expect(e.current(away,now+60)?.task).toBe('tm_demo');
    expect(e.routeIssue(move,away,now+60)).toBeUndefined();
  });
});
