import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { installWorldIdentity } from 'agent-mc-world/extension';
import { MYMC_DEFAULTS } from '../integrations/qiandengji/config.ts';
import { QiandengjiEngine } from '../integrations/qiandengji/engine/world.ts';
import { parseSkillsPayload } from '../integrations/qiandengji/engine/viewer-state.ts';

const self = '11111111-0000-4444-8888-111111111111';
const peer = '22222222-0000-4444-8888-222222222222';
const other = '33333333-0000-4444-8888-333333333333';
const run = 'aaaa1111-0000-4444-8888-000000000001';
const world = 'minecraft:overworld';
const down = 'MC_TRIAL_RESCUE status=downed player=' + peer + ' dimension=' + world + ' x=1 y=2 z=3 radius=4 seconds=10';
const row = { uuid: peer, name: 'Ally', phase: 'rescuing', world: 'world', rescuerUuid: other };
const snapshot = (downedTeammates: unknown[], fields = {}) => ({
  schema: 1, active: true, team: 'tower:' + run, downedTeammates, ...fields,
});
const payload = (trialRescue: unknown) => Buffer.from(JSON.stringify({ schemaVersion: 1, mana: null, trialRescue }));

function fixture() {
  vi.useFakeTimers();
  const client = Object.assign(new EventEmitter(), { uuid: self, state: 'play', write: vi.fn() });
  const bot = Object.assign(new EventEmitter(), { _client: client, username: 'Self', chat: vi.fn(), game: { dimension: 'overworld' } });
  installWorldIdentity(bot as never);
  client.emit('login', { worldState: { name: world } });
  const engine = new QiandengjiEngine({ cfg: structuredClone(MYMC_DEFAULTS) }) as any;
  const poses = vi.fn(), inhibit = vi.fn();
  Object.assign(engine, { bridge: { bot, connected: true, connectionState: { ready: true } }, connectionGeneration: 1,
    setViewerPeersDowned: poses, setBodyInhibited: inhibit, diag: { write: vi.fn() } });
  engine.attachExtension(bot);
  const send = (rescue: unknown, channel = 'mcagent:state') =>
    client.emit('custom_payload', { channel, data: payload(rescue) });
  const notice = (text: string) => engine.extensionServerFeedback(text);
  notice('MC_DUNGEON_START floor=3 recipient=Self run=' + run + ' revision=4');
  return { client, engine, poses, inhibit, send, notice };
}

afterEach(() => vi.useRealTimers());

it('publishes only the other players from the self channel, never rescue actors, positions, or local control changes', () => {
  const { poses, send, inhibit } = fixture();
  const party = snapshot([row, { uuid: self, phase: 'waiting' }], { downed: true, companionDefeated: true });
  send(party, 'mcviewer:state');
  send(party, 'corti:viewer_state');
  expect(poses).not.toHaveBeenCalled();
  send(party);
  send(snapshot([{ ...row, phase: 'paused', progressMs: 2000 }]));
  expect(poses.mock.calls).toEqual([[[peer]]]);
  send(snapshot([{ ...row, uuid: other, phase: 'waiting' }]));
  send(snapshot([], { companionDefeated: true }));
  expect(poses.mock.calls).toEqual([[[peer]], [[other]], [[]]]);
  expect(inhibit).not.toHaveBeenCalled();
  expect(parseSkillsPayload('mcagent:state', payload(party))).not.toHaveProperty('trialRescue');
});

it('uses the trusted feedback lane and explicitly wakes a stationary model on revival, never on rescue start or interruption', () => {
  const { engine, poses, inhibit, notice } = fixture();
  engine.extensionMessage(down);
  notice('<Someone> ' + down);
  notice(down.replace(world, 'minecraft:the_end'));
  notice(down + ' status=revived');
  notice(down.replace(peer, self));
  expect(poses).not.toHaveBeenCalled();
  notice(down);
  notice('MC_TRIAL_RESCUE_STATE ' + JSON.stringify(snapshot([row])));
  notice('MC_TRIAL_RESCUE status=rescuing target=' + peer);
  notice('MC_TRIAL_RESCUE status=interrupted target=' + peer + ' reason=left_range');
  notice('MC_TRIAL_RESCUE status=recovered health=10.0');
  notice('Other 已复活（队友救援完成），可继续并肩战斗。');
  expect(poses.mock.calls).toEqual([[[peer]]]);
  notice('Ally 已复活（清场复活），可继续并肩战斗。');
  notice(down);
  notice('MC_TRIAL_RESCUE status=revived player=' + peer);
  expect(poses.mock.calls).toEqual([[[peer]], [[]], [[peer]], [[]]]);
  expect(inhibit).not.toHaveBeenCalled();
});

