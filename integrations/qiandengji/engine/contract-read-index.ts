import {createHash,randomUUID} from 'node:crypto';
import {closeSync,fstatSync,mkdirSync,openSync,readFileSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {receiptRequest,type Receipt} from './contract-receipt.ts';

export type ReadPointer={id:string;run:string;ended:number};
type Partition={realm:string;account:string;agent:string};
const lifetime=72*60*60*1000;
function valid(p:ReadPointer,now:number){
  return p&&receiptRequest([p.id,p.run])&&Number.isSafeInteger(p.ended)&&p.ended>0&&p.ended<=now+5000&&now-p.ended<lifetime;
}

// A small index of lookup keys, never an offline ledger of successful work.
// One partition per server/actual world, account, host agent and player UUID.
export class ContractReadIndex {
  private readonly key:string;
  private readonly folder:string;
  private readonly path:string;
  constructor(dir:string,scope:Partition,world:string,private readonly owner:string){
    this.key=createHash('sha256').update(JSON.stringify([scope.realm,scope.account,scope.agent,world,owner])).digest('hex');
    this.folder=join(dir,'qiandengji-receipt-reads');
    this.path=join(this.folder,this.key+'.json');
  }
  load(now:number):ReadPointer[]{
    try{
      const fd=openSync(this.path,'r');
      try{
        const st=fstatSync(fd);
        if(!st.isFile()||st.size>8192)return [];
        const doc=JSON.parse(readFileSync(fd,'utf8'));
        if(doc?.schema!==1||doc.partition!==this.key||!Array.isArray(doc.keys)||doc.keys.length>8)return [];
        return doc.keys.filter((p:ReadPointer)=>valid(p,now)).map(({id,run,ended}:ReadPointer)=>({id,run,ended}));
      }finally{closeSync(fd);}
    }catch{return [];}
  }
  note(r:Receipt,now:number){
    if(!r||r.owner!==this.owner||!receiptRequest([r.id,r.run]))return;
    const rows=this.load(now);
    const keys=rows.filter(p=>p.id!==r.id||p.run!==r.run);
    const next={id:r.id,run:r.run,ended:r.ended??0};
    // Only a fresh personal commit creates a key. An unsuccessful read
    // invalidates it. Reading history can never extend the original lifetime.
    if(r.state==='completed'){
      if(r.source!=='commit'||!valid(next,now))return;
      keys.unshift(next);
    }else if(rows.length===keys.length)return;
    const tmp=this.path+'.'+randomUUID()+'.tmp';
    try{
      mkdirSync(this.folder,{recursive:true});
      writeFileSync(tmp,JSON.stringify({schema:1,partition:this.key,keys:keys.slice(0,8)}),{flag:'wx',mode:0o600});
      renameSync(tmp,this.path);
      return true;
    }catch{
      try{unlinkSync(tmp);}catch{}
      return false;
    }
  }
}
