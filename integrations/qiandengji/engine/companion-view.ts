/** Presentation of the authenticated server protocol. Do not translate UUIDs,
 * request IDs, packet provenance, resource keys, player names or spoken text. */
const names = new Map([
  ['maidId','companionId'],['maidSlot','companionSlot'],['maids','companions'],['fullOriginalEntityMaid','originalEntity'],
  ['maidOperation','companionOperation'],['maidOperationId','companionOperationId'],
  ['maidObservation','companionObservation'],['maidObservations','companionObservations'],
  ['presentMaidAgents','presentCompanions'],['maidName','companionName'],['maidUuid','companionUuid'],
]);
// The built-in brain labels are generated, unlike a participant's name,
// dialogue, personal notes or custom descriptions. Do not scan those strings.
function brainLabels(value:unknown):unknown {
  if(!record(value))return value;
  const out={...value};
  if(typeof out.meaning==='string'&&out.meaning.includes('运行方式与模型分别显示'))
    out.meaning=out.meaning.replace('原生女仆执行','原生伙伴执行');
  if(Array.isArray(out.choices))out.choices=out.choices.map(x=>record(x)&&x.label==='原生女仆 AI（保留原模型）'
      ?{...x,label:'原生伙伴 AI（保留原模型）'}:x);
  return out;
}
export function companionFields(value:unknown):unknown {
  if(Array.isArray(value))return value.map(companionFields);
  if(value===null||typeof value!=='object')return value;
  // Keep the validated native ID if a packet also carries a migration alias.
  const record=value as Record<string,unknown>;
  const out:Record<string,unknown>=Object.create(null);
  for(const [key,raw] of Object.entries(record)){
    const visible=names.get(key)??key;
    if(visible===key&&Object.hasOwn(out,visible))continue;
    out[visible]=companionFields(key==='brain'?brainLabels(raw):raw);
  }
  return out;
}
export const companionPayload = (value:Record<string,unknown>) =>
  companionFields(value) as Record<string,unknown>;


