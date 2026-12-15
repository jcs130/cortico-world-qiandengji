type View={ownerUuid:string;connection:number;worldKey:string;revision:number};
type Goal={target?:string|null;text:string;status?:string};
type Item={name:string};
type Inventory={slots:readonly (Item|null|undefined)[]};
type Row=Record<string,unknown>;
const record=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const armor=[
  {id:'iron_boots',name:'铁靴子',part:'靴子',worn:8,max:195},
  {id:'iron_leggings',name:'铁护腿',part:'护腿',worn:7,max:225},
  {id:'iron_chestplate',name:'铁胸甲',part:'胸甲',worn:6,max:240},
  {id:'iron_helmet',name:'铁头盔',part:'头盔',worn:5,max:165},
];
type Stock={slot:number;gear:typeof armor[number];at:number;price?:number;quoteOnly?:true};
const page=(slot:number)=>Math.ceil(slot/54);
const recent=(at:number,now:number,ms=300_000)=>now>=at&&now-at<ms;
const quote=/^\/mycli\s+(?:trade|arena|试炼)\s+recycle\s+quote\s+chest\s+(\d{1,3})(?:\s+1)?$/iu;
const sell=/^\/mycli\s+(?:trade|arena|试炼)\s+recycle\s+sell\s+([a-f0-9-]{36})$/iu;
const buy=/^\/mycli\s+(?:trade|arena|试炼)\s+shop\s+buy\s+([a-z0-9_]+)$/iu;
const listRow=/^chest 槽([1-9]\d{0,2}) · (铁靴子|铁护腿|铁胸甲|铁头盔) ×1；耐久 (\d+)\/(\d+)；单价 (\d+)金币。报价：\/mycli trade recycle quote chest \1 1$/u;
const quoted=/^【回收报价】(铁靴子|铁护腿|铁胸甲|铁头盔) ×1，可得 (\d+) 金币；尚未卖出，5分钟有效；不同槽位报价互不覆盖。确认：\/mycli trade recycle sell ([a-f0-9-]{36})；取消无需操作。$/u;

/** Recycle "chest" slots are personal-stash global indices. The list can
 * identify a candidate, never a withdrawal, equipped item or completed goal. */
