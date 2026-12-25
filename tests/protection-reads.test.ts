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