it('rejects corrupt or different-team snapshots atomically and never resolves an ambiguous name', () => {
  const { poses, notice, send } = fixture();
  send(snapshot([row, { ...row, uuid: other }]));
  notice('Ally 已复活（队友救援完成），可继续并肩战斗。');
  send(snapshot([], { team: 'tower:another' }));
  send(snapshot([row, { uuid: 'bad' }]));
  send(snapshot([row, row]));
  send(snapshot([], { schema: 2 }));
  send(snapshot([{ ...row, dimension: 'minecraft:the_end' }]));
  notice('MC_TRIAL_RESCUE_STATE {');
  expect(poses.mock.calls).toEqual([[[peer, other]]]);
  send(snapshot([], { active: false, team: '' }));
  send(snapshot([row]));
  expect(poses.mock.calls).toEqual([[[peer, other]], [[]]]);
});

it('accepts UUID-only down then an exact account revival without a snapshot, never an ambiguous or reassigned profile', () => {
  const { engine, poses, notice } = fixture();
  const revived = 'Ally 已复活（清场复活），可继续并肩战斗。';
  const ally = { uuid: peer, username: 'Ally', entity: { uuid: peer } };
  const bot = engine.bridge.bot;
  bot.players = { Ally: ally, Alias: { uuid: peer } };
  notice(down);
  notice(revived);
  expect(poses).toHaveBeenCalledTimes(1);
  bot.players = { Ally: ally };
  notice(revived);
  expect(poses).toHaveBeenLastCalledWith([]);
  notice(down);
  bot.players = { Ally: { ...ally, uuid: other } };
  notice(revived);
  bot.players = { Ally: { ...ally, entity: { uuid: other } } };
  notice(revived);
  expect(poses).toHaveBeenLastCalledWith([peer]);
  bot.players = {};
  notice(revived);
  expect(poses.mock.calls).toEqual([[[peer]], [[]], [[peer]], [[]]]);
});

it('clears on the current floor break and verified end, ignoring stale results and previous rooms', () => {
  const { poses, notice, send } = fixture();
  send(snapshot([row]));
  const intermission = (n: number) => '【试炼塔·第' + n + '层】 MC_DUNGEON_INTERMISSION floor=' + n + ' nextFloor=' + (n+1) + ' waitSeconds=10';
  notice(intermission(2));
  expect(poses).toHaveBeenCalledTimes(1);
  notice(intermission(3));
  expect(poses).toHaveBeenLastCalledWith([]);
  notice('MC_DUNGEON_START floor=1 recipient=Self run=' + other + ' revision=1');
  send(snapshot([row], { team: 'tower:' + other }));
  const result = { recipient: 'Self', schemaVersion: 1, activityType: 'trial_tower', run,
    status: 'cancelled', outcome: 'failed', reason: 'party_defeated', revision: 5, floor: 3 };
  notice('MC_TRIAL_RESULT ' + JSON.stringify(result));
  notice('MC_TRIAL_RETURN ' + JSON.stringify({ ...result, returnStatus: 'arrived', returnPending: false }));
  send(snapshot([]));
  expect(poses).toHaveBeenLastCalledWith([peer]);
  notice('MC_TRIAL_RESULT ' + JSON.stringify({ ...result, run: other }));
  send(snapshot([row], { team: 'tower:' + other }));
  expect(poses.mock.calls).toEqual([[[peer]], [[]], [[peer]], [[]]]);
});

