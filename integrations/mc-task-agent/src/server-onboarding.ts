export interface ServerVisitRecord {
  serverId?: string;
  scope: string;
  scopeLabel: string;
  firstSeenAt: string;
  lastSeenAt: string;
  visits: number;
}

export type ServerVisitLedger = Record<string, ServerVisitRecord>;

export function recordServerVisit(
  ledger: ServerVisitLedger | undefined,
  visit: { serverId?: string; scope: string; scopeLabel: string; at: string },
): { ledger: ServerVisitLedger; isFirstVisit: boolean; visits: number } {
  const next: ServerVisitLedger = { ...(ledger ?? {}) };
  const key = visit.scope;
  const prev = next[key];
  const visits = (prev?.visits ?? 0) + 1;
  next[key] = {
    serverId: visit.serverId ?? prev?.serverId,
    scope: visit.scope,
    scopeLabel: visit.scopeLabel,
    firstSeenAt: prev?.firstSeenAt ?? visit.at,
    lastSeenAt: visit.at,
    visits,
  };
  return { ledger: next, isFirstVisit: !prev, visits };
}

export const PLUGIN_SERVER_DISCOVERY_GUIDE = [
  '通用插件/生存服上手与本服手册原则（以本服实时回执为准，勿沿用其他服务器的指令）：',
  '- 切服或初来乍到时，先并行查 mc_knowledge {"source":"server"}、mc_memory（搜“服务器 手册 传送 菜单”）、mc_messages（进服公告）和 mc_bag（有书用 detail:"book" 翻读，有菜单物品右键开并用 mc_window 读），再留意出生点告示牌/传送门/NPC，必要时低频试探 1–2 个安全只读指令（如 /help 或本服公告/菜单提示的指令）或礼貌请教在线玩家了解本服世界传送与特色玩法。',
  '- 把实测验证过的传送点、世界入口、可用/不可用指令、领地与红石规则用 mc_memory {"action":"remember"} 沉淀为当前服专属手册，后续切回直接检索复用，不再重复试错。',
].join('\n');

export function buildServerArrivalNotice(params: {
  changedServer: boolean;
  isFirstVisit: boolean;
  prevLabel?: string;
  newLabel: string;
  publicServerAddress?: string | null;
  serverPack: string;
  switchedBy?: 'agent' | 'operator';
  reason?: string;
}): string | null {
  if (!params.changedServer || !params.prevLabel) return null;
  const addrNote = params.publicServerAddress ? `（公开加入地址：${params.publicServerAddress}）` : '';
  const isQdj = params.serverPack === 'qiandengji';
  const packNote = isQdj
    ? '当前为千灯纪 RPG 服，已挂载 mc_guide / mc_query / mc_skills / mc_task_action 等专属工具（可先查 mc_query {"query":"journal"} 或 mc_guide）。'
    : '当前为原版/插件生存服（可用 mc_knowledge {"source":"server"} 查服规与公开地址、mc_options {"intent":"inspire"} 抽灵感、mc_bag 看随身装备与指南书）。';
  const onboardingNote = params.isFirstVisit
    ? (isQdj
      ? '这是你首次来到该服务器，先并行读 mc_messages、mc_bag（含 detail:"book" 查随身手册）、mc_guide 目录与 mc_memory，摸清本服传送与玩法入口后把要点记入 mc_memory。'
      : '这是你首次来到该服务器，请主动完成「新服上手学习」：(1) 先并行查 mc_knowledge {"source":"server"}、mc_memory（搜“服务器 手册 传送 菜单”）、mc_messages（进服公告）和 mc_bag（检查有没有新手手册书或菜单钟表/罗盘，有书用 detail:"book" 读、有菜单物品右键用 mc_window 读）；(2) 留意出生点附近的告示牌、传送门与引导 NPC，若还不清楚本服功能和世界传送，可低频试探 1–2 个安全只读指令（如 /help 或本服公告/菜单提示的指令）或礼貌在公屏请教在线玩家；(3) 把实测有效的世界/传送方式、菜单入口、不可用指令和特色玩法用 mc_memory {"action":"remember"} 存成本服专属手册！')
    : '请先按需查 mc_memory（搜“服务器 手册 传送”）与 mc_knowledge {"source":"server"} 回顾本服已验证的传送点/功能菜单，并留意 mc_messages / mc_bag 是否有新公告或新手书；遇到新发现随时补记到 mc_memory。';

  const byNote = params.switchedBy === 'agent'
    ? `你刚刚主动从「${params.prevLabel}」切换到了「${params.newLabel}」${params.reason ? `（理由：${params.reason}）` : ''}`
    : `当前连接的服务器已从「${params.prevLabel}」切换到了「${params.newLabel}」`;
  return `[服务器已切换] ${byNote}${addrNote}。旧服的坐标、背包、蓝图、箱子、领地和指令都属于旧服，请勿带入当前服；当前服世界数据完全独立，请以本服实时读数为准。${packNote}${onboardingNote} 可用 avatar_voice 自然跟观众说一声换服来「${params.newLabel}」玩啦（顺手更新直播公告栏），再开始当前服的游玩。`;
}
