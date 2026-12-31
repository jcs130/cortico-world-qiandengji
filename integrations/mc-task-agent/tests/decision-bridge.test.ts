import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as sdk from 'agent-mc-world/client';
import { minecraftHostServices } from '../src/services.ts';
import { observationCaller, receiptFrameForDecision } from '../src/travel-poll.ts';

test('preserves foreground observation without promoting other tools or worker sessions',()=>{
  assert.deepEqual(observationCaller('main','mc_observe',false),{callerRole:'main'});
  assert.deepEqual(observationCaller('main','mc_do',false),{});
  assert.deepEqual(observationCaller('main','mc_observe',true),{});
  assert.deepEqual(observationCaller('dream','mc_memory',true),{callerRole:'dream'});
  for(const role of [undefined,'worker','agent','auto',{role:'main'}])
    assert.deepEqual(observationCaller(role,'mc_observe',false),{});
});

test('passes only the host-visible world watermark, even after a slow decision',()=>{
  const now=101000;
  const main={role:'main',latestDeliveredEvent:(name:string,since:string)=>{
    assert.equal(name,'my-game');assert.equal(Date.parse(since),now-60000);
    return {ts:new Date(96400).toISOString(),cursor:120};
  }};
  assert.deepEqual(receiptFrameForDecision(main,'my-game','session',now),{session:'session',through:96400});
  assert.deepEqual(receiptFrameForDecision({...main,latestDeliveredEvent:()=>undefined},'my-game','session',now),
    {session:'session',through:0});
  for (const ctx of [{}, {role:'main'}, {...main,role:'dream'}, {...main,latestDeliveredEvent:()=>({ts:'bad'})},
    {...main,latestDeliveredEvent:()=>{throw new Error('offline');}}, {...main,latestDeliveredEvent:()=>({ts:new Date(now+2000).toISOString()})}]) {
    assert.equal(receiptFrameForDecision(ctx,'my-game','session',now),undefined);
  }
});
function fixture(){
  const events:unknown[]=[];
  const capture=(...args:unknown[])=>{events.push(args);};
  const host={log:{info:capture,warn:capture},reportUsage:capture} as unknown as Parameters<typeof minecraftHostServices>[0];
  const env:Record<string,string>={CORTICO_MINECRAFT_PLANNING_URL:'https://example.invalid/v1',
    CORTICO_MINECRAFT_PLANNING_KEY_ENV:'SERVICE_KEY', SERVICE_KEY:'synthetic-plan-value'};
  return {env,events,attach:(dir?:string)=>minecraftHostServices(host,name=>env[name]??'',dir)};
}
test('no implicit paid routes and no leakage of credentials on missing or legacy configuration',()=>{
  const {env,attach,events}=fixture();
  assert.equal(attach().planning,undefined);
  assert.deepEqual(events,[]);
  env.CORTICO_MINECRAFT_PLANNING_MODEL='review';
  env.CORTICO_MINECRAFT_PLANNING_KEY_ENV='missing';
  assert.equal(attach().planning,undefined);
  assert.doesNotMatch(JSON.stringify(events),/synthetic-plan-value/);
});
test('planner quota and route cooling survive a World reattach without storing prompt text',async t=>{
  if(!('createMinecraftPlanner' in sdk))return;
  const dir=mkdtempSync(join(tmpdir(),'planning-bridge-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const {env,attach}=fixture();
  Object.assign(env,{CORTICO_MINECRAFT_PLANNING_MODEL:'primary',CORTICO_MINECRAFT_PLANNING_ALTERNATE:'standby'});
  const requests:string[]=[];
  t.mock.method(globalThis,'fetch',async(_url:URL,request:RequestInit)=>{
    const model=JSON.parse(String(request.body)).model; requests.push(model);
    if(model==='primary')return new Response(null,{status:429});
    return Response.json({status:'completed',model,output:[{type:'message',role:'assistant',
      content:[{type:'output_text',text:JSON.stringify({next:'wait',verify:'check',alternative:'pause'})}]}]});
  });
  for(let i=0;i<2;i++){
    const planner=attach(dir).planning as unknown as (task:unknown,signal:AbortSignal)=>Promise<unknown>;
    await planner({trigger:'complex-goal',position:[0,60,0],attempts:[{skill:'use',blocked:'private reason'}]},new AbortController().signal);
  }
  assert.deepEqual(requests,['primary','standby','standby']);
  assert.doesNotMatch(readFileSync(join(dir,'planning-budget-v1.sqlite'),'utf8'),/private reason|synthetic-plan-value/);
});

test('only a capable SDK routes explicit planning and reports actual cost, without disclosing content',async t=>{
  const {env,attach,events}=fixture();
  Object.assign(env,{CORTICO_MINECRAFT_PLANNING_MODEL:'review',CORTICO_MINECRAFT_PLANNING_REASONING:'low',
    CORTICO_MINECRAFT_PLANNING_ALTERNATE:'alternative',CORTICO_MINECRAFT_PLANNING_ALTERNATE_REASONING:'none'});
  const seen:unknown[]=[];
  t.mock.method(globalThis,'fetch',async(url:URL,request:RequestInit)=>{
    assert.equal(url.href,'https://example.invalid/v1/responses');
    const body=JSON.parse(String(request.body));
    seen.push([body.model,body.reasoning.effort]);assert.equal(body.tools,undefined);
    if(seen.length===1)return new Response(null,{status:429});
    return Response.json({status:'completed',model:'alternative',usage:{input_tokens:55,output_tokens:12,input_tokens_details:{cached_tokens:15}},
      output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({next:'private advice',verify:'confirm',alternative:'pause'})}]}]});
  });
  const planner=attach().planning as unknown as ((task:unknown, signal:AbortSignal)=>Promise<{next:string}>)|undefined;
  if(!('createMinecraftPlanner' in sdk)){
    assert.equal(planner,undefined);
    assert.equal(seen.length,0);
    return;
  }
  assert.ok(planner);
  const value=await planner({trigger:'repeated-block',position:[0,70,3],attempts:[{skill:'use',blocked:'private reason'}]},new AbortController().signal);
  assert.equal(value.next,'private advice');
  assert.deepEqual(seen,[['review','low'],['alternative','none']]);
  const text=JSON.stringify(events);
  assert.match(text,/"cacheMissTokens":40/);
  assert.match(text,/mc-task-agent\.planning\.result/);
  const bills=events.filter(e=>Array.isArray(e)&&typeof e[0]==='object'&&e[0]?.promptTokens===55);
  assert.equal(bills.length,1);
  const usage=events.filter(e=>Array.isArray(e)&&e[1]?.event==='mc-task-agent.planning.usage') as [string,{data:unknown}][];
  assert.equal(usage.length,1);
  assert.deepEqual(usage[0]![1].data,{model:'alternative',trigger:'repeated-block',
    promptTokens:55,completionTokens:12,cacheHitTokens:15,cacheMissTokens:40});
  assert.doesNotMatch(text,/private advice|private reason|synthetic-plan-value/);
});
