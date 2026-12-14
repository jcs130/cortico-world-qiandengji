import {EventEmitter} from 'node:events';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {installWorldIdentity} from 'agent-mc-world/extension';
import {TacticalMinecraftWorld} from 'agent-mc-world/tactics';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {MYMC_DEFAULTS} from '../src/config.ts';

const uuid='12345678-1111-4222-8333-123456789abc';
const level='trial:ice';
const line=(worldKey=level,observedAt=Date.now(),playerUuid=uuid)=>'MC_COMMUNICATION '+JSON.stringify({
  schemaVersion:1,playerUuid,observedAt,communication:{
    schema:'agent-mc/chat-policy/v1',provider:'EssentialsXChat',defaultChannel:'nearby',worldKey,
    nearby:{scope:'same-world-range',radius:48},shout:{prefix:'!',scope:'server'},
  },
});
function fixture(){
  const client=Object.assign(new EventEmitter(),{uuid,state:'play',write:vi.fn()});
  const bot=Object.assign(new EventEmitter(),{_client:client,username:'TestBot',chat:vi.fn(),game:{dimension:'overworld'}});
  installWorldIdentity(bot as never);
  client.emit('login',{worldState:{name:level}});
  const bridge={bot,connected:true,connectionState:{ready:true}};
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  Object.assign(engine,{bridge,connectionGeneration:1,diag:{write:vi.fn()}});
  engine.attachExtension(bot);
  return {client,bot,bridge,engine,change:(name=level)=>client.emit('respawn',{worldState:{name}})};
}
beforeEach(()=>{vi.useFakeTimers();});
afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();});

it('uses the already scheduled login status when a native level transition races initial synchronization',async()=>{
  const {bot,engine,change}=fixture();
  vi.spyOn(TacticalMinecraftWorld.prototype as any,'extensionSpawn').mockImplementation(()=>{});
  engine.maidPort=null;
  engine.queryServer=vi.fn(async()=>({}));
  engine.extensionSpawn(bot);
  await vi.advanceTimersByTimeAsync(100);
  change('trial:next');
  engine.extensionRespawn();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(bot.chat.mock.calls).toEqual([['/mycli status --json'],['/mycli skills mine --json']]);
  expect(engine.queryServer).toHaveBeenCalledTimes(1);
});

it('does not retry uncertain delivery or replay unverified nearby text',async()=>{
  const {bot,engine,change}=fixture();
  bot.chat.mockImplementationOnce(()=>{throw new Error('delivery unknown');});
  change();
  expect(engine.extensionServerRelayedChat('[附近] 旅行者：你好')).toBe(false);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(bot.chat.mock.calls).toEqual([['/mycli status --json']]);
  expect(engine.diag.write).toHaveBeenCalledWith(expect.objectContaining({event:'chat-policy-refresh-failed'}));
});

it('invalidates on native same-world respawn and refreshes only status once for both notifications',async()=>{
  const {bot,engine,change}=fixture();
  const old=line();
  engine.extensionServerFeedback(old);
  expect(engine.chatPolicy.observed).toBe(true);
  await vi.advanceTimersByTimeAsync(100);
  change();
  expect(engine.chatPolicy.observed).toBe(false);
  engine.extensionRespawn();
  engine.extensionServerFeedback(old);
  engine.extensionServerFeedback(line('trial:wrong'));
  engine.extensionServerFeedback(line(level,Date.now(),'wrong'));
  expect(engine.chatPolicy.observed).toBe(false);
  await vi.advanceTimersByTimeAsync(1500);
  expect(bot.chat.mock.calls).toEqual([['/mycli status --json']]);
  engine.extensionServerFeedback(line());
  expect(engine.chatPolicy.nearbyRelay('[附近] 旅行者：你好')).toEqual({
    displayName:'旅行者',body:'你好',shoutPrefix:'!',radius:48,
  });
  engine.extensionRespawn();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(engine.chatPolicy.observed).toBe(true);
  expect(bot.chat).toHaveBeenCalledTimes(1);
});

it('coalesces rapid native level changes and skips the read when a fresh policy arrives first',async()=>{
  const {bot,engine,change}=fixture();
  change('trial:two');
  await vi.advanceTimersByTimeAsync(1500);
  change('trial:three');
  await vi.advanceTimersByTimeAsync(200);
  change('trial:four');
  engine.extensionServerFeedback(line('trial:three'));
  await vi.advanceTimersByTimeAsync(4799);
  expect(bot.chat).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(bot.chat).toHaveBeenCalledTimes(2);
  change('trial:five');
  engine.extensionServerFeedback(line('trial:five'));
  await vi.advanceTimersByTimeAsync(30_000);
  expect(bot.chat.mock.calls).toEqual([['/mycli status --json'],['/mycli status --json']]);
});

it.each(['generation','player','ready','play','end','shutdown','bot'])('drops a pending refresh after losing %s',async(reason)=>{
  const {bot,bridge,client,engine,change}=fixture();
  change();
  if(reason==='generation')engine.connectionGeneration++;
  if(reason==='player')client.uuid='different';
  if(reason==='ready')bridge.connectionState.ready=false;
  if(reason==='play')client.state='login';
  if(reason==='end')client.emit('end');
  if(reason==='shutdown')engine.shuttingDown=true;
  if(reason==='bot')bridge.bot=Object.assign(new EventEmitter(),bot);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(bot.chat).not.toHaveBeenCalled();
});

it('never reads status or accepts a policy before login or with unknown level identity',async()=>{
  const {bot,bridge,client,engine,change}=fixture();
  bridge.connectionState.ready=false;
  change();
  engine.extensionServerFeedback(line());
  await vi.advanceTimersByTimeAsync(2000);
  bridge.connectionState.ready=true;
  client.emit('respawn',{dimension:'overworld'});
  engine.extensionServerFeedback(line());
  await vi.advanceTimersByTimeAsync(2000);
  expect(engine.chatPolicy.observed).toBe(false);
  expect(bot.chat).not.toHaveBeenCalled();
});
