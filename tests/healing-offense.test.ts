import { expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { installWorldIdentity } from 'agent-mc-world/extension';
import { QiandengjiEngine } from '../integrations/qiandengji/engine/world.ts';
import { MYMC_DEFAULTS } from '../integrations/qiandengji/config.ts';

it.each([false,true])('only defers offensive selection when the priority heal was actually sent: %s',sent=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS)});
  const bot={health:34,entity:{}};
  const next=vi.fn(()=> 'frostnova'),cast=vi.fn(),heal=vi.fn(()=>sent);
  Object.assign(engine,{bridge:{bot},bodyInhibitReason:null,selfHealAvailable:true,combat:{active:true,fighting:true},
    combatSpells:{wantsHeal:()=>true,next},tryAutoSelfHeal:heal,sendAutoCombatSpell:cast});
  (engine as unknown as {tryAutoCombatSpell(bot:unknown):void}).tryAutoCombatSpell(bot);
  expect(heal).toHaveBeenCalledTimes(1);
  expect(next).toHaveBeenCalledTimes(sent?0:1);
  expect(cast).toHaveBeenCalledTimes(sent?0:1);
});

it('continues auto-selfheal after leaving combat when still critically injured, stopping once above critical threshold',()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS)});
  const next=vi.fn(()=>null),cast=vi.fn(),heal=vi.fn(()=>true);
  const lowBot={health:9,maxHealth:92.5,entity:{}};
  Object.assign(engine,{bridge:{bot:lowBot},bodyInhibitReason:null,selfHealAvailable:true,
    combat:{active:false,fighting:false},combatSpells:{wantsHeal:()=>false,next},
    tryAutoSelfHeal:heal,sendAutoCombatSpell:cast});
  (engine as unknown as {tryAutoCombatSpell(bot:unknown):void}).tryAutoCombatSpell(lowBot);
  expect(heal).toHaveBeenCalledTimes(1);

  heal.mockClear();
  const safeBot={health:45,maxHealth:92.5,entity:{}};
  Object.assign(engine,{bridge:{bot:safeBot}});
  (engine as unknown as {tryAutoCombatSpell(bot:unknown):void}).tryAutoCombatSpell(safeBot);
  expect(heal).not.toHaveBeenCalled();
});

it('routes authenticated rescue transitions to a single tactical callout without taking the body',()=>{
  vi.useFakeTimers();
  try {
    const client = new EventEmitter();
    const bot = Object.assign(new EventEmitter(), { _client:client, health:83, username:'Self', game:{dimension:'overworld'} });
    installWorldIdentity(bot as never);
    client.emit('login',{ worldState:{name:'trial:ice'} });
    const emit=vi.fn(), inRoom=vi.fn(()=>false);
    const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS)}) as any;
    Object.assign(engine,{bridge:{bot,connected:true}, connectionGeneration:1, emit,trialSearch:{inRoom}});
    const on=(s:string)=>engine.noteRescueCallout(s);
    const down='Friend 已倒地！队友或随行伙伴靠近4格并停留10秒可自动救起；清完本层/本室也会自动复活。';
    on(down);
    inRoom.mockReturnValue(true);
    on('<Someone> '+down); on(down.replace('Friend','Self'));
    expect(emit).not.toHaveBeenCalled();
    on(down); on(down);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][1]).toContain('mc_voice');
    expect(emit.mock.calls[0][3].meta.trialAid).toBe('down');
    vi.advanceTimersByTime(8000);
    on('[系统·队友救援] 正在救援 Friend，保持4格内10秒即可复活队友。');
    expect(emit.mock.calls[1][3].meta.trialAid).toBe('helping');
    vi.advanceTimersByTime(8000);
    on('[队友救援] 救援已中断、进度归零。恢复后重试。');
    expect(emit.mock.calls[2][3].meta.trialAid).toBe('interrupted');
    bot.health=0;
    vi.advanceTimersByTime(30000);
    on(down);
    expect(emit).toHaveBeenCalledTimes(3);
  } finally { vi.useRealTimers(); }
});
