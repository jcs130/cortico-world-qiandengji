import { describe, expect, it } from 'vitest';
import { TravelLandings } from '../integrations/qiandengji/engine/travel-points.ts';
import { routeViaServerCommand } from '../src/world.ts';
import { MYMC_DEFAULTS } from '../integrations/qiandengji/config.ts';

describe('千灯纪服务端快捷抵达', () => {
  it('默认不把附近步行与依赖改写成传送，显式服务器命令仍原样执行', () => {
    expect(MYMC_DEFAULTS.serverTravel?.enabled).toBe(false);
    const steps = [{ skill: 'goto', at: [-543, 67, -437], needs: [] },
      { skill: 'pickup', item: 'wheat', needs: [1] }, { skill: 'chat', text: '/mycli goto village', needs: [2] }];
    const args = { steps };
    expect(routeViaServerCommand(args)).toEqual({ args, note: null });
    expect(routeViaServerCommand(args, false).args).toBe(args);
  });
  it('保留开个人箱意图，不改成另一份待领奖励清单；组合取物仍打开 GUI', () => {
    const standalone = routeViaServerCommand({ steps: [{ skill: 'chat', text: '/mycli arena rewards' }] });
    expect(standalone.args.steps).toEqual([{ skill: 'chat', text: '/mycli arena rewards' }]);
    expect(standalone.note).toBeNull();
    const combined = [
      { skill: 'chat', text: '/mycli arena rewards' },
      { skill: 'take', item: 'emerald', count: 1, from: 'open' },
    ];
    expect(routeViaServerCommand({ steps: combined }).args.steps).toEqual(combined);
  });

  it('个人箱里的发光浆果使用真实物品 ID，保留存取步骤和目标箱', () => {
    const steps = [
      { skill: 'chat', text: '/mycli arena rewards' },
      { skill: 'take', item: 'glowing_berries', count: 4, from: 'open' },
      { skill: 'stow', item: '发光浆果', count: 4, at: [-473, 67, -491] },
    ];
    const result = routeViaServerCommand({ steps });
    expect(result.args.steps).toEqual([
      steps[0],
      { ...steps[1], item: 'glow_berries' },
      { ...steps[2], item: 'glow_berries' },
    ]);
    expect(result.note).toContain('glow_berries');
    expect(steps[1].item).toBe('glowing_berries');
  });

  it('远程去试炼场入口先使用已验证命令，随后仍核验目标坐标', () => {
    const target = { skill: 'goto', at: [-594, 91, -313], dimension: 'minecraft:overworld' };
    const result = routeViaServerCommand({ steps: [target] }, true);
    expect(result.args.steps).toEqual([
      { skill: 'server_travel', command: '/mycli goto arena', at: [-590, 91, -314], within: 3 },
      { ...target, needs: [1] },
    ]);
    expect(result.note).toContain('/mycli goto arena');
  });

  it('已有同一命令不重复插入；普通路线保持原样', () => {
    const at = { skill: 'goto', at: [-594, 91, -313] };
    const steps = [{ skill: 'chat', text: '/mycli goto arena' }, at];
    expect(routeViaServerCommand({ steps }, true).args.steps).toEqual([
      { skill: 'server_travel', command: '/mycli goto arena', at: [-590, 91, -314], within: 3 },
      { ...at, needs: [1] },
    ]);
    const other = [{ skill: 'goto', at: [-500, 70, -400] }];
    expect(routeViaServerCommand({ steps: other }).args.steps).toEqual(other);
  });

  it('插入传送步骤后重映射显式依赖，失败时不执行后续到达', () => {
    const steps = [
      { skill: 'look', yaw: 0 },
      { skill: 'goto', at: [-594, 91, -313], needs: [1] },
      { skill: 'chat', text: '抵达', needs: [2] },
    ];
    const result = routeViaServerCommand({ steps }, true).args.steps as Array<{ skill: string; needs?: number[] }>;
    expect(result[1].skill).toBe('server_travel');
    expect(result[1].needs).toEqual([1]);
    expect(result[2].needs).toEqual([1, 2]);
    expect(result[3].needs).toEqual([3]);
  });

  it('入口落点坐标与 overworld 别名也走快捷传送', () => {
    const target = { skill: 'goto', at: [-590, 91, -314], dimension: 'overworld' };
    expect(routeViaServerCommand({ steps: [target] }, true).args.steps).toEqual([
      { skill: 'server_travel', command: '/mycli goto arena', at: [-590, 91, -314], within: 3 },
      { ...target, needs: [1] },
    ]);
  });

  it('去出生村庄时先走服务端路标，避免远距离徒步', () => {
    const target = { skill: 'goto', at: [-544, 66, -440] };
    expect(routeViaServerCommand({ steps: [target] }, true).args.steps).toEqual([
      { skill: 'server_travel', command: '/mycli goto village', at: [-544, 67, -440], within: 3 },
      { ...target, needs: [1] },
    ]);
  });
});

