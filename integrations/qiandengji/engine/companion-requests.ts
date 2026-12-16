import {createHash,randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,renameSync,statSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const capacity=2048;
function digest(...parts:string[]){
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}
export type Reservation = {ok:true;cancelUnsent():void} | {ok:false;reason:'request_id_conflict'|'request_history_unavailable'};

/** One synchronous writer per engine data directory. This is only a bounded
 * negative check, never a source of positive delivery or completion evidence.
 * The server's operation namespace survives reconnects and dimension changes,
 * and is shared between chat, native modes and queued commands. */
export function reserveCompanionOperation(
  dir:string, server:string, owner:string, companion:string, requestId:string
):Reservation {
  if(!dir)return {ok:true,cancelUnsent(){}};
  if(!owner||!server||!companion)return {ok:false,reason:'request_history_unavailable'};
  const folder=join(dir,'companion-request-ids');
  const scope=digest(server,owner.toLowerCase());
  const file=join(folder,scope+'.json');
  const key=digest(scope,companion.toLowerCase(),requestId);
  function read():string[]{
    if(!existsSync(file))return [];
    if(statSync(file).size>capacity*68)throw Error('request history oversized');
    const rows:unknown=JSON.parse(readFileSync(file,'utf8'));
    if(!Array.isArray(rows)||rows.length>capacity||rows.some(x=>typeof x!=='string'||!/^[0-9a-f]{64}$/.test(x))){
      throw Error('invalid request history');
    }
    return rows;
  }
  function save(rows:string[]){
    const tmp=file+'.'+randomUUID()+'.tmp';
    try{
      writeFileSync(tmp,JSON.stringify(rows),{flag:'wx',mode:0o600});
      renameSync(tmp,file);
    }catch(error){
      try{unlinkSync(tmp);}catch{}
      throw error;
    }
  }
  try{
    mkdirSync(folder,{recursive:true});
    const rows=read();
    if(rows.includes(key))return {ok:false,reason:'request_id_conflict'};
    save([...rows.slice(1-capacity),key]);
    return {ok:true,cancelUnsent(){
      // The only release case is a proven synchronous queue refusal before
      // admission. Lost acknowledgements, transport throws and restarts never
      // release a key. Failure to persist a release stays conservative.
      try{
        const current=read();
        if(current.at(-1)===key)save(rows);
      }catch{}
    }};
  }catch{return {ok:false,reason:'request_history_unavailable'};}
}
