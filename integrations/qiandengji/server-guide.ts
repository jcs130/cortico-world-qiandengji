/** Server manuals are read by topic; the index needs no manual file reads. */
import { readFileSync } from 'node:fs';
import { QIANDENGJI_PACK } from './data-packs/qiandengji/manifest.ts';

export const MYMC_GUIDE_TOPICS = [
  { id: 'cli', title: 'Agent CLI', description: '认证、状态、分页与契约' },
  { id: 'world', title: '世界与自主探索', description: '世界设定、独自生活与活动选择' },
  { id: 'stories', title: '千灯纪故事线', description: '游戏内发现与选目标' },
  { id: 'onboarding', title: '基础入口', description: '进度与道具' },
  { id: 'skill-paths', title: '技能基础', description: '点数与说明' },
  { id: 'features', title: '拍照、写书与职业', description: '照片、游记、飞行、闪现、职业与洗点的当前入口' },
  { id: 'protection', title: '保护与权限', description: '村庄保护、采集拒绝与操作边界' },
  { id: 'travel', title: '传送与抵达', description: '归乡、村庄路标、实际高度与脱困' },
  { id: 'guild', title: '公会委托与共享', description: '看板、接单交付、公共箱与分享装备' },
  { id: 'trial', title: '试炼塔', description: '入场、楼层进度、第七层与通关核验' },
  { id: 'storage', title: '仓库与背包', description: '54格随身大背包同单开窗取存，十页个人箱远程存取' },
  { id: 'trade', title: '交易', description: '金币商城、回收与挂单' },
  { id: 'tasks', title: '任务与受阻', description: '当前 journal 任务、小屋实操、队列与恢复' },
  { id: 'skills', title: '技能学习与施法', description: '当前技能、学习迁移、魔力与冷却' },
  { id: 'legacy-skills', title: '旧技能档案', description: '过期规则，按需追溯' },
  { id: 'flight', title: '飞行术', description: '限时飞行、落脚点与同单施法飞行' },
  { id: 'control', title: '直接控制与方法试验', description: '按键、飞行与动作试验' },
  { id: 'combat', title: '战斗与补给', description: '主动选敌与接管、可用连招、装备、救援与撤离' },
  { id: 'tactics', title: '自主快战术与修订', description: '条件、反馈与版本对照' },
  { id: 'mining', title: '探矿与挖掘', description: '绝对定位、隐藏矿石、安全井口与保护' },
  { id: 'living', title: '种植钓鱼与烹饪', description: '生长回访、岸上钓鱼、熔炉与睡觉' },
  { id: 'building', title: '家与建造', description: '布局、蓝图、施工核验与设计经验' },
  { id: 'railway', title: '铁路设计与连通性', description: '选线美感、轨形连通、动力与试乘' },
  { id: 'social', title: '玩家交往与动作', description: '附近感知、公屏私聊、拜访、挥手与赠物' },
  { id: 'companions', title: '伙伴', description: '对话、装备与遗物' },
  { id: 'vision', title: '现场视觉与空间几何', description: '视角、射线与几何' },
  { id: 'broadcast', title: '直播与加入方式', description: '加入方式与解说节奏' },
  { id: 'state', title: '当前环境读数', description: '任务、目标、探索、规则与摄像机当前采样' },
] as const;

export type ServerGuideTopic = typeof MYMC_GUIDE_TOPICS[number]['id'];

export function serverGuideIndex(): string {
  return MYMC_GUIDE_TOPICS.map(({ id, title, description }) => `${id}：${title}；${description}`).join('\n');
}

/** Templates remain intact so the World can render them from its current envPromptVars. */
export function readServerGuide(topic?: unknown): { text: string; failed?: true; data?: {status:'invalid_arguments';code:'arguments.guide_topic';executed:false} } {
  if (topic === undefined || topic === 'index') return {
    text: `千灯纪玩法索引。资料包 ${QIANDENGJI_PACK.id}@${QIANDENGJI_PACK.version}，维护者资料；用 mymc_guide 的 topic 读取相关全文，规则与命令以当次服务端回执为准。\n${serverGuideIndex()}`,
  };
  if (topic === 'maids') topic = 'companions'; // prior saved guide links
  const entry = MYMC_GUIDE_TOPICS.find((candidate) => candidate.id === topic);
  if (!entry) return { failed: true, data:{status:'invalid_arguments',code:'arguments.guide_topic',executed:false}, text: `玩法主题无效。省略 topic 查看索引，或使用以下主题：\n${serverGuideIndex()}` };
  const text = readFileSync(new URL(`./guides/${entry.id}.md`, import.meta.url), 'utf8').trim();
  return { text: `# 千灯纪 · ${entry.title}\n\n资料记录来源与操作建议；规则、位置和状态以当前服务端回执为准。\n\n${text}` };
}
