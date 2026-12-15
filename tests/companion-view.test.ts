import {expect,it} from 'vitest';
import {companionSearchText,companionItemReadout,companionReadText,companionFields,companionNotice,censusLine,presentCensus} from '../integrations/qiandengji/engine/companion-view.ts';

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
  expect(presented.conversation.meaning).toMatch(/mc_companions follow.*companionId.*requestId/u);
  for(const action of ['follow','stay','sit','recall']){
    const motion={...body,data:{...body.data,nextCommand:'/qdcompanion '+action+' '+id}};
    const projected=JSON.parse(companionReadText(motion)).data;
    expect(projected.nextCommand).toContain('mc_companions '+action);
    expect(projected.nextCommand).toMatch(/companionId.*requestId/u);
    expect(motion.data.nextCommand).toBe('/qdcompanion '+action+' '+id);
  }
  expect(presented.conversation.message).toBe(message);
  expect(body.data.conversation.ownerWorkCommand).toBe(ownerWorkCommand);
  const receipt={protocol,action:'receipt',data:{observation:{directChatCommand:ownerWorkCommand,reply:message}}};
  expect(JSON.parse(companionReadText(receipt)).data.observation).toEqual({directChatCommand:expect.stringContaining('mc_companions chat'),reply:message});
});

const lore=['女仆道具 · 原物品与效果保留','右键女仆打开原版菜单；/qdmaid help 查看使用方法'];
const item={windowSlot:11,inventorySlot:11,name:'book',count:1,displayName:'Example 女仆书',variant:'test',lore};
const slots=(...occupied:unknown[])=>{
  const data={protocol:'agent-mc/inventory-slots/v1',scope:'self',slotSpace:'player-window',occupied};
  return {text:JSON.stringify(data),stamp:'raw-slot-signature',data};
};
it('uses companion wording only for the native proxy icon and complete legacy lore pair',()=>{
  for(const name of ['book','paper','minecraft:white_bed','amethyst_shard','blaze_rod']){
    const original=slots({...item,name},{...item,name:'written_book'},{...item,lore:[...lore,'personal note']});
    const before=JSON.stringify(original);
    const shown=companionItemReadout(original),rows=JSON.parse(shown.text).occupied;
    expect(shown.data).toBe(original.data);
    expect(shown.stamp).toBe(original.stamp);
    expect(rows[0].lore.join(' ')).toContain('伙伴道具');
    expect(rows[0].lore.join(' ')).toContain('mc_companions');
    expect(rows[0].lore.join(' ')).not.toMatch(/女仆|qdmaid/u);
    expect(rows[0]).toMatchObject({name,variant:item.variant,displayName:item.displayName,inventorySlot:11,windowSlot:11,count:1});
    expect(rows.slice(1)).toEqual(original.data.occupied.slice(1));
    expect(JSON.stringify(original)).toBe(before);
  }
  const reduced={...slots(item),text:'unchanged '+lore[1]};
  expect(companionItemReadout(reduced)).toBe(reduced);
  const foreign={text:lore.join(' / '),data:{chat:lore}};
  expect(companionItemReadout(foreign)).toBe(foreign);
});
it('changes only the matching visible window slot, without touching container titles or other lines',()=>{
  const row={id:'book',name:'Charm',slot:4,count:1,lore};
  const original={text:[lore[1],'#4 Charm（book×1）：'+lore.join(' / ')+'；组件 custom_name',
    '#5 Charm（book×1）：'+lore.join(' / ')].join('\n'),data:{schema:'agent-mc/window-read/v1',state:'tracked',slots:[row]}};
  const shown=companionItemReadout(original),lines=shown.text.split('\n');
  expect(shown.data).toBe(original.data);
  expect(lines[0]).toBe(lore[1]);
  expect(lines[1]).toContain('伙伴道具');
  expect(lines[1]).toContain('；组件 custom_name');
  expect(lines[1]).not.toMatch(/女仆|qdmaid/u);
  expect(lines[2]).toEqual(original.text.split('\n')[2]);
});

