import { expect, it, vi } from 'vitest';
import { ServerQueryLane } from 'agent-mc-world/extension';
import * as client from 'agent-mc-world/client';
import { merchantOffers as q, merchantQuoteIssue, ShopLocations } from '../integrations/qiandengji/engine/merchant-reads.ts';
import { QIANDENGJI_SERVER_QUERIES as defs } from '../integrations/qiandengji/engine/server-query.ts';
import { tradeView } from '../integrations/qiandengji/engine/event-projection.ts';

const id='12345678-1234-1234-1234-123456789abc';
const item={id:'minecraft:bread',name:'面包',count:6,enchantments:{},details:''};
const coin={...item,id:'minecraft:emerald',name:'绿宝石',count:1};
const offers=[1,2,3,4].map(recipe=>({
  merchantId:'v-12345678',uuid:id,entityUuid:id,name:'摊位',profession:'农民',source:'vanilla',
  recipe,direction:'player_buys',costs:[coin],result:item,outOfStock:recipe===3,remainingUses:recipe===3?0:2,
  priceScope:'current_recipe_reference',observedAt:123,location:{world:'world',x:1,y:64,z:3},
}));
const page={schema:1,type:'offers',mode:'merchant',query:'v-12345678',page:1,pages:2,total:6,merchantCount:1,
  scope:'loaded_merchants_only',truncated:false,shopkeepers:'ready',unavailableMerchants:0,observedAt:123,offers,
  nextStep:'trade info <商人ID> 查看，trade locate <商人ID> 定位，步行到场右键交易。'};
const msg=(patch:object={})=>'MC_TRADE '+JSON.stringify({...page,...patch});
const who='fixture';

it('routes only exact catalog reads, never purchases, IDs as item quantities, flags or confirmations',()=>{
  const exact=(client as {exactServerRead?:(s:string,queries:typeof defs)=>unknown}).exactServerRead;
  expect(defs.filter(d=>d.id===q.id)).toEqual([q]);
  for(const args of [['info','v-12345678'],['buy'],['list'],['find','minecraft:bread'],['sell','绿宝石']]){
    const cmd='/mycli trade '+args.join(' ');
    expect(q.command(args)).toBe(cmd);
    if(exact)expect(exact(cmd,defs)).toEqual({query:q.id,arguments:args});
  }
  for(const args of [[],['list','2'],['shop','buy'],['buy','1'],['buy','bread','2'],['sell','s-12345678'],
    ['sell','--json'],['find'],['buy','a\n'],['sell','a b'],['info','bread'],['info','s-12345678','1'],
    ['locate','s-12345678'],['wallet'],['recycle','sell'],['buy','a;op']])expect(q.command(args)).toBeNull();
});

it('shares the pending and just-completed merchant receipt, preserves all rows and trusts no stale or mismatched reply',()=>{
  const lane=new ServerQueryLane(), send=vi.fn(), ctx={username:who,generation:'one',afterSequence:4,send};
  const request={query:q.id,arguments:['info',page.query]};
  try {
    const first=lane.call(request,defs,ctx);
    expect(send).toHaveBeenCalledWith('/mycli trade info v-12345678');
    expect(lane.call(request,defs,ctx).data?.requestId).toBe(first.data?.requestId);
    expect(lane.receive(msg(),'two',who,5)).toBe(false);
    expect(lane.receive(msg(),'one',who,4)).toBe(false);
    let seq=5;
    for(const patch of [{query:'s-12345678'},{mode:'all'},{page:2},{type:'result'},{schema:2},
      {offers:[{...offers[0],merchantId:'v-aabbccdd'}]},{truncated:true},{error:true}]){
      expect(lane.receive(msg(patch),'one',who,seq++)).toBe(false);
    }
    expect(lane.receive(msg(),'one',who,seq)).toBe(true);
    const cached=lane.call(request,defs,ctx);
    expect(send).toHaveBeenCalledTimes(1);
    expect(cached.data).toMatchObject({phase:'replied',requestId:first.data!.requestId,goal_completed:false,reply:{data:page}});
    const input={ok:true,text:msg(),data:page,textTruncated:false};
    const view=q.presentReply(input)!;
    expect(view.text).not.toContain(id);
    for(const n of [1,2,3,4])expect(view.text).toContain('#'+n);
    expect(view.text).toContain('非成交');
    expect(view.text).toContain('缺货');
    // Older clients retain native receipts and do not support display projections.
    expect(cached.text.includes('非成交') || cached.text.includes(id)).toBe(true);
    for(const patch of [{textTruncated:true},{dataTruncated:true},{ok:false},{text:msg({error:true})}])
      expect(q.presentReply({...input,...patch})).toBeUndefined();
  }finally{lane.reset('test')}
});

