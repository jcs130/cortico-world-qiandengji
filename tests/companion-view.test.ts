import {expect,it} from 'vitest';
import {companionFields,companionNotice,censusLine,presentCensus} from '../integrations/qiandengji/engine/companion-view.ts';

const id='00000000-0000-4000-8000-000000000001';
const make=(companion:object)=>({type:'party',memberCount:1,roster:[{name:'Example',companion}],
  memberDetails:[{name:'Example',companion}],memo:'女仆·恢复 maidId'});
const old=make({maidId:id,name:'A'}),current=make({companionId:id,name:'A'});
const packet=(body:unknown)=>'MC_PARTY_STATE '+JSON.stringify(body);

it('projects nested roster identities in both Query copies, preserving IDs, player text and original evidence',()=>{
  const raw={phase:'replied',requestId:'native-17',query:'party.status',reply:{text:packet(old),data:old}};
  const before=JSON.stringify(raw);
  const shown=presentCensus('ok\n'+before,raw)!;
  expect(shown.data.reply.data).toEqual(current);
  expect(shown.data.reply.text).toEqual(packet(current));
  expect(JSON.parse(shown.text.slice(3))).toEqual(shown.data);
  expect(JSON.stringify(raw)).toBe(before);
  expect(presentCensus('ok\n'+before,shown.data)).toBeUndefined();
  expect(presentCensus('ok\n'+before,{...raw,requestId:'another'})?.text).toBe('ok\n'+before);
  expect(presentCensus('ok\n'+before,{...raw,query:'anything.else'})).toBeUndefined();
  const partial={...raw,reply:{...raw.reply,textTruncated:true,text:packet(old).slice(0,66)}};
  expect(presentCensus('partial',partial)!.data.reply.text).toBe(partial.reply.text);
});

it('keeps conflicting identity unknown rather than creating another participant',()=>{
  const conflict=make({maidId:id,companionId:id.replace(/1$/,'2'),name:'A'});
  expect(censusLine(packet(conflict))).toBe(packet(make({name:'A',identityConflict:true})));
  expect(censusLine(packet(make({maidId:id,companionId:id,name:'A'})))).toBe(packet(current));
});

it('keeps clickable suffixes and refuses to reinterpret free text',()=>{
  const tail=' ⟨点击「demo」→打开链接 example⟩';
  for(const prefix of ['[MC 系统] ','[MC 插件] ','']){
    const out=censusLine(prefix+packet(old)+tail);
    expect(out).toBe(prefix+packet(current)+tail);
    expect(censusLine(out)).toBe(out);
  }
  for(const line of ['<Example> '+packet(old),packet(old)+' junk',packet(old).slice(0,-3),packet(old.memo)])
    expect(censusLine(line)).toBe(line);
});

it('projects the old login/defeat templates only and does not claim a revival',()=>{
  const recovery='[MC 系统] [女仆·恢复] Example 已再次确认原UUID存活；观察于 2026-01-02，不是实际复活时间。当前状态用 /qdmaid context '+id+' 查询；勿按旧墓碑重复复活。';
  const defeat='[MC 插件] [女仆·死亡] Example 已发生本次死亡。位置：world 1 1 1。查询 /qdmaid context '+id+'；先核对。';
  for(const line of [recovery,defeat]){
    const view=companionNotice(line);
    expect(view).toContain('[伙伴·');
    expect(view).toContain('mc_companions {"action":"context","companionId":"'+id+'"}');
    expect(view).not.toContain('女仆');
    expect(companionNotice(view)).toBe(view);
    expect(companionNotice('[MC] '+line)).toBe('[MC] '+line);
  }
  expect(companionNotice(recovery)).toContain('不是实际复活时间');
  expect(companionNotice('[MC 系统] [女仆·恢复] 你好')).toBe('[MC 系统] [女仆·恢复] 你好');
});

it('only changes generated native labels in v1 context, never user fields, binding keys or protocol',()=>{
  const phrase='原生女仆 AI（保留原模型）', body={maidId:id,brain:{meaning:'运行方式与模型分别显示。动作由原生女仆执行。',choices:[{label:phrase}]},
    name:phrase,chat:phrase,protocol:'qiandengji-maids/v1',sessionKey:'maid:'+id,modelId:'touhou_little_maid:model'};
  const next=companionFields(body);
  expect(next).toMatchObject({companionId:id,brain:{meaning:'运行方式与模型分别显示。动作由原生伙伴执行。',choices:[{label:'原生伙伴 AI（保留原模型）'}]},
    name:phrase,chat:phrase,protocol:body.protocol,sessionKey:body.sessionKey,modelId:body.modelId});
  expect(body.brain.choices[0].label).toBe(phrase);
});
