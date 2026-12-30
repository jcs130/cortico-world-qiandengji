import {afterEach, expect, it, vi} from 'vitest';
import {RecycleQuotes} from '../integrations/qiandengji/engine/recycle-quotes.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {TrialSearchState} from '../integrations/qiandengji/engine/trial-search.ts';

const viewer={ownerUuid:'player-a',worldKey:'world:a',revision:1,connection:9};
const ask='/mycli trade recycle quote bag 31 1', json=ask+' --json';
const id='12345678-1234-1234-1234-000000002001', id2=id.replace('2001','2002');
const sell='/mycli trade recycle sell '+id;
const receipt=(patch:Record<string,unknown>={})=>'MC_ARENA_ECONOMY '+JSON.stringify({
  schemaVersion:1,action:'quote',queryOnly:false,success:true,pending:false,currency:'金币',reason:'ok',
  requestId:'12345678-1234-1234-1234-000000000001',source:'bag',slot:31,quantity:1,price:2,
  confirmCommand:sell,refreshCommand:ask,quoteId:id,validForSeconds:300,expiresAt:400_000,
  item:{id:'minecraft:iron_leggings',quantity:1,name:'untrusted name',serializedItemBase64:'unused'},
  ...patch,
});
afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();});

it('coalesces a second decision before delivery without extending the hold or selling anything',()=>{
  const book=new RecycleQuotes();
  expect(book.hold(json,viewer,99_999)).toBeUndefined();
  book.submitted(json,viewer,100_000);
  expect(book.hold(ask.replace('trade','arena'),viewer,100_010)?.data).toMatchObject({code:'quote_pending',sent:false,retryable:false});
  book.feedback(receipt(),viewer,100_080);
  const second=book.hold(ask,viewer,102_461)!;
  expect(second.data).toMatchObject({code:'quote_reused',quoteId:id,sent:false,effect:'unverified'});
  expect(second.text).toContain(sell);
  expect(second.text).not.toMatch(/untrusted|unused/);
  expect(book.hold(sell,viewer,104_700)).toBeUndefined();
  expect(book.hold(json,viewer,112_000)).toBeUndefined();
});

it('keeps independent slots, sources and amounts distinct and blocks stale or re-submitted sale ids',()=>{
  const book=new RecycleQuotes();
  book.submitted(json,viewer,100_000);
  book.feedback(receipt(),viewer,100_001);
  for(const cmd of [ask.replace('31','32'),ask.replace('bag','chest'),ask.slice(0,-1)+'2',
    '/mycli trade recycle list','/mycli trade recycle quote bag 31 1 extra']) expect(book.hold(cmd,viewer,100_200)).toBeUndefined();
  book.submitted(json,viewer,112_123);
  book.feedback(receipt(),viewer,112_124);
  expect(book.hold(json,viewer,112_125)?.data?.code).toBe('quote_pending');
  book.feedback(receipt({quoteId:id2,confirmCommand:sell.replace(id,id2),expiresAt:412_123}),viewer,112_130);
  expect(book.hold(sell,viewer,112_200)?.failed).toBe(true);
  const next=sell.replace(id,id2);
  expect(book.hold(next,viewer,112_300)).toBeUndefined();
  book.submitted(next,viewer,112_300);
  expect(book.hold(next+' --json',viewer,112_400)?.feedback?.terminalNoRetry).toBe(true);
  expect(book.hold(json,viewer,112_500)).toBeUndefined();
});

it('never binds a late, malformed, untrusted or incompatible quote and releases unknowns on timeout',()=>{
  const book=new RecycleQuotes();
  book.feedback(receipt(),viewer,99_999);
  book.submitted(ask,viewer,100_000);
  for(const line of ['[user] '+receipt(),'MC_ARENA_ECONOMY {','【回收报价】'+sell,
    ...[{slot:2},{source:'chest'},{quantity:2},{item:null},{price:-1},{success:false},{queryOnly:true},{denied:true},
      {pending:true},{expiresAt:200_000},{requestId:'?'},{confirmCommand:sell+' now'},{refreshCommand:ask+' now'},
      {item:{quantity:1,id:'minecraft:stick /invalid'}}].map(receipt)]){
    book.feedback(line,viewer,100_100);
    expect(book.hold(json,viewer,100_140)?.data?.code).toBe('quote_pending');
  }
  book.feedback(receipt(),viewer,105_000);
  expect(book.hold(json,viewer,105_000)).toBeUndefined();
  book.submitted(json,viewer,105_010);
  book.feedback(receipt(),viewer,105_015);
  expect(book.hold(json,viewer,105_020)?.data?.quoteId).toBeUndefined();
});

it('forgets outstanding and retired IDs on generation, player or world changes',()=>{
  for(const v of [{...viewer,worldKey:'world:b'},{...viewer,revision:2},{...viewer,ownerUuid:'player-b'},
    {...viewer,connection:10},undefined]){
    const book=new RecycleQuotes();
    book.submitted(ask,viewer,100_000);book.submitted(sell,viewer,100_001);
    expect(book.hold(ask,viewer,100_100)).toBeDefined();
    expect(book.hold(sell,viewer,100_100)).toBeDefined();
    expect(book.hold(ask,v,100_220)).toBeUndefined();
    expect(book.hold(sell,v,100_222)).toBeUndefined();
    expect(book.hold(ask,viewer,100_230)).toBeUndefined();
  }
});

it('checks the tool, batched commands and send hook without treating admission as an actual packet',async()=>{
  vi.useFakeTimers();vi.setSystemTime(100_000);
  const engine=Object.assign(Object.create(QiandengjiEngine.prototype),{
    recycleQuotes:new RecycleQuotes(),housingViewer:()=>viewer,trialSearch:new TrialSearchState(),
    checkStore:()=>null,rosterGuard:()=>null,cooperationGate:()=>null,combatSpells:{noteTargetFeedback:vi.fn()},
  });
  const send=vi.fn(async(args:{command:string})=>{
    engine.extensionCommandSubmitted(args.command);
    return {text:'sent',data:{status:'client_submitted'}};
  });
  vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'tools').mockReturnValue([{name:'mc_command',handler:send}]);
  const tool=engine.tools()[0];
  const run=(command:string)=>tool.handler({action:'run',command},{});
  expect(engine.extensionCommandAdmission(json)).toBeNull();
  expect(engine.extensionCommandAdmission(json)).toBeNull();
  await run(json);
  expect(engine.extensionCommandAdmission(ask)).toMatch(/刚已询价/);
  expect(engine.extensionAdmission([{skill:'chat',text:ask}])).toMatch(/未重发/);
  engine.extensionServerFeedback(receipt());
  vi.setSystemTime(102_461);
  expect((await run(json)).data).toMatchObject({sent:false,quoteId:id});
  expect(send).toHaveBeenCalledTimes(1);
  await run(sell);
  expect((await run(sell)).data.sent).toBe(false);
  expect(send).toHaveBeenCalledTimes(2);
});