const historical=(entries:unknown[])=>JSON.stringify({scopeKey:'example',historical:true,currentWorldVerified:false,entries});
it('presents historical party and tool summaries without rewriting evidence, commands from players or IDs',()=>{
  const key='00000000-0000-4000-8000-000000000001';
  const source={kind:'agent_note',reference:'女仆原话'},summary='组队规则：女仆代理不算队员；mc_maids chat；maidId='+key+'。';
  const entry={summary,source,revision:1,id:key,tags:['女仆限制','player:maid','party'],evidence:{quote:'女仆不算队员'}};
  const speech={...entry,summary:'她说“女仆不算队员”，「mc_maids chat」和女仆咖啡店。'};
  const players={...entry,source:{kind:'server_message'}};
  const text=historical([entry,speech,players]);
  const shown=JSON.parse(companionSearchText(text));
  expect(shown.entries[0]).toEqual({...entry,tags:['player:maid','party'],
    summary:'组队规则：随行伙伴不算队员；mc_companions chat；companionId='+key+'。'});
  expect(shown.entries.slice(1)).toEqual([speech,players]);
  expect(JSON.stringify(JSON.parse(text).entries[0])).toBe(JSON.stringify(entry));
  for(const raw of [JSON.stringify({entry}),JSON.stringify({entries:[entry]}),summary,'{"entries":[女仆']){
    expect(companionSearchText(raw)).toBe(raw);
  }
});
it('keeps a synopsis idempotent and does not infer a contribution from a travelling companion',()=>{
  const summaries=['伙伴试炼：女仆算伙伴随行不算队友','委托「两位玩家」：女仆不能参赛','试炼中女仆伙伴不计入'];
  const shown=companionSearchText(historical(summaries.map(summary=>({summary,source:{kind:'agent_note'}}))));
  expect(shown).not.toMatch(/女仆|伙伴伙伴/u);
  expect(shown).toContain('伙伴随行不算队友');
  expect(companionSearchText(shown)).toBe(shown);
});

it('keeps render identifiers out of companion and roster text but available to structured consumers',()=>{
  const projection={projectedEntityUuid:id,projectedEntityId:52,projectionKind:'player',projectedDisplayName:'[伙伴] Guest'};
  const raw=make({companionId:id,name:'A',...projection});
  expect(censusLine(packet(raw))).toBe(packet(current));
  expect(censusLine(packet(raw),false)).toBe(packet(raw));
  const context={protocol:'qiandengji-maids/v1',action:'context',data:{...projection,name:'A',companionId:id}};
  expect(JSON.parse(companionReadText(context)).data).toEqual({name:'A',companionId:id});
  expect(context.data.projectedEntityId).toBe(52);
});

it('turns only server-authored command hints and resource descriptions into companion guidance',()=>{
  const protocol='qiandengji-maids/v1';
  for(const command of ['/qdmaid','/qdcompanion']){
    const quoted='有人说 '+command+' chat，不要改掉原话';
    const raw={maidId:id,modelId:'touhou_little_maid:test',soundPackId:'littlemaid_test',name:'Example',
      brain:{nextCommand:command+' brain '+id,physicalController:'original_maid_ai'},
      favorability:{source:'touhou_little_maid',value:9},fishing:{taskId:'touhou_little_maid:fishing',active:true},
      dialogueCommand:command+' chat '+id+' <requestId>',helpCommand:command+' help',equipmentCommand:command+' inventory '+id,
      companion:{rpg:{nextCommand:command+' cast '+id+' <requestId> <spellId>'}}};
    const before=JSON.stringify(raw);
    for(const action of ['context','list','nearby']){
      const body=companionFields({protocol,action,data:action==='context'?raw:{maids:[raw]}}) as Record<string,unknown>;
      const shown=companionReadText(body), view=JSON.parse(shown).data;
      expect(shown).not.toMatch(/maid|女仆|qdcompanion/i);
      const row=action==='context'?view:view.companions[0];
      expect(row).toMatchObject({companionId:id,brain:{physicalController:'native_companion_ai'},fishing:{currentTaskLabel:'fishing',active:true},
        companion:{rpg:{nextCommand:expect.stringContaining('当前伙伴工具不支持代为施法')}},favorability:{value:9}});
      expect(JSON.stringify(body)).toContain(raw.modelId);
    }
    const data=companionFields({maidId:id,operationId:'op-original',observation:{nextCommand:command+' receipt '+id+' op-original',reply:quoted}});
    const receipt=JSON.parse(companionReadText({protocol,action:'receipt',data})).data;
    expect(receipt.observation.nextCommand).toContain('mc_companions receipt');
    expect(receipt.operationId).toBe('op-original');
    expect(receipt.observation.reply).toBe(quoted);
    expect(JSON.stringify(raw)).toBe(before);
  }
});

