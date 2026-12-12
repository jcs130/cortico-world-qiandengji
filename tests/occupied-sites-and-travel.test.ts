import { describe, expect, it } from 'vitest';
import { OccupiedSiteTracker } from '../integrations/qiandengji/engine/occupied-sites.ts';
import { QiandengjiEngine } from '../integrations/qiandengji/engine/world.ts';
import { MINECRAFT_DEFAULTS, MinecraftWorld } from 'agent-mc-world/extension';

describe('Qiandengji occupied-site revisit tracker and long-walk travel hint', () => {
  it('tracks explicitly blocked occupied sites, reminds after 10m, throttles rechecks, and clears when free', () => {
    const tracker = new OccupiedSiteTracker();
    const t0 = 1_700_000_000_000;

    // Listing unrelated dungeons alone must NOT create revisit reminders.
    tracker.observe('[地下城] 深岩失落矿城 (deep_mineworks) · 其他队伍进行中 · 普通3/5星', t0);
    tracker.observe('[地下城] 黑旗林营·火堆下的密令 (illager_camp) · 其他队伍进行中 · 普通2/5星', t0);
    expect(tracker.due(t0 + 20 * 60_000)).toEqual([]);

    // Explicit MC_MARKET_CHECK occupied on active quest DOES register illager_camp.
    tracker.observe(
      '{"type":"MC_MARKET_CHECK","schemaVersion":1,"phase":"occupied","summary":"黑旗林营·火堆下的密令：其他队伍进行中","task":"tm_field_camp_report"}',
      t0 + 1000,
    );
    expect(tracker.due(t0 + 5 * 60_000)).toEqual([]);

    const due = tracker.due(t0 + 11 * 60_000);
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ siteId: 'illager_camp', task: 'tm_field_camp_report' });

    // Checking status bumps throttle window for another 10 minutes.
    tracker.noteStatusChecked('illager_camp', t0 + 11 * 60_000);
    expect(tracker.due(t0 + 15 * 60_000)).toEqual([]);
    expect(tracker.due(t0 + 22 * 60_000)).toHaveLength(1);

    // Observing the site become free clears it immediately.
    tracker.observe('[地下城] 黑旗林营·火堆下的密令 (illager_camp) · 空闲可开 · 普通2/5星', t0 + 23 * 60_000);
    expect(tracker.due(t0 + 40 * 60_000)).toEqual([]);
  });

  it('also tracks site_busy rejection after dungeon travel and expires stale entries after 90m', () => {
    const tracker = new OccupiedSiteTracker();
    const t0 = 1_700_000_000_000;
    tracker.observe('MC_TRAVEL id=dungeon:bunker mana=8 dimension=minecraft:overworld x=-195 y=-20 z=-666', t0);
    tracker.observe('[地下城] 该地点已有挑战队伍。（site_busy）。', t0 + 5000);
    expect(tracker.due(t0 + 12 * 60_000)).toMatchObject([{ siteId: 'bunker' }]);
    expect(tracker.due(t0 + 95 * 60_000)).toEqual([]);
  });

  it('emits Qiandengji long-walk waypoint hint for >=500 block goto without leaking to vanilla MinecraftWorld', () => {
    const qdj = new QiandengjiEngine({ cfg: structuredClone(MINECRAFT_DEFAULTS) });
    const vanilla = new MinecraftWorld({ cfg: structuredClone(MINECRAFT_DEFAULTS) });
    const fakeBridge = {
      bot: {
        entity: { position: { x: -544, y: 67, z: -440 } },
        game: { dimension: 'minecraft:overworld' },
      },
    };
    (qdj as any).bridge = fakeBridge;
    (vanilla as any).bridge = fakeBridge;

    const longStep = [{ skill: 'goto' as const, at: [-1625, 86, -2552] as [number, number, number] }];
    const shortStep = [{ skill: 'goto' as const, at: [-600, 67, -500] as [number, number, number] }];
    const netherStep = [{ skill: 'goto' as const, at: [-1625, 86, -2552] as [number, number, number], dimension: 'the_nether' }];

    const qdjLong = (qdj as any).extensionAdmissionNote(longStep);
    expect(qdjLong).toContain('千灯纪长途提示');
    expect(qdjLong).toContain('/mycli waypoint');
    expect((qdj as any).extensionAdmissionNote(shortStep)).toBeNull();
    expect((qdj as any).extensionAdmissionNote(netherStep)).toBeNull();
    expect((vanilla as any).extensionAdmissionNote(longStep)).toBeNull();
  });
});

it('only clears a busy site from a matching server state, not a foreign reply or stale focus', () => {
  const book = new OccupiedSiteTracker();
  const wire = (recipient:string, active:boolean) => 'MC_SITE_DUNGEON_STATE ' + JSON.stringify({
    recipient, active, id:'camp', schemaVersion:1, activityType:'site_dungeon', commandRoot:'/mycli dungeon',
  });
  book.observe('MC_TRAVEL id=dungeon:camp', 0);
  book.observe('[地下城] 该地点已有挑战队伍。（site_busy）。', 100);
  book.observe(wire('other',false), 500, 'fixture');
  expect(book.due(610000)).toHaveLength(1);
  book.observe(wire('fixture',true), 620000, 'fixture');
  expect(book.due(630000)).toEqual([]);
  expect(book.due(1230000)).toHaveLength(1);
  book.observe(wire('fixture',false), 1240000, 'fixture');
  book.observe('{"type":"MC_MARKET_CHECK","phase":"occupied","summary":"无关的据点：忙"}', 2000000);
  expect(book.due(3000000)).toEqual([]);
});