it('drops visuals on world change, disconnect and old connection generation', () => {
  const { client, engine, poses, send } = fixture();
  send(snapshot([row]));
  client.emit('respawn', { worldState: { name: 'trial:other' } });
  expect(poses).toHaveBeenLastCalledWith([]);
  send(snapshot([{ ...row, uuid: other }], { team: 'tower:another' }));
  client.emit('end');
  engine.connectionGeneration++;
  send(snapshot([row]));
  expect(poses.mock.calls).toEqual([[[peer]], [[]], [[other]], [[]]]);
});

it('projects a confirmed companion defeat independently of its owner and the rescuing player', () => {
  const { engine, poses, inhibit, send, notice } = fixture();
  const projection = '44444444-0000-4444-8888-444444444444';
  engine.bridge.bot.entities = { 71: { uuid: projection } };
  const defeat = { uuid: other, projectedEntityUuid: projection, projectedEntityId: 71 };
  send(snapshot([row], { downedCompanions: [defeat] }));
  expect(poses).toHaveBeenLastCalledWith([peer, other, projection], new Map([[projection, 71]]));
  send(snapshot([row]));
  notice('Ally 已复活（清场复活），可继续并肩战斗。');
  expect(poses).toHaveBeenLastCalledWith([other, projection], new Map([[projection, 71]]));
  send(snapshot([], { downedCompanions: [] }));
  expect(poses).toHaveBeenLastCalledWith([]);
  expect(inhibit).not.toHaveBeenCalled();
});

it('requires the supplied numeric binding even if the visible body and projection have the same UUID', () => {
  const { engine, poses, send } = fixture();
  const bot = engine.bridge.bot;
  const issue = (projectedEntityId: number) => send(snapshot([], {
    downedCompanions: [{ uuid: other, projectedEntityUuid: other, projectedEntityId }],
  }));
  issue(51);
  bot.entities = { 51: { id: 51, uuid: peer } };
  issue(51);
  bot.entities[51] = { id: 52, uuid: other };
  issue(51);
  bot.entities[51] = { id: 51, uuid: other, isValid: false };
  issue(51);
  expect(poses).not.toHaveBeenCalled();
  bot.entities[51] = { id: 51, uuid: other };
  issue(51);
  expect(poses).toHaveBeenLastCalledWith([other], new Map([[other, 51]]));
  bot.entities = { 52: { id: 52, uuid: other } };
  issue(52);
  issue(52);
  expect(poses).toHaveBeenCalledTimes(2);
  expect(poses).toHaveBeenLastCalledWith([other], new Map([[other, 52]]));
  bot.entities[52] = { id: 52, uuid: self };
  issue(52);
  expect(poses).toHaveBeenLastCalledWith([]);
});

it('never carries an old projection or ID across an absent entity, explicit body-only fallback or checkpoint', () => {
  const { engine, poses, send } = fixture();
  const bot = engine.bridge.bot;
  const down = snapshot([], { downedCompanions: [{ uuid: other, projectedEntityUuid: peer, projectedEntityId: 61 }] });
  send(down);
  expect(poses).toHaveBeenLastCalledWith([other]);
  bot.entities = { 61: { id: 61, uuid: peer } };
  send(down);
  expect(poses).toHaveBeenLastCalledWith([other, peer], new Map([[peer, 61]]));
  send(snapshot([], { downedCompanions: [{ uuid: other }] }));
  expect(poses).toHaveBeenLastCalledWith([other]);
  send(down);
  send(snapshot([], { downedCompanions: [] }));
  expect(poses).toHaveBeenLastCalledWith([]);
});

it('does not infer a companion from an aggregate, reused ID, rescuer or observer', () => {
  const { engine, poses, send, client } = fixture();
  engine.bridge.bot.entities = { 71: { uuid: self } };
  send(snapshot([], { companionDefeated: true }));
  send(snapshot([], { downedCompanions: [{ uuid: self }] }));
  expect(poses).not.toHaveBeenCalled();
  send(snapshot([], { downedCompanions: [{ uuid: other, projectedEntityUuid: peer, projectedEntityId: 71 }] }));
  expect(poses).toHaveBeenLastCalledWith([other]);
  send(snapshot([], { downedCompanions: [{ projectedEntityId: 71 }] }));
  expect(poses).toHaveBeenCalledTimes(1);
  client.emit('respawn',{worldState:{name:'trial:other'}});
  expect(poses).toHaveBeenLastCalledWith([]);
});