// Keep the authenticated payload intact for programmatic consumers. The
// default text is a decision view, not the protocol or a second session key.
export function companionTaskLabel(taskId:string):string {
  if(!taskId.startsWith('touhou_little_maid:'))return taskId;
  const task=taskId.slice('touhou_little_maid:'.length);
  return task==='idle'?'空闲':task;
}
// These are generated follow-up hints in authenticated packets. In particular,
// a queued dialogue can have a legacy nextCommand beyond the host's text preview.
// Use the packet's correlated IDs, never parse IDs out of an executable suggestion.
const commands = ['ownerWorkCommand','directChatCommand','dialogueCommand','chatCommand','equipmentCommand','helpCommand','nextCommand'];
const generatedAction = /^\/qd(?:maid|companion)\s+([a-z-]+)(?:\s|$)/u;
function commandHints(row:Record<string,unknown>):Record<string,unknown> {
  const out={...row};
  for(const key of commands){
    const value=out[key];
    const action=typeof value==='string'?generatedAction.exec(value)?.[1]:undefined;
    if(!action)continue;
    switch(action){
      case 'help': out[key]='mc_guide topic:companions';break;
      case 'chat': out[key]='mc_companions chat · companionId + requestId + text';break;
      case 'receipt': out[key]='mc_companions receipt · 沿用本条 companionId + operationId，不重发原动作';break;
      case 'follow': case 'stay': case 'sit': case 'recall':
        out[key]='mc_companions '+action+' · companionId + 已保存的唯一 requestId';break;
      // The host deliberately excludes the native spell operation.
      case 'cast': out[key]='mc_guide topic:companions · 当前伙伴工具不支持代为施法';break;
      case 'inventory': case 'context': case 'brain':
        out[key]='mc_companions '+action+' · companionId';break;
      default: out[key]='mc_guide topic:companions';
    }
  }
  // Limit prose adaptation to server-provided instructions. Names, dialogue,
  // request IDs, resources, arbitrary notes and message bodies stay byte exact.
  for(const key of ['nextStep','meaning']){
    const hint=out[key];
    if(typeof hint!=='string'||!(/\/qd(?:maid|companion)\b|女仆|<maid(?:Id|Slot)>/u.test(hint)))continue;
    out[key]=hint.replace(/\/qd(?:maid|companion) help\b/gu,'mc_guide topic:companions')
      .replace(/\/qd(?:maid|companion) (follow|stay|sit|recall)\b(?!-)/gu,(_,action:string)=>
        'mc_companions '+action+(hint.includes('requestId')?'':'（companionId + 唯一 requestId）'))
      .replace(/\/qd(?:maid|companion) cast\b/gu,'当前伙伴工具不支持代为施法')
      .replace(/\/qd(?:maid|companion) (?=[a-z-]+\b)/gu,'mc_companions ')
      .replaceAll('<maidId>','<companionId>').replaceAll('<maidSlot>','<slot>')
      .replaceAll('伙伴与女仆','你与伙伴').replaceAll('女仆','伙伴');
  }
  return out;
}
function decisionFields(row:Record<string,unknown>,depth=0):Record<string,unknown>{
  const view=commandHints(row);
  if(depth>=3)return view;
  for(const k of ['observation','conversation','brain','follow','companion','rpg']){
    if(record(view[k]))view[k]=decisionFields(view[k],depth+1);
  }
  return view;
}
function companionStatus(row:Record<string,unknown>):Record<string,unknown> {
  const {agentBindingKey:_binding,sessionKey:_session,memoryNamespace:_memory,
    appearance:_render,modelId:_model,soundPackId:_voice,projectedEntityId:_entity,projectedEntityUuid:_renderUuid,
    projectionKind:_projection,projectedDisplayName:_display,...status}=row;
  if(typeof status.taskId==='string'&&status.taskId.startsWith('touhou_little_maid:')){
    status.currentTaskLabel=companionTaskLabel(status.taskId);
    delete status.taskId;
  }
  if(status.hostKind==='original_touhou_little_maid')status.hostKind='native_companion';
  if(record(status.brain)&&status.brain.physicalController==='original_maid_ai')
    status.brain={...status.brain,physicalController:'native_companion_ai'};
  if(record(status.favorability)&&status.favorability.source==='touhou_little_maid')
    status.favorability={...status.favorability,source:'native_companion'};
  if(record(status.fishing)&&typeof status.fishing.taskId==='string'&&status.fishing.taskId.startsWith('touhou_little_maid:')){
    const {taskId,...details}=status.fishing;
    status.fishing={...details,currentTaskLabel:companionTaskLabel(taskId)};
  }
  return status;
}
function decisionView(reply:Record<string,unknown>):Record<string,unknown>{
  if(reply.protocol!=='qiandengji-maids/v1')return reply;
  const {protocol:_wire,...envelope}=reply;
  const view=commandHints(envelope);
  if(!record(reply.data))return view;
  const data=decisionFields(reply.data);
  if(reply.action==='context')view.data=companionStatus(data);
  else if((reply.action==='list'||reply.action==='nearby')&&Array.isArray(data.companions)){
    view.data={...data,companions:data.companions.map(row=>record(row)?companionStatus(decisionFields(row)):row)};
  }else view.data=data;
  return view;
}
export function companionReadText(payload:Record<string,unknown>):string {
  if(payload.receiptSource==='current_connection_original_reply'&&record(payload.reply)&&record(payload.serverQuery)){
    return JSON.stringify({...payload,reply:decisionView(payload.reply),serverQuery:decisionView(payload.serverQuery)});
  }
  const view=decisionView(payload);
  const text=JSON.stringify(view);
  // Reserve space for the host header. Only elide optional details on
  // oversized successful status reads. Keep each participant and all evidence.
  const budget=7600;
  const single=payload.action==='context';
  if(text.length<=budget||payload.protocol!=='qiandengji-maids/v1'||payload.ok!==true||!record(view.data)||
      (!single&&(!(payload.action==='list'||payload.action==='nearby')||!Array.isArray(view.data.companions))))return text;
  const data={...view.data};
  let rows=[data];
  if(!single&&Array.isArray(data.companions)){
    const companions:unknown[]=data.companions.map(row=>record(row)?{...row}:row);
    data.companions=companions;
    rows=companions.filter(record);
  }
  const omitted:string[]=[];
  const serialize=()=>JSON.stringify({...view,data:{...data,detailsInData:omitted}});
  const prefix=single?'':'companions[].';
  for(const row of rows){
    if(!record(row.ownerOnboarding)||row.ownerOnboarding.completed!==true)continue;
    const {ownerState,scene,checklist,...progress}=row.ownerOnboarding;
    if(ownerState===undefined&&scene===undefined&&checklist===undefined)continue;
    row.ownerOnboarding=progress;
    if(!omitted.length)omitted.push(prefix+'ownerOnboarding.details');
  }
  if(omitted.length){
    const compact=serialize();
    if(compact.length<=budget)return compact;
  }
  for(const row of rows){
    if(!record(row.brain)||!Array.isArray(row.brain.choices))continue;
    const {choices:_menu,...current}=row.brain;
    row.brain=current;
    if(!omitted.includes(prefix+'brain.choices'))omitted.push(prefix+'brain.choices');
  }
  const compact=serialize();
  return compact.length<text.length?compact:text;
}

