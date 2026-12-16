import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {PendingPurchases} from '../integrations/qiandengji/engine/pending-purchases.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {TrialSearchState} from '../integrations/qiandengji/engine/trial-search.ts';

const order = '/mycli trade shop buy unknown_sku';
const refused = '[invalid_offer_or_quantity] 商品ID或份数不正确；未购买。先 /mycli trade shop list 复制ID；/mycli trade shop buy <ID> [份数]。非堆叠装备一次1件，物资每次最多一组。';
const poor = '[insufficient_balance] 金币不足（余额 1.0），未购买。完成冒险任务或回收多余装备赚金币：/mycli trade recycle list';
const identity = {ownerUuid:'11111111-1111-4000-8000-111111111111',connection:1,revision:1,worldKey:'a'};
const local = {text:'sent',data:{status:'client_submitted',effect:'unverified'}};

beforeEach(()=>{vi.useFakeTimers(); vi.setSystemTime(100_000);});
afterEach(()=>{ vi.restoreAllMocks(); vi.useRealTimers(); });

function setup() {
  const view = {...identity};
  const engine = Object.assign(Object.create(QiandengjiEngine.prototype),{
    pendingPurchases:new PendingPurchases(), housingViewer:()=>view,
    trialSearch:new TrialSearchState(),checkStore:()=>null,rosterGuard:()=>null,cooperationGate:()=>null,
    combatSpells:{noteTargetFeedback:vi.fn()},cooperationTimers:()=>[],
  });
  const send = vi.fn(async (args:{command:string})=>{
    engine.extensionCommandSubmitted(args.command);
    return local;
  });
  vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'tools').mockReturnValue([{name:'mc_command',handler:send}]);
  const tool = engine.tools()[0];
  return {view,send,run:(command=order,signal?:AbortSignal)=>tool.handler({action:'run',command},{signal}),
    direct:(cmd=order)=>engine.extensionCommandAdmission(cmd),
    enqueue:(cmd=order)=>engine.extensionAdmission([{skill:'chat',text:cmd}]),
    gates:()=>engine.extensionActionGates(Date.now()),
    submitted:(cmd=order)=>engine.extensionCommandSubmitted(cmd),
    receive:(text=refused)=>engine.extensionServerFeedback(text)};
}

it('uses a server rejection even before the handler yields and prevents repeat packets across entry points',async()=>{
  const a=setup();
  const pending=a.run();
  a.receive();
  const denial=await pending;
  expect(denial).toMatchObject({failed:true,feedback:{outcomeKind:'fail_precondition',code:'invalid_offer_or_quantity'},
    data:{sent:true,goal_completed:false,requestNonce:false,status:'server_rejected',retryable:false}});
  expect(denial.text).toContain('"query":"trade.shop.list"');
  expect(a.gates()).toContainEqual(expect.objectContaining({tool:'command:buy.unknown_sku'}));
  await vi.advanceTimersByTimeAsync(60_000);
  const blocked=await a.run(order+' 1');
  expect(blocked).toMatchObject({failed:true,feedback:{outcomeKind:'fail_duplicate'},data:{sent:false,terminal:true}});
  expect(a.direct(order.toUpperCase())).toContain('未发送');
  expect(a.enqueue()).toContain('未发送');
  expect(a.send).toHaveBeenCalledOnce();
  for(const other of [order+' 2', order+'_other','/msg Tester '+order,'/mycli trade shop list'])expect(a.direct(other)).toBeNull();
  await vi.advanceTimersByTimeAsync(240_000);
  expect(a.direct()).toBeNull();
  expect(a.gates()).toEqual([]);
});

it('does not allow a denied or speculative admission to acquire a server acknowledgement',async()=>{
  const a=setup();
  a.direct();
  a.receive();
  expect(a.direct()).toBeNull();
  const busy={failed:true,text:'busy',data:{status:'blocked',sent:false}};
  a.send.mockResolvedValueOnce(busy as never);
  expect(await a.run()).toEqual(busy);
  a.receive(poor);
  expect(a.direct()).toBeNull();
  expect(a.gates()).toEqual([]);
});

it('passes unrelated commands through and does not use quotes, partial messages, or stale notices as a denial',async()=>{
  const a=setup();
  expect(await a.run('/mycli trade shop list')).toBe(local);
  const r=a.run();
  for(const text of ['<Tester> '+refused, '【公告】'+poor, refused+' text',refused+'\n',poor.slice(0,23)])a.receive(text);
  await vi.advanceTimersByTimeAsync(301);
  expect(await r).toMatchObject({data:local.data});
  expect(a.direct()).toBeNull();
  await vi.advanceTimersByTimeAsync(5_000);
  a.receive();
  expect(a.direct()).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it('marks a short insufficient-funds refusal and never treats an unrelated debit as a second denial',async()=>{
  const a=setup(), r=a.run();
  await vi.advanceTimersByTimeAsync(67);
  a.receive(poor);
  const result=await r;
  expect(result).toMatchObject({failed:true,data:{sent:true,code:'insufficient_balance'}});
  expect(result.text).toContain('trade.wallet');
  a.receive();
  expect(a.direct()).toContain('金币不足');
  await vi.advanceTimersByTimeAsync(45_000);
  expect(a.direct()).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it('remembers late feedback only for a future admission and disowns overlapping nonce-less orders',async()=>{
  const a=setup(), p=a.run();
  await vi.advanceTimersByTimeAsync(501);
  expect((await p).data).toEqual(local.data);
  a.receive();
  expect(a.direct()).toContain('未发送');
  const one=a.run(order+' 3'),two=a.run(order+' 4');
  a.receive();
  await vi.advanceTimersByTimeAsync(360);
  for(const r of await Promise.all([one,two]))expect(r.data).toEqual(local.data);
  expect(a.direct(order+' 3')).toBeNull();
  expect(a.direct(order+' 4')).toBeNull();
});

it.each([{connection:2},{revision:2},{worldKey:'b'},{ownerUuid:'11111111-1111-4000-8000-222222222222'}])(
  'cannot attribute a reply to another scope %o',async change=>{
    const a=setup(),p=a.run();
    await vi.advanceTimersByTimeAsync(10);
    Object.assign(a.view,change);
    a.receive();
    await vi.advanceTimersByTimeAsync(320);
    expect((await p).data).toEqual(local.data);
    expect(a.direct()).toBeNull();
    a.submitted();a.receive();
    expect(a.direct()).toContain('未发送');
    Object.assign(a.view,identity);
    expect(a.direct()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

it('releases listeners promptly on cancellation, never labelling a submitted purchase as unsent',async()=>{
  const a=setup(), abort=new AbortController(),p=a.run(order,abort.signal);
  await vi.advanceTimersByTimeAsync(20);
  abort.abort();
  expect((await p).data).toEqual(local.data);
  expect(vi.getTimerCount()).toBe(0);
  a.receive(poor);
  expect(a.direct()).toContain('金币不足');
});
