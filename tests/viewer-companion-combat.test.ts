import { expect, it } from 'vitest';
import { parseViewerCustomEvent, VIEWER_EVENT_CHANNEL, serverViewerProtocol } from '../integrations/qiandengji/engine/viewer-state.ts';

const actor = { uuid: '00000000-0000-4000-8000-000000000011', entityId: 11, position: {x: 1, y: 65, z: 2} };
const target = { uuid: '00000000-0000-4000-8000-000000000012', entityId: 12, position: {x: 3, y: 65, z: 4} };
const cast = { schemaVersion: 1, kind: 'combat', source: 'companion', eventId: '00000000-0000-4000-8000-000000000013',
  occurredAt: 1797739200000, world: 'minecraft:overworld', actor, target, id: 'companion_cast',
  title: '伙伴施法', body: '法术命中', action: 'cast', spellId: 'starbolt', effect: 'hit', tone: 'arcane', position: target.position };
const decode = (patch: Record<string,unknown>, channel = VIEWER_EVENT_CHANNEL) =>
  parseViewerCustomEvent(channel, Buffer.from(JSON.stringify({ ...cast, ...patch })));

it('registers observation, projects only the approved combat fields and never converts them into self skill', () => {
  expect(serverViewerProtocol.appearanceChannels).toContain('mcagent:event');
  const event = decode({ extra: 'discard', actor: { ...actor, privateData: 'discard' } });
  expect(event).toMatchObject({ kind: 'combat', actor, target, spellId: 'starbolt', action: 'cast', effect: 'hit' });
  expect(JSON.stringify(event)).not.toContain('discard');
  for (const action of ['melee', 'ranged']) {
    const hit = decode({ action, id: 'companion_attack', target: undefined });
    expect(hit).toMatchObject({ actor, action, position: actor.position });
    expect(hit).not.toHaveProperty('target');
    expect(hit).not.toHaveProperty('spellId');
  }
  expect(decode({effect:'heal'})).toMatchObject({effect:'heal'});
});

it('keeps facade casts without inventing a target, damage or healing', () => {
  const event=decode({ effect:undefined, target:undefined, body:'技能发动', world:'minecraft:arena/lobby' });
  expect(event).toMatchObject({kind:'combat',action:'cast',spellId:'starbolt',position:actor.position});
  expect(event).not.toHaveProperty('effect');
  expect(event).not.toHaveProperty('target');
  expect(decode({effect:undefined})).toBeNull();
  expect(decode({effect:null, target:undefined})).toBeNull();
  expect(decode({id:'companion_attack',action:'melee',target:undefined,effect:undefined})).toBeNull();
});

it('fails closed on invalid actors, mismatched keys, other channels and invented actions', () => {
  for (const bad of [{actor:null},{actor:{ ...actor, uuid:'bad' }},{actor:{...actor,entityId:1.1}},
    {kind:'skill'},{source:undefined},{action:'fake'},{world:''},{occurredAt:0},{eventId:'1'},{spellId:''},
    {target:{...target,position:{x:1e12,y:0,z:1}}},{action:'ranged'}]) expect(decode(bad)).toBeNull();
  expect(decode({}, 'mcviewer:event')).toBeNull();
  expect(parseViewerCustomEvent(VIEWER_EVENT_CHANNEL, Buffer.from(JSON.stringify({
    schemaVersion: 1, kind:'skill', id:'frost', title:'Frost', body:'', tone:'frost',
  })))).toEqual({kind:'skill',id:'frost',title:'Frost',body:'',tone:'frost'});
});