describe('传送验收与终点分离', () => {
  const current = 'minecraft:overworld';
  const wrong = { command: '/mycli goto arena', at: [-590, 91, -322], within: 5 };
  it('归乡不能用原地相对坐标冒充已抵达，保留真实落点及跨世界核验', () => {
    const book = new TravelLandings();
    const here = { command:'/mycli travel home', at:['~','~','~'], within:3 };
    for (const command of [here.command, '/warp home', '/HOME', '/mycli cast home']) {
      expect(book.mismatch({...here,command}, 'minecraft:the_nether')).toMatchObject({
        block:true, hint:expect.stringContaining('mc_cast {"spell":"home"}'),
      });
    }
    expect(book.mismatch({...here,dimension:'overworld',at:['~0','~-0','~']},current)?.block).toBe(true);
    expect(book.mismatch({...here,dimension:'world_new'},current)).toBeNull();
    expect(book.mismatch({...here,at:[0,64,0]},current)).toBeNull();
    expect(book.mismatch({...here,at:['~','~','~10']},current)).toBeNull();
    expect(book.mismatch({...here,command:'/warp home2'},current)).toBeNull();
  });
  it('到达校验不拿远处的步行目的地验收，不替调用方改终点', () => {
    const book = new TravelLandings();
    expect(book.mismatch(wrong, current)?.hint).toContain('[-590,91,-314]');
    expect(book.mismatch({ ...wrong, at: [-590, 91, -314] }, current)).toBeNull();
    expect(book.mismatch({ ...wrong, at: ['~', 91, -318] }, current)).toBeNull();
    expect(book.mismatch({ ...wrong, within: 8 }, current)).toBeNull();
    expect(book.mismatch({ ...wrong, dimension: 'minecraft:world_new' }, current)).toBeNull();
    expect(book.mismatch({ ...wrong, command: '/mycli guild hall' }, current)?.block).toBe(true);
    expect(book.mismatch({ ...wrong, command: '/mycli goto village' }, current)?.hint).toContain('[-544,67,-440]');
    expect(book.mismatch({ ...wrong, command: '/mycli goto unknown' }, current)).toBeNull();
  });
  it('只采信精确到达帧，实际落点优先，重连清空', () => {
    const book = new TravelLandings();
    const msg = 'MC_TRAVEL id=arena mana=6 dimension=minecraft:overworld x=-590 y=91 z=-322';
    for (const raw of ['<someone> ' + msg, msg.replace('MC_TRAVEL','MC_DESTINATION'), 'MC_TRAVEL target=arena status=pending reason=loading']) book.observe(raw);
    expect(book.mismatch(wrong, current)?.block).toBe(true);
    book.observe(msg);
    expect(book.mismatch(wrong, current)).toBeNull();
    book.reset();
    expect(book.mismatch(wrong, current)?.block).toBe(true);
  });
  it('私人路标仅给近期同世界提示，不强拦迁址，连接隔离', () => {
    const book = new TravelLandings();
    const step = { ...wrong, command: '/mycli goto personal:码头' };
    book.observe('MC_TRAVEL id=personal:码头 mana=6 dimension=minecraft:overworld x=12 y=66 z=34', 100);
    expect(book.mismatch(step, current, 101)).toMatchObject({block:false, hint:expect.stringContaining('[12,66,34]')});
    expect(book.mismatch(step, 'minecraft:world_new', 101)).toBeNull();
    expect(new TravelLandings().mismatch(step, current, 101)).toBeNull();
    expect(book.mismatch(step, current, 300100)).toBeNull();
  });
});