it('separates buy, sell, mixed and zero local results without implying inventory or execution',()=>{
  const sold={...offers[0],direction:'player_sells',costs:[item],result:coin};
  expect(q.matchReply(msg({mode:'sell',query:'面包'}),['sell','面包'],who)).toBeNull();
  expect(q.matchReply(msg({mode:'sell',query:'面包',offers:[sold]}),['sell','面包'],who)?.ok).toBe(true);
  expect(q.matchReply(msg({mode:'all',query:'',offers:[sold,offers[0]]}),['list'],who)?.ok).toBe(true);
  expect(q.matchReply(msg({mode:'all',query:'面包'}),['find','面包'],who)?.ok).toBe(true);
  const empty={...page,mode:'buy',query:'bread',offers:[],merchantCount:0,total:0,pages:1,
    nextStep:'换物品名或等商人所在区块加载后重查；这不代表全世界无人出售。注意 trade buy/sell 仅查报价不扣款，实际购买需到商人旁右键交易。'};
  expect(q.matchReply(msg(empty),['buy','bread'],who)?.ok).toBe(true);
  expect(tradeView(empty)?.text).toContain('不能推断全服');
  expect(tradeView({...empty,unavailableMerchants:1})).toBeNull();
  expect(tradeView({...empty,total:1})).toBeNull();
  expect(q.matchReply(msg(empty),['buy','bread'],'')).toBeNull();
});

it('holds only actual unframed listings for five seconds without renewing the window or inventing a result',()=>{
  const ledger=new ShopLocations(), view={ownerUuid:id,connection:1,worldKey:'a',revision:1};
  const cmd='/mycli world shops';
  expect(ledger.replay(cmd,view)).toBeUndefined();
  ledger.submitted(cmd,view,100);
  expect(ledger.replay(cmd+' buy',view,101)).toBeUndefined();
  expect(ledger.replay(cmd,view,5099)?.data).toMatchObject({sent:false,status:'unconfirmed'});
  expect(ledger.replay(cmd,view,5100)).toBeUndefined();
  for(const patch of [{connection:2},{worldKey:'b'},{revision:2},{ownerUuid:'other'}]){
    ledger.submitted(cmd,view,100);
    expect(ledger.replay(cmd,{...view,...patch},200)).toBeUndefined();
    expect(ledger.replay(cmd,view,201)).toBeUndefined();
  }
  ledger.submitted(cmd,view,100);
  ledger.clear();
  expect(ledger.replay(cmd,view,101)).toBeUndefined();
});

it('distinguishes a shop projection from a proven village purchase without authorizing a player click',()=>{
  const {remainingUses,...row}=offers[0];
  const shop={...row,source:'shopkeepers',merchantId:'s-12345678',priceScope:'viewer_quote'};
  const body={...page,mode:'all',query:'',merchantCount:2,offers:[shop,offers[1]]};
  const supplied=JSON.stringify(body);
  const text=tradeView(body)!.text;
  expect(text).toContain('商店不计入村民收购');
  expect(text).toContain('核实同名同位置商人投影');
  expect(text).toContain('勿点普通玩家');
  expect(text).toContain('v-12345678');
  expect(text).toContain('s-12345678');
  expect(text.length).toBeLessThanOrEqual(900);
  expect(JSON.stringify(body)).toEqual(supplied);
  expect(tradeView(page)!.text).not.toContain('商人投影');
  expect(tradeView({...body,offers:[{...shop,merchantId:'v-12345678'}]})).toBeNull();
  expect(tradeView({...body,offers:[{...shop,remainingUses}]})).toBeNull();
});

it('rejects only the mistaken catalog purchase form, preserving normal read commands',()=>{
  const sell='/mycli trade sell wheat';
  expect(merchantQuoteIssue(sell+' 8 --merchant s-12345678')).toContain('trade info s-12345678');
  expect(merchantQuoteIssue('/mycli trade buy minecraft:bread --merchant v-12345678')).toContain('仅查报价');
  for(const command of [sell,sell+' 8',sell+' --merchant a-12345678',sell+' 8 --merchant s-12345678 extra',
    '/mycli trade info s-12345678','/mycli trade find wheat','/mycli trade list','/mycli trade buy 绿宝石','/shop buy bread']){
    expect(merchantQuoteIssue(command)).toBeUndefined();
  }
});