export class TrialEquipment {
  private scope?:string;
  private missing?:{at:number;parts:string[]};
  private stock=new Map<number,Stock>();
  private pending?:{slot:number;at:number};
  private quotes=new Map<string,Stock>();
  private invalidated=-Infinity;
  clear(){
    this.scope=undefined;this.missing=undefined;this.invalidate(-Infinity);
  }
  private invalidate(now:number){
    this.pending=undefined;this.stock.clear();this.quotes.clear();this.invalidated=now;
  }
  private bind(view:View|undefined){
    if(!view||!view.worldKey||view.worldKey==='*'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(view.ownerUuid)
      ||!Number.isSafeInteger(view.connection)||!Number.isSafeInteger(view.revision))return false;
    const key=JSON.stringify([view.connection,view.ownerUuid,view.worldKey,view.revision]);
    if(this.scope!==key){this.clear();this.scope=key;}
    return true;
  }
  // Only the verified server feedback lane may call this method.
  feedback(text:string,view:View|undefined,name:string|undefined,now=Date.now()){
    if(!this.bind(view)||!view||!name||text.length>65536)return;
    if(text.startsWith('MC_TRIAL_STATE ')){
      let r:unknown;
      try{r=JSON.parse(text.slice('MC_TRIAL_STATE '.length));}catch{return;}
      if(!record(r)||r.schemaVersion!==1||r.activityType!=='trial_tower'||r.recipient!==name||
        r.worldKey!==view.worldKey||r.subjectUuid!==undefined&&r.subjectUuid!==view.ownerUuid)return;
      this.missing=r.active===false&&r.participant===false&&Array.isArray(r.missingEquipment)
        ?{at:now,parts:r.missingEquipment.filter(p=>typeof p==='string')}:undefined;
      return;
    }
    if(/^MC_(?:DUNGEON_START|TRIAL_RESULT|TRIAL_RETURN) /u.test(text)){this.missing=undefined;return;}
    if(/^MC_(?:STASH_(?:PUT|COLLECT|SHARE)|INVENTORY_(?:BATCH|TIDY)) /u.test(text)){this.invalidate(now);return;}
    const taken=/^MC_STASH_TAKE slot=(\d+) /u.exec(text);
    if(taken){this.stock.delete(+taken[1]);this.invalidated=now;return;}
    const listed=listRow.exec(text);
    if(listed){
      const slot=+listed[1],gear=armor.find(a=>a.name===listed[2]);
      if(slot<=540&&gear&&+listed[3]===gear.max&&+listed[4]===gear.max)
        this.stock.set(slot,{slot,gear,at:now,price:+listed[5]});
      else this.stock.delete(slot);
      return;
    }
    const changed=/^chest 槽(\d+) · /u.exec(text);
    if(changed){this.stock.delete(+changed[1]);return;}
    const sold=/^【回收成功】(.{1,32}) ×1；/u.exec(text);
    if(sold){
      for(const [slot,row] of this.stock)if(row.gear.name===sold[1])this.stock.delete(slot);
      this.invalidated=now;return;
    }
    if(text.startsWith('【回收报价】')){
      const q=quoted.exec(text),p=this.pending;
      this.pending=undefined;
      if(p&&q&&recent(p.at,now,5000)&&p.at>=this.invalidated){
        const gear=armor.find(a=>a.name===q[1]);
        if(!gear)return;
        let row=this.stock.get(p.slot);
        // A player can quote a known slot without listing it first. The quote
        // identifies the item for a recheck, never its condition or ownership.
        if(!row||row.gear!==gear||row.price!==+q[2]||!recent(row.at,now)){
          row={slot:p.slot,gear,price:+q[2],at:now,quoteOnly:true};
          this.stock.set(p.slot,row);
        }
        if(this.quotes.size>=32)this.quotes.delete(this.quotes.keys().next().value!);
        this.quotes.set(q[3],row);
      }
    }
  }
  terminal(receipt:unknown,view:View|undefined,name:string|undefined,now=Date.now()){
    if(!record(receipt)||!name||receipt.username!==name||!this.bind(view)
      ||(receipt.query!=='storage.stash'&&receipt.query!=='trade.recycle.list'))return;
    if(receipt.phase!=='replied'||receipt.outcomeUnknown!==false||!record(receipt.reply)
      ||receipt.reply.ok!==true||receipt.reply.dataTruncated||typeof receipt.sentAtMs!=='number'
      ||receipt.sentAtMs<=this.invalidated||!recent(receipt.sentAtMs,now))return;
    const d=receipt.reply.data;
    if(!record(d)||d.complete!==true||!Array.isArray(d.items)||!Array.isArray(receipt.arguments)||d.page!==Number(receipt.arguments[0]))return;
    if(receipt.query==='storage.stash'){
      // Stash pages have item IDs but no durability. Never upgrade this to a
      // full-durability observation or renew an older recycle quote.
      if(d.source!=='personal_stash'||d.occupiedOnPage!==d.items.length)return;
      for(const [slot,row] of this.stock)if(page(slot)===d.page&&row.at<=receipt.sentAtMs&&
        !d.items.some(v=>record(v)&&v.slot===slot&&v.id==='minecraft:'+row.gear.id&&v.count===1))this.stock.delete(slot);
      return;
    }
    for(const v of d.items){
      if(!record(v)||v.source!=='chest'||typeof v.slot!=='number'||!Number.isInteger(v.slot)||v.slot<1||v.slot>540)continue;
      const {slot,item}=v;
      if((this.stock.get(slot)?.at??0)>receipt.sentAtMs)continue;
      this.stock.delete(slot);
      if(!record(item)||item.quantity!==1)continue;
      const gear=armor.find(a=>'minecraft:'+a.id===item.id);
      if(gear&&item.maxDurability===gear.max&&item.remainingDurability===gear.max)
        this.stock.set(slot,{slot,gear,at:receipt.sentAtMs,price:Number(v.unitPrice)});
    }
  }
  submitted(command:string,view:View|undefined,now=Date.now()){
    if(!this.bind(view))return;
    const cmd=command.trim(),take=/^\/mycli\s+(?:arena|试炼)\s+(?:stash|储物)\s+take\s+(\d+)/iu.exec(cmd);
    if(take){this.stock.delete(+take[1]);this.invalidated=now;return;}
    if(!/\srecycle\s/iu.test(cmd))return;
    this.pending=undefined;
    const q=quote.exec(cmd);
    if(q&&+q[1]>0&&+q[1]<=540)this.pending={slot:+q[1],at:now};
    const sale=sell.exec(cmd);
    if(sale){
      const item=this.quotes.get(sale[1]);
      if(item){this.stock.delete(item.slot);this.quotes.delete(sale[1]);this.invalidated=now;}
      else this.invalidated=now;
    }
  }
  advice(command:string,view:View|undefined,inventory:Inventory|undefined,goals:()=>readonly Goal[],now=Date.now()){
    const cmd=command.trim(),sale=sell.exec(cmd),purchase=buy.exec(cmd);
    if(cmd&&!sale&&!purchase||!this.bind(view)||!this.stock.size||!Array.isArray(inventory?.slots))return;
    const missing=this.missing&&recent(this.missing.at,now)?this.missing.parts:undefined;
    if(!missing&&!cmd)return;
    const active=goals().filter(g=>g.status!=='paused'&&g.status!=='blocked');
    if(!active.some(g=>g.target==='trial_tower'||/试炼/u.test(g.text)))return;
    const match=sale&&this.quotes.get(sale[1]);
    const found=new Map<string,Stock>();
    for(const row of this.stock.values()){
      const {gear}=row;
      if(!recent(row.at,now)||missing&&!missing.includes(gear.part)||inventory.slots[gear.worn]!==null||
        inventory.slots.slice(9,45).some(v=>v?.name===gear.id)||sale&&match!==row||purchase&&purchase[1]!==gear.id)continue;
      if(!found.has(gear.id))found.set(gear.id,row);
    }
    if(!found.size)return;
    const items=[...found.values()].map(({gear,slot,quoteOnly})=>gear.name+'（'+gear.id+'）'+(quoteOnly?'耐久待核，':'满耐久，')+'第'+page(slot)+'页槽'+slot+
      '，mc_query storage.stash ["'+page(slot)+'"] 核对后 /mycli arena stash take '+slot+' 1');
    const cue=(missing?'试炼缺装，':'装备栏空，先核实 trial.status，')+'个人箱回收记录曾见'+items.join('；')+'。先查现货，按 MC_STASH_TAKE moved=1 和随身实物核实到账，再 equip 并复查 trial.status。';
    return cmd?'本次未发送。'+cue+(sale?'若确需出售，先暂停相关试炼目标并重新核价。':'若确需另购，明确填写购买份数。'):cue;
  }
}
