import {expect,it,vi} from 'vitest';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {ShopLocations,quotePageHint} from '../integrations/qiandengji/engine/merchant-reads.ts';
import {stashFind,stashFindRead} from '../integrations/qiandengji/engine/stash-find.ts';

const view={ownerUuid:'00000000-0000-4000-8000-000000000101',worldKey:'test',revision:7,connection:1,at:[4,2,-3]};
const denied='MC_TRADE '+JSON.stringify({type:'result',schema:1,status:'denied',reason:'page_out_of_range',nextStep:'one page'});
const page='/mycli trade sell wheat 8';
const lookup='/mycli arena stash find ';

it('round-trips only exact aliases of the one-material stash read',()=>{
  const def=stashFind(view.ownerUuid);
  for(const prefix of ['','minecraft:'])for(const suffix of ['',' --json']){
    const read=stashFindRead(lookup+prefix+'sticky_piston'+suffix);
    expect(read).toEqual({query:'storage.find',arguments:['sticky_piston']});
    expect(def.command(read!.arguments)).toBe(lookup+'minecraft:sticky_piston --json');
  }
  for(const raw of ['help','--help','--help --json','minecraft:','a','mod:rod','minecraft:foo:bar','oak_log 2','dirt\n',
    'apple --confirm','apple  --json','ice --json --json','煤炭','wheat\t--json','x'.repeat(65)]){
    expect(stashFindRead(lookup+raw)).toBeUndefined();
  }
  expect(stashFindRead('/mycli arena stash take 14 4')).toBeUndefined();
});

it('dispatches only a typed read, keeps abort, pager and failures intact',async()=>{
  const read={text:'verified test record',data:{phase:'replied'}};
  const submit={text:'submitted',data:{status:'client_submitted',sent:true}};
  const raw=vi.fn(async()=>submit);
  const queryServer=vi.fn(async()=>read);
  const w=Object.assign(Object.create(QiandengjiEngine.prototype),{queryServer});
  const spy=vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'tools')
    .mockReturnValue([{name:'mc_command',handler:raw}]);
  try{
    const tool=w.tools()[0];
    const signal=new AbortController().signal;
    const args={action:'run',command:lookup+'sticky_piston'};
    expect(await tool.handler(args,{signal})).toEqual(read);
    expect(raw).not.toHaveBeenCalled();
    expect(queryServer).toHaveBeenCalledWith({query:'storage.find',arguments:['sticky_piston']},signal);
    await expect(tool.handler(args,{signal:AbortSignal.abort()})).rejects.toThrow();
    expect(queryServer).toHaveBeenCalledTimes(1);
    const request={action:'run',command:page};
    const result=await tool.handler(request,{signal});
    expect(raw).toHaveBeenCalledWith(request,{signal});
    expect(result.data).toEqual(submit.data);
    expect(result.text).toContain('8 是报价页码');
    expect(result.text).toContain('"sell","wheat"');
    const fail={failed:true,text:'blocked',data:{sent:false,status:'denied'}};
    raw.mockResolvedValueOnce(fail);
    expect(await tool.handler(request,{signal})).toEqual(fail);
  }finally{spy.mockRestore()}
});

it('explains single item price pages without guessing at numbers in names or flags',()=>{
  expect(quotePageHint('/mycli trade buy minecraft:bread 1')).toContain('未买卖');
  for(const tail of ['wheat','wheat 8 --merchant s-12345678','red mushroom 8','8','8 1','wheat +1','wheat 9\n']){
    expect(quotePageHint('/mycli trade sell '+tail)).toBeUndefined();
  }
  expect(quotePageHint('/shop sell wheat 8')).toBeUndefined();
});

it('only coalesces the identical page briefly after a scoped denial, without extending the timer',()=>{
  const l=new ShopLocations();
  l.submitted(page,view,1000);
  expect(l.replay(page,view,1030)).toBeUndefined();
  l.tradeFeedback(denied,view,1095);
  for(const cmd of [page+'0','/mycli trade sell wheat','/mycli trade buy wheat 8','/mycli trade sell bread 8']){
    expect(l.replay(cmd,view,1100)).toBeUndefined();
  }
  expect(l.replay(page,view,1100)).toMatchObject({failed:true,data:{terminal:true,sent:false,retryable:false}});
  expect(l.replay(page,view,30999)?.text).toContain('首屏');
  expect(l.replay(page,view,31000)).toBeUndefined();
});

it('drops uncertain, stale, concurrent, foreign and superseded page errors',()=>{
  for(const patch of [{worldKey:'other'},{revision:8},{ownerUuid:'different'},{connection:12},{at:[5,2,-3]},{at:[]}]){
    const l=new ShopLocations();
    l.submitted(page,view,1000);
    l.tradeFeedback(denied,{...view,...patch},1110);
    expect(l.replay(page,view,1220)).toBeUndefined();
    l.submitted(page,view,3000);
    l.tradeFeedback(denied,view,3110);
    expect(l.replay(page,{...view,...patch},3200)).toBeUndefined();
    expect(l.replay(page,view,3250)).toBeUndefined();
  }
  for(const text of ['MC_TRADE {}',denied+'x',denied.replace('page_out_of_range','other'),denied.replace('result','offers'),'[Player] '+denied]){
    const l=new ShopLocations();
    l.submitted(page,view,1000);
    l.tradeFeedback(text,view,1100);
    expect(l.replay(page,view,1300)).toBeUndefined();
  }
  for(const stamp of [990,2800]){
    const l=new ShopLocations();
    l.submitted(page,view,1000);
    l.tradeFeedback(denied,view,stamp);
    expect(l.replay(page,view,3000)).toBeUndefined();
  }
  for(const concurrent of ['before','after','clear','fresh']){
    const l=new ShopLocations();
    if(concurrent==='before')l.submitted('/mycli trade list',view,900);
    l.submitted(page,view,1000);
    if(concurrent==='after')l.submitted('/mycli trade buy bread',view,1030);
    l.tradeFeedback(denied,view,1150);
    if(concurrent==='clear')l.clear();
    if(concurrent==='fresh')l.tradeFeedback('MC_TRADE {"type":"offers"}',view,1190);
    expect(l.replay(page,view,1320)).toBeUndefined();
  }
});
