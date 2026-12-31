import { expect,it } from 'vitest';
import { JournalClock } from '../integrations/qiandengji/engine/journal-clock.ts';

const view={ownerUuid:'00000000-0000-4000-8000-000000000001',connection:2,worldKey:'minecraft:overworld',revision:1};
const sessionId='00000000-0000-4000-8000-000000000002';
const started=1_800_000_000_000;

function query(sequence:number, lead=16_300, sent=started+sequence*2000){
  const observedAt=sent+lead;
  const data={schemaVersion:1, type:'journal', sessionId, subjectUuid:view.ownerUuid, sequence, scope:'self',
    observedAt, storageUncertain:false, readOnly:true,
    items:[{acceptedAt:observedAt-500,expiresAt:observedAt+30_000,progress:2,target:3}]};
  const receipt={requestId:'call-'+sequence,query:'journal',phase:'replied',outcomeUnknown:false,
    sentAtMs:sent,endedAt:new Date(sent+20).toISOString(),username:'user',reply:{ok:true,data}};
  return {receipt,data,raw:'MC_JOURNAL '+JSON.stringify(data),now:sent+21};
}

it('calibrates from two self replies without rewriting the source or extending validity',()=>{
  const c=new JournalClock(),a=query(1),b=query(2);
  c.sample(a.receipt,view,'user',a.now);
  expect(c.project(a.raw,view,a.now)).toBe(a.raw);
  c.sample(b.receipt,view,'user',b.now);
  const page=JSON.parse(c.project(b.raw,view,b.now).slice('MC_JOURNAL '.length));
  expect(page.observedAt).toBe(b.receipt.sentAtMs);
  expect(page.items[0]).toMatchObject({acceptedAt:page.observedAt-500,expiresAt:page.observedAt+30_000,progress:2,target:3});
  expect(b.data.observedAt).toBe(b.receipt.sentAtMs+16_300);
  expect(c.project(a.raw,view,b.now)).toBe(a.raw);
  expect(c.project(b.raw,view,b.now+600_001)).toBe(b.raw);
  expect(c.project(b.raw,view,b.now-1)).toBe(b.raw);
  const reset=query(3,0,started+60_000);
  c.sample(reset.receipt,view,'user',reset.now);
  expect(c.project(b.raw,view,reset.now)).toBe(b.raw);
});

it('cannot use a duplicate, uncorrelated, slow, uncertain or inconsistent sample',()=>{
  const a=query(1), b=query(2);
  for (const bad of [
    a.receipt,{...a.receipt,requestId:b.receipt.requestId},{...a.receipt,phase:'timeout'},
    {...a.receipt,username:'other'}, {...a.receipt,query:'other'}, {...a.receipt,outcomeUnknown:true},
    {...a.receipt,sentAtMs:a.now-1200}, {...a.receipt,reply:{ok:false,data:a.data}},
    {...a.receipt,reply:{ok:true,data:{...a.data,storageUncertain:true}}},
    {...a.receipt,reply:{ok:true,data:{...a.data,subjectUuid:sessionId}}},
    query(1,7000).receipt,query(1,40_000).receipt,query(1,-16_300).receipt,
  ]){
    const c=new JournalClock();
    c.sample(bad,view,'user',a.now);
    const next=bad===a.receipt?a:b;
    c.sample(next.receipt,view,'user',next.now);
    expect(c.project(next.raw,view,next.now)).toBe(next.raw);
  }
});

it('limits projection to the same session, body, world, owner and correlated sequence',()=>{
  const c=new JournalClock(),a=query(1),b=query(2);
  for(const x of [a,b])c.sample(x.receipt,view,'user',x.now);
  const packet={...b.data,type:'MC_GUILD_RECEIPT',sequence:3,observedAt:b.data.observedAt+10};
  const fmt=(v:unknown)=>'MC_GUILD_RECEIPT '+JSON.stringify(v);
  const wire=fmt(packet);
  expect(JSON.parse(c.project(wire,view,b.now).split(' ')[1]).observedAt).toBe(b.receipt.sentAtMs+10);
  for(const patch of [{worldKey:'other'},{connection:7},{revision:2},{ownerUuid:sessionId}])
    expect(c.project(wire,{...view,...patch},b.now)).toBe(wire);
  for(const patch of [{sessionId:view.ownerUuid},{subjectUuid:sessionId},{playerUuid:sessionId},{sequence:1},
    {scope:'all'},{worldKey:'other'},{observedAt:b.data.observedAt+8000}]){
    const text=fmt({...packet,...patch});
    expect(c.project(text,view,b.now)).toBe(text);
  }
  for(const t of ['[chat] '+wire,'MC_JOURNAL '+JSON.stringify(packet),'MC_JOURNAL {','MC_EXAM '+JSON.stringify(packet)])
    expect(c.project(t,view,b.now)).toBe(t);
});