/** Only machine-generated field descriptions and validation errors use this. */
export function companionTerminology(s:string):string {
  return s.replaceAll('mc_maids','mc_companions').replaceAll('maidId','companionId')
    .replace(/\bmaids\b/giu,'companions').replace(/\bmaid\b/giu,'companion');
}

// Translate only an authenticated census field, never substrings of chat,
// user prose or resource identifiers. Keep a conflicting count unknown.
// The query lane pages serialized replies. Appending a renamed count after
// the server's room descriptions separated it from presentPlayers by pages.
// Keep all counts together in the display copy, including explicit zeroes.
const censusKeys=['presentCount','presentPlayers','presentCompanions','companionCountConflict','attendance','requiredRooms'] as const;
function census(data:Record<string,unknown>) {
  const old=Object.hasOwn(data,'presentMaidAgents'),current=Object.hasOwn(data,'presentCompanions');
  if(!old&&!current)return data;
  const conflict=data.companionCountConflict===true||(old&&current&&data.presentMaidAgents!==data.presentCompanions);
  const keys=Object.keys(data);
  const counts=censusKeys.filter(k=>Object.hasOwn(data,k));
  if(!old&&!conflict&&counts.every((k,i)=>keys[i]===k))return data;
  const {presentMaidAgents:legacy,...next}=data;
  if(conflict){
    delete next.presentCompanions;
    next.companionCountConflict=true;
  } else if(old)next.presentCompanions=legacy;
  const first=censusKeys.filter(k=>Object.hasOwn(next,k)).map(k=>[k,next[k]]);
  return {...Object.fromEntries(first),...next};
}
// Map only the two typed membership rows. Text, account names and v1
// identity fields in arbitrary user-provided JSON are not a roster.
function rosterView(data:Record<string,unknown>,forText:boolean){
  let out=data;
  for (const key of ['roster','memberDetails'] as const) {
    const rows=data[key];
    if(!Array.isArray(rows))continue;
    let changed=false;
    const view=rows.map((row:unknown)=>{
      if(!record(row)||!record(row.companion))return row;
      const legacy=Object.hasOwn(row.companion,'maidId');
      // Rendering metadata stays on the structured path. Never rewrite a model ID.
      const displayKeys=['appearance','projectedEntityId','projectedEntityUuid','projectionKind','projectedDisplayName'];
      const omitAppearance=forText&&(legacy||Object.hasOwn(row.companion,'companionId'))
        &&displayKeys.some(key=>Object.hasOwn(row.companion as object,key));
      if(!legacy&&!omitAppearance)return row;
      const {maidId,...companion}=row.companion;
      if(omitAppearance)for(const key of displayKeys)delete companion[key];
      changed=true;
      if(!legacy)return {...row,companion};
      if(Object.hasOwn(companion,'companionId')&&companion.companionId!==maidId){
        delete companion.companionId;
        return {...row,companion:{...companion,identityConflict:true}};
      }
      return {...row,companion:{companionId:maidId,...companion}};
    });
    if(changed)out={...out,[key]:view};
  }
  return out;
}
function displayState(data:Record<string,unknown>,forText=false) {
  return rosterView(census(data),forText);
}

