import {expect,it} from 'vitest';
import {ProtectionReads} from '../integrations/qiandengji/engine/protection-reads.ts';
import {PROTECTION_CHANNEL} from '../integrations/qiandengji/engine/agentfriend-protection.ts';
const v={ownerUuid:'aaaaaaaa-0000-4444-aaaa-aaaaaaaaaaaa',worldKey:'minecraft:custom',revision:1,connection:1};
const now=1700000000000, cmd='/mycli protect place 5 7 -9';
const payload=(patch:object={})=>Buffer.from(JSON.stringify({sessionId:'bbbbbbbb-0000-4000-bbbb-bbbbbbbbbbbb',observedAt:now,
  schemaVersion:1,sequence:1,readOnly:true,action:'place',x:5,y:7,z:-9,world:v.worldKey,subjectUuid:v.ownerUuid,
  status:'allow_likely',allowed:true,...patch}));
it('retains the latest scoped preflight for repeated questions only and never extends the lifetime',()=>{
  const g=new ProtectionReads();
  g.observe(PROTECTION_CHANNEL,payload(),v,now);
  expect(g.replay(cmd+' --verbose --json',v,now)?.data.sent).toBe(false);
  expect(g.replay(cmd,v,now+35000)?.feedback.terminalNoRetry).toBe(true);
  expect(g.replay(cmd,v,now+45000)).toBeUndefined();
  expect(g.replay(cmd.replace('place','break'),v,now)).toBeUndefined();
  expect(g.replay(cmd+' --something',v,now)).toBeUndefined();
  g.observe(PROTECTION_CHANNEL,payload({sequence:2,allowed:false,status:'deny'}),v,now);
  g.observe(PROTECTION_CHANNEL,payload(),v,now);
  expect(g.replay(cmd,v,now)?.data.check).toBe('deny');
  g.clear();expect(g.replay(cmd,v,now)).toBeUndefined();
});
it('never replays untrusted, stale, future, ambiguous or foreign replies',()=>{
  for(const bad of [{sequence:0},{observedAt:now-5500},{observedAt:now+5500},{readOnly:false},
    {world:'other'},{subjectUuid:null},{status:'unknown'},{allowed:false},{targets:[]},{x:5.5}]){
    const g=new ProtectionReads();g.observe(PROTECTION_CHANNEL,payload(bad),v,now);
    expect(g.replay(cmd,v,now)).toBeUndefined();
  }
  for (const patch of [{worldKey:'minecraft:overworld'},{revision:9},{connection:2},{ownerUuid:'another'}]) {
    const g=new ProtectionReads();
    g.observe('chat',payload(),v,now);expect(g.replay(cmd,v,now)).toBeUndefined();
    g.observe(PROTECTION_CHANNEL,payload(),v,now);expect(g.replay(cmd,{...v,...patch},now)).toBeUndefined();
  }
});

it('briefly coalesces exact unconfirmed requests without granting access or extending the window',()=>{
  const g=new ProtectionReads();
  g.submitted(cmd,v,now);
  expect(g.replay(cmd,v,now+1)?.data).toMatchObject({status:'unconfirmed',sent:false,check:'unknown'});
  expect(g.replay(cmd+' --json',v,now+2)).toBeUndefined();
  expect(g.replay(cmd.replace('place','break'),v,now+3)).toBeUndefined();
  expect(g.replay(cmd,v,now+11_999)?.feedback.terminalNoRetry).toBe(true);
  expect(g.replay(cmd,v,now+12_000)).toBeUndefined();
  g.submitted(cmd,v,now);
  g.observe(PROTECTION_CHANNEL,payload({allowed:false,status:'deny'}),v,now+600);
  expect(g.replay(cmd,v,now+601)?.data.check).toBe('deny');
  g.submitted(cmd,v,now+1000);
  expect(g.replay(cmd,{...v,connection:2},now+2000)).toBeUndefined();
  const info='/mycli protect info',first={...v,at:[2,64,4] as const};
  g.submitted(info,first,now);
  expect(g.replay(info,first,now+50)?.data.check).toBe('unknown');
  expect(g.replay(info,{...v,at:[3,64,4]},now+55)).toBeUndefined();
  expect(g.replay(info,v,now+55)).toBeUndefined();
  g.clear();
  expect(g.replay(info,first,now+61)).toBeUndefined();
});
