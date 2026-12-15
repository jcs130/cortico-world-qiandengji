/** Presentation of the authenticated server protocol. Do not translate UUIDs,
 * request IDs, packet provenance, resource keys, player names or spoken text. */
const names = new Map([
  ['maidId','companionId'],['maids','companions'],['fullOriginalEntityMaid','originalEntity'],
  ['maidOperation','companionOperation'],['maidOperationId','companionOperationId'],
  ['maidObservation','companionObservation'],['maidObservations','companionObservations'],
  ['presentMaidAgents','presentCompanions'],['maidName','companionName'],['maidUuid','companionUuid'],
]);
export function companionFields(value:unknown):unknown {
  if(Array.isArray(value))return value.map(companionFields);
  if(value===null||typeof value!=='object')return value;
  // Keep the validated native ID if a packet also carries a migration alias.
  const record=value as Record<string,unknown>;
  const out:Record<string,unknown>=Object.create(null);
  for(const [key,raw] of Object.entries(record)){
    const visible=names.get(key)??key;
    if(visible===key&&Object.hasOwn(out,visible))continue;
    out[visible]=companionFields(raw);
  }
  return out;
}
export const companionPayload = (value:Record<string,unknown>) =>
  companionFields(value) as Record<string,unknown>;

/** Only machine-generated field descriptions and validation errors use this. */
export function companionTerminology(s:string):string {
  return s.replaceAll('mc_maids','mc_companions').replaceAll('maidId','companionId')
    .replace(/\bmaids\b/giu,'companions').replace(/\bmaid\b/giu,'companion');
}

// Translate only an authenticated census field, never substrings of chat,
// user prose or resource identifiers. Keep a conflicting count unknown.
function census(data:Record<string,unknown>) {
  if(!Object.hasOwn(data,'presentMaidAgents'))return data;
  const {presentMaidAgents:legacy,...next}=data;
  if(Object.hasOwn(next,'presentCompanions')&&legacy!==next.presentCompanions){
    delete next.presentCompanions;
    next.companionCountConflict=true;
  } else next.presentCompanions=legacy;
  return next;
}
export function censusLine(line:string):string {
  if(!line.includes('presentMaidAgents'))return line;
  const match=/^((?:\[MC (?:系统|插件)\] )?MC_(?:TRIAL|SITE_DUNGEON)_STATE )(\{[^\r\n]*\})$/u.exec(line);
  if(!match)return line;
  try {
    const row=JSON.parse(match[2]!);
    const displayed=census(row);
    return displayed===row?line:match[1]+JSON.stringify(displayed);
  } catch {return line;}
}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
/** A full, matching result may be displayed using companion counts. Paged
 * receipt offsets, truncated text and the native correlation store stay raw. */
export function presentCensus(text:string,receipt:Record<string,unknown>){
  const reply=receipt.reply;
  if(!['trial.status','dungeon.status'].includes(String(receipt.query))||
    receipt.phase!=='replied'||!record(reply)||!record(reply.data)||!Object.hasOwn(reply.data,'presentMaidAgents'))return;
  const visible={...reply,data:census(reply.data),...(typeof reply.text==='string'&&!reply.textTruncated?{text:censusLine(reply.text)}:{})};
  const data={...receipt,reply:visible};
  const split=text.indexOf('\n');
  if(split<0)return {text,data};
  try {
    const parsed=JSON.parse(text.slice(split+1));
    if(parsed.requestId===receipt.requestId&&parsed.query===receipt.query&&record(parsed.reply)&&record(parsed.reply.data)){
      parsed.reply.data=census(parsed.reply.data);
      if(typeof parsed.reply.text==='string'&&!parsed.reply.textTruncated)parsed.reply.text=censusLine(parsed.reply.text);
      return {text:text.slice(0,split+1)+JSON.stringify(parsed),data};
    }
  }catch { /* keep original non-JSON diagnostic */ }
  return {text,data};
}
