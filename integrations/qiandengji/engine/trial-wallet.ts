// A wallet payment, the personal settlement and the cleared room arrive
// separately. A room announcement, an eligible item or a repeated payment
// request cannot prove that this character received coins in this run.
type Transfer={run:string;floor:number;amount:number;at:number};
type Settlement=Transfer&{revision:number};
const positive=(v?:string)=>v&&/^[1-9]\d{0,8}$/u.test(v)?Number(v):0;
export class TrialWallet {
  private transfer?:Transfer;
  private settled?:Settlement;
  observe(text:string,recipient:string,now:number){
    if(!text.startsWith('MC_DUNGEON_LOOT ')||text.length>2048)return;
    const fields=new Map<string,string>();
    for(const token of text.slice('MC_DUNGEON_LOOT '.length).split(/\s+/u)){
      const pair=/^(\w+)=([^\s=]+)$/u.exec(token);
      if(!pair||fields.has(pair[1]))return;
      fields.set(pair[1],pair[2]);
    }
    if(fields.get('recipient')!==recipient)return;
    const floor=positive(fields.get('floor')),category=fields.get('category');
    if(!floor||floor>256)return;
    if(category==='difficulty_wallet'){
      const request=/^trial:([a-zA-Z0-9_-]{1,96}):([1-9]\d{0,2})$/u.exec(fields.get('request')??'');
      const amount=positive(fields.get('amount'));
      this.transfer=request&&Number(request[2])===floor&&fields.get('alreadyPaid')==='false'&&amount
        ?{run:request[1],floor,amount,at:now}:undefined;
      return;
    }
    if(category!=='coins_only'&&category!=='daily_items'&&category!=='daily_limit')return;
    const transfer=this.transfer,run=fields.get('run'),revision=positive(fields.get('revision'));
    this.transfer=undefined;
    this.settled=undefined;
    if(!transfer||!revision||category==='daily_limit'||now<transfer.at||now-transfer.at>2000||
       transfer.run!==run||fields.get('runId')!==run||floor!==transfer.floor||
       fields.get('credited')!=='true'||fields.get('coinsConfirmed')!=='true'||
       positive(fields.get('coinsDue'))!==transfer.amount)return;
    this.settled={...transfer,revision};
  }
  confirm(run:string,floor:number,revision:number,now:number){
    const receipt=this.settled;
    if(!receipt||receipt.run!==run||receipt.revision!==revision||receipt.floor!==floor||
      now<receipt.at||now-receipt.at>10000)return;
    this.settled=undefined;
    return {amount:receipt.amount,at:receipt.at};
  }
}