it('maps native transfer slots, keeping player slots and arbitrary operation IDs intact',()=>{
  const old={protocol:'qiandengji-maids/v1',action:'receipt',data:{operationId:'maid-raw',observation:{maidSlot:0,playerSlot:22,count:3},
    nextStep:'把物品放进女仆背包，再 equip main <maidSlot>',message:'女仆背包'}};
  const shown=JSON.parse(companionReadText(companionFields(old) as Record<string,unknown>)).data;
  expect(shown.observation).toEqual({companionSlot:0,playerSlot:22,count:3});
  expect(shown.nextStep).toBe('把物品放进伙伴背包，再 equip main <slot>');
  expect(shown.operationId).toBe('maid-raw');expect(shown.message).toBe('女仆背包');
  expect(old.data.observation).toHaveProperty('maidSlot');
});

it('fits a large companion context in the text budget without losing recovery, task or reply evidence',()=>{
  const payload={protocol:'qiandengji-maids/v1',action:'context',ok:true,requestId:'read-47',sampledAt:'t0',data:{
    companionId:id,ownerId:'owner',name:'Example',worldKey:'world-a',position:[1,2,3],lifeState:'alive',
    ownerOnboarding:{completed:true,title:'Tutorial',activeContractTitle:'Contract',ownerState:{snapshot:'x'.repeat(780)},scene:{area:'Main'},checklist:['a','b']},
    recovery:{eventId:'recovery-1',companionId:id},conversation:{sameDimensionRequired:true},
    speech:{waitingReply:true,requestId:'talk-1',reason:'queued'},brain:{selected:'default',choices:['a','b']},
    companion:{rpg:{spells:[{id:'support',requirements:'c'.repeat(6720)}]}}
  }};
  const raw=JSON.stringify(payload);
  expect(raw.length).toBeGreaterThan(8000);
  const text=companionReadText(payload), shown=JSON.parse(text);
  expect(text.length).toBeLessThanOrEqual(7600);
  expect(shown).toMatchObject({requestId:'read-47',sampledAt:'t0',data:{lifeState:'alive',ownerId:'owner',companionId:id,
    ownerOnboarding:{completed:true,activeContractTitle:'Contract'},recovery:payload.data.recovery,conversation:payload.data.conversation,
    speech:payload.data.speech,companion:payload.data.companion}});
  expect(shown.data.ownerOnboarding).not.toHaveProperty('ownerState');
  expect(shown.data).toHaveProperty('detailsInData');
  expect(JSON.stringify(payload)).toBe(raw);
  for(const other of [{...payload,ok:false},{...payload,protocol:'different'},{...payload,action:'inventory'}]){
    expect(JSON.parse(companionReadText(other)).data.ownerOnboarding).toEqual(payload.data.ownerOnboarding);
  }
});

it('keeps active onboarding, reply state and safety constraints when context has a large menu',()=>{
  const ownerOnboarding={completed:false,step:'visit',scene:{area:'Gate'},checklist:['Find guide']};
  const data={companionId:id,ownerOnboarding,brain:{selected:'native',choices:['menu'.repeat(2100)]},
    conversation:{nearbyRange:8},speech:{waitingReply:true,requestId:'r-8'},follow:{canTeleport:false}};
  const context={protocol:'qiandengji-maids/v1',ok:true,action:'context',data};
  const text=companionReadText(context);
  expect(text.length).toBeLessThanOrEqual(7600);
  expect(JSON.parse(text).data).toMatchObject({companionId:id,ownerOnboarding,brain:{selected:'native'},
    conversation:data.conversation,speech:data.speech,follow:data.follow});
  expect(JSON.parse(companionReadText({...context,data:{...data,brain:{choices:[1]}}})).data.brain.choices).toEqual([1]);
});

it.each(['list','nearby'])('keeps every %s identity, page token, active goal and speech on mixed long lists',action=>{
  const completed={completed:true,activeContractTitle:'Keep me',scene:'s'.repeat(4400),ownerState:{x:20}};
  const first={companionId:id,ownerOnboarding:completed,speech:{waitingReply:true},recovery:{companionId:id}};
  const second={companionId:'another',ownerOnboarding:{completed:false,checklist:['pending']},
    brain:{selected:'native',choices:['e'.repeat(7850)]},companion:{rpg:{participating:true}}};
  const payload={protocol:'qiandengji-maids/v1',action,ok:true,data:{page:2,hasMore:true,companions:[first,second]}};
  const before=JSON.stringify(payload);
  const view=JSON.parse(companionReadText(payload));
  expect(JSON.stringify(payload)).toEqual(before);
  expect(view.data).toEqual({page:2,hasMore:true,detailsInData:['companions[].ownerOnboarding.details','companions[].brain.choices'],
    companions:[{...first,ownerOnboarding:{completed:true,activeContractTitle:'Keep me'}},{...second,brain:{selected:'native'}}]});
  expect(JSON.parse(companionReadText({...payload,ok:false})).data).toEqual(payload.data);
});
