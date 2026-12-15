import {expect,it} from 'vitest';
import {companionReadText,companionFields,companionNotice,censusLine,presentCensus} from '../integrations/qiandengji/engine/companion-view.ts';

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
  for(const line of [recovery,defeat,...[recovery,defeat].map(v=>v.replace('女仆','伙伴').replace('/qdmaid','/qdcompanion'))]){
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

it('keeps v1 account bindings and renderer resources out of prompts without changing stored evidence',()=>{
  const appearance={type:'native_maid',modelId:'touhou_little_maid:example'};
  const companion={companionId:id,sessionKey:'qiandengji:maid:'+id,agentBindingKey:'maid:'+id,
    memoryNamespace:'qiandengji:maid:'+id,taskId:'touhou_little_maid:idle',name:'Partner',appearance};
  const sample={protocol:'qiandengji-maids/v1',requestId:'query-one',ok:true};
  for(const action of ['list','nearby','context']){
    const data=action==='context'?companion:{companions:[companion]};
    const payload={...sample,action,data},before=JSON.stringify(payload);
    const shown=companionReadText(payload);
    expect(shown).not.toMatch(/maid|sessionKey|memoryNamespace|agentBindingKey|appearance/iu);
    expect(shown).toContain('空闲');
    expect(shown).toContain(id);
    expect(JSON.stringify(payload)).toBe(before);
  }
  const tasks={...sample,action:'tasks',data:{tasks:[{id:companion.taskId}]}};
  expect(JSON.parse(companionReadText(tasks)).data).toEqual(tasks.data);
  const raw=make({companionId:id,name:'A',appearance});
  const result={phase:'replied',requestId:'r',query:'party.status',reply:{data:raw,text:packet(raw)}};
  const projected=presentCensus('ok\n'+JSON.stringify(result),result)!;
  expect(projected.text).not.toContain('appearance');
  expect(projected.data).toEqual(result);
  expect(JSON.parse(projected.text.slice(3)).reply.data).toEqual(current);
  expect(censusLine(packet(raw))).toBe(packet(current));
  expect(censusLine(packet(raw),false)).toBe(packet(raw));
});

it('projects command templates without changing speech, source command text or opaque task identifiers',()=>{
  const protocol='qiandengji-maids/v1',hostKind='original_touhou_little_maid';
  const ownerWorkCommand='/qdmaid chat '+id+' <requestId> <request>';
  const message='有人说 /qdmaid chat 是旧命令。';
  const conversation={ownerWorkCommand,meaning:'同维度附近交谈。需要时用 /qdmaid follow。',message};
  const body={protocol,action:'context',data:{companionId:id,hostKind,conversation}};
  const presented=JSON.parse(companionReadText(body)).data;
  expect(presented.hostKind).toBe('native_companion');
  expect(presented.conversation.ownerWorkCommand).toContain('mc_companions chat');
  expect(presented.conversation.meaning).toContain('mc_companions follow');
  expect(presented.conversation.message).toBe(message);
  expect(body.data.conversation.ownerWorkCommand).toBe(ownerWorkCommand);
  const receipt={protocol,action:'receipt',data:{observation:{directChatCommand:ownerWorkCommand,reply:message}}};
  expect(JSON.parse(companionReadText(receipt)).data.observation).toEqual({directChatCommand:expect.stringContaining('mc_companions chat'),reply:message});
});