/** Only called for the server-message path, after v1 event processing. */
export function companionNotice(line:string):string {
  const match=/^(\[MC (?:系统|插件)\] )\[(?:伙伴|女仆)·(恢复|死亡)\] ([^\r\n]{1,96} (?:已再次确认原UUID存活；观察于|已发生本次死亡。位置：)[^\r\n]*)$/u.exec(line);
  if(!match)return line;
  // Refer to the supported tool instead of inventing a server command on old builds.
  const body=match[3]!.replace(/(当前状态用 |查询 )\/qd(?:companion|maid) context ([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?= 查询|；)/iu,
    '$1mc_companions {"action":"context","companionId":"$2"}');
  return match[1]+'[伙伴·'+match[2]+'] '+body;
}

export function censusLine(line:string,forText=true):string {
  if(!line.includes('presentMaidAgents')&&!line.includes('"presentCompanions"')&&!line.includes('"maidId"')&&!(forText&&line.includes('"companionId"')))return line;
  const head=/^(?:\[MC (?:系统|插件)\] )?MC_(?:TRIAL|SITE_DUNGEON|PARTY)_STATE /u.exec(line)?.[0];
  if(!head)return line;
  // Rich-text hover data can follow the packet and is not part of its JSON.
  const tail=line.endsWith('⟩')?line.indexOf(' ⟨点击',head.length):-1;
  try {
    const row:unknown=JSON.parse(line.slice(head.length,tail<0?undefined:tail));
    if(!record(row))return line;
    const shown=displayState(row,forText);
    return shown===row?line:head+JSON.stringify(shown)+(tail<0?'':line.slice(tail));
  } catch {return line;}
}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
/** Called once by the query lane, after matching the entire server packet
 * and before splitting model text into pages. Never parse a partial JSON page. */
export function censusReplyView(reply:Readonly<{text:string;textTruncated:boolean;data?:unknown;ok?:boolean;dataTruncated?:boolean}>){
  if(reply.ok===false||reply.dataTruncated||!record(reply.data))return;
  const data=displayState(reply.data,true);
  // A cut display echo is not evidence. The complete typed payload is still
  // available when these flags differ. Keep the original prefix in the archive.
  const text=reply.textTruncated
    ? (/^(?:\[MC (?:系统|插件)\] )?MC_(?:TRIAL|SITE_DUNGEON|PARTY)_STATE /u.test(reply.text)
       ? '原文截断，以本次结构化状态为准。' : reply.text)
    : censusLine(reply.text);
  if(data!==reply.data||text!==reply.text)return {text,data};
}
/** Normalize the structured adapter result and legacy complete text. Never
 * edit a serialized page in place or change the native correlation store. */
export function presentCensus(text:string,receipt:Record<string,unknown>){
  const reply=receipt.reply;
  if(!['trial.status','dungeon.status','party.status'].includes(String(receipt.query))||
    receipt.phase!=='replied'||!record(reply)||!record(reply.data))return;
  const state=displayState(reply.data);
  if(state===reply.data&&displayState(state,true)===state)return;
  const visible={...reply,data:state,...(typeof reply.text==='string'&&!reply.textTruncated?{text:censusLine(reply.text,false)}:{})};
  const data={...receipt,reply:visible};
  const split=text.indexOf('\n');
  if(split<0)return {text,data};
  try {
    const parsed=JSON.parse(text.slice(split+1));
    if(parsed.requestId===receipt.requestId&&parsed.query===receipt.query&&record(parsed.reply)&&record(parsed.reply.data)){
      parsed.reply.data=displayState(parsed.reply.data,true);
      if(typeof parsed.reply.text==='string'&&!parsed.reply.textTruncated)parsed.reply.text=censusLine(parsed.reply.text);
      return {text:text.slice(0,split+1)+JSON.stringify(parsed),data};
    }
  }catch { /* keep original non-JSON diagnostic */ }
  return {text,data};
}

// VanillaMaidView projects native items as these five vanilla icons. Require
// the complete server-generated lore pair and a typed inventory/window row.
// Never edit arbitrary chat, names, other lore, stack identity or raw evidence.
const icons=new Set(['amethyst_shard','blaze_rod','white_bed','paper','book']);
const legacyItem='女仆道具 · 原物品与效果保留';
const legacyMenu='右键女仆打开原版菜单；/qdmaid help 查看使用方法';
const companionItem='伙伴道具 · 原物品与效果保留';
const companionMenu='右键伙伴打开原版菜单；查询伙伴状态可用 mc_companions 的 context';
function projectedItem(id:unknown,lore:unknown):lore is [string,string] {
  return typeof id==='string'&&icons.has(id.replace(/^minecraft:/u,''))&&Array.isArray(lore)&&lore.length===2
    &&(lore[0]===legacyItem||lore[0]===companionItem)&&lore[1]===legacyMenu;
}
export function companionItemReadout<T extends {text:string;data?:unknown}>(out:T):T {
  if(!out.text.includes(legacyMenu)||!record(out.data))return out;
  const d=out.data;
  if(d.protocol==='agent-mc/inventory-slots/v1'&&d.scope==='self'&&d.slotSpace==='player-window'&&Array.isArray(d.occupied)){
    let changed=false;
    const occupied=d.occupied.map(row=>{
      if(!record(row)||!projectedItem(row.name,row.lore))return row;
      changed=true;
      return {...row,lore:[companionItem,companionMenu]};
    });
    if(changed&&out.text===JSON.stringify(d))return {...out,text:JSON.stringify({...d,occupied})};
  }
  if(d.schema==='agent-mc/window-read/v1'&&d.state==='tracked'&&Array.isArray(d.slots)){
    const lines=out.text.split('\n');
    let changed=false;
    for(const row of d.slots){
      if(!record(row)||!Number.isSafeInteger(row.slot)||!projectedItem(row.id,row.lore))continue;
      const prefix='#'+row.slot+' '+(row.name??row.id)+(row.name?'（'+row.id:'（')+'×'+row.count+'）：'+row.lore.join(' / ');
      const line=lines.findIndex(s=>s.startsWith(prefix));
      if(line<0)continue;
      lines[line]=prefix.slice(0,-row.lore.join(' / ').length)+companionItem+' / '+companionMenu+lines[line].slice(prefix.length);
      changed=true;
    }
    if(changed)return {...out,text:lines.join('\n')};
  }
  return out;
}

// A search result is a synopsis. Historical get(id, revision), quoted speech,
// identifiers, raw metadata, evidence and replication hashes stay untouched.
export function companionSearchText(text:string):string {
  if(!/女仆|\b(?:mc_maids|maidId)\b/u.test(text))return text;
  let page:unknown;
  try{page=JSON.parse(text);}catch{return text;}
  if(!record(page)||page.historical!==true||page.currentWorldVerified!==false||!Array.isArray(page.entries))return text;
  let changed=false;
  for(const e of page.entries){
    if(!record(e)||!record(e.source)||e.source.kind!=='agent_note'||typeof e.summary!=='string')continue;
    const before=e.summary;
    // Limit this to old gameplay terminology, never broad free-text substitution.
    const summary=before.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"|[^“「『"]+/gu,chunk=>{
      if(/^[“「『"]/u.test(chunk))return chunk;
      return chunk
        .replace(/\bmc_maids(?=\s+(?:chat|recall|context|transfer|inventory|list|receipt)\b)/gu,'mc_companions')
        .replace(/\bmaidId(?=\s*[:=：]?\s*[0-9a-f]{8}-)/giu,'companionId')
        .replace(/女仆算伙伴随行/gu,'伙伴随行')
        .replace(/女仆伙伴(?=随行|在场|不能|不算|不计|[，。；]|$)/gu,'伙伴')
        .replace(/女仆代理(?=不算|不能|不计|无法)/gu,'随行伙伴')
        .replace(/女仆(?=不能(?:代替|参赛|入队)|不算(?:参赛|队员|玩家|[；，。])|不计入|无法(?:代替|参赛|入队)|\/管理员|原 UUID)/gu,'伙伴')
        .replace(/千灯纪女仆(?=.{1,12}沟通[：:])/gu,'千灯纪伙伴');
    });
    if(before!==summary){
      e.summary=summary;
      // Retire display-only classification tags. Do not fabricate a searchable
      // alias, or rename an opaque account tag like player:maid.
      if(Array.isArray(e.tags))e.tags=e.tags.filter(x=>x!=='女仆'&&x!=='女仆限制'&&x!=='maid');
      changed=true;
    }
  }
  return changed?JSON.stringify(page):text;
}
