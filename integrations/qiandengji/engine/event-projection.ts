/** A display projection only. Never infer quest completion, permissions or
 * the receiving player from prose. This module is not mounted on other servers. */
export function professionView(value:string):string {
  return value.split('\n').map(line => {
    if (line.startsWith('[原生 RPG 最近观测] ')) return line.split('。RPG等级与原版经验等级分别记录')[0]!;
    if (line.startsWith('职业技能最近观测 ')) return line.split('。这是服务器清单')[0]!;
    if (line.startsWith('[职业技能现读] ')) return line.split('。mc_skills 读完整列表')[0]!;
    if (line.startsWith('[职业成长] ')) return line.split('学习点与天赋点独立')[0]!;
    return line;
  }).join('\n');
}

export function nativeStateView(text:string): {key:string;text:string;at?:number} | null {
  const state = /^\[原生 RPG 最近观测\] ([\w:.-]+) (\S+?)；/u.exec(text);
  if (state && Number.isFinite(Date.parse(state[2]!))) {
    return {key:'nativeRpg:' + state[1], text:professionView(text), at:Date.parse(state[2]!)};
  }
  return null;
}

export function systemStateView(text:string): {key:string;text:string} | null {
  if (text.startsWith('[队伍] 在线 ')) {
    return {key:'party',text:text.split('若约好组队试炼且尚未通知')[0]!};
  }
  if (text.startsWith('[MC 系统] MC_TRIAL_RESCUE_STATE ')) {
    try {
      const r = JSON.parse(text.slice('[MC 系统] MC_TRIAL_RESCUE_STATE '.length));
      if (r.schema === 1 && r.active === false && r.downed === false && r.rescueActive === false && r.participants === 0)
        return {key:'trial-rescue',text:'[救援] 本人未参战，存档点和救援未生效。'};
    } catch { /* Incomplete packets remain visible. */ }
  }
  if (text.startsWith('[MC 系统] MC_DUNGEON status ')) {
    const data = new Map(text.trim().split(/\s+/u).slice(4).map(t => {
      const at = t.indexOf('=');
      return [t.slice(0,at),t.slice(at+1)];
    }));
    const v=(k:string)=>data.get(k);
    // Active matches, inconsistent diagnostics and unknown protocol versions
    // always take the detailed path. A previous result is never current proof.
    if (v('participant') === 'false' && v('selfState') === 'not_participating' &&
        v('globalActive') === 'false' && v('globalState') === 'idle' && v('downed') === 'false' &&
        v('anomaly') === 'none' && v('activityType') && v('recipient') &&
        ['selfFloor','globalFloor','remainingMobs','trackedMobs','missingMobs','outsideMobs'].every(k=>v(k)==='0')) {
      return {key:'idle:'+v('recipient')+':'+v('activityType'),
        text:'[副本] '+v('activityType')+' 本人未参战，全服空闲。'+
          ['startAvailability','canStart','challengeTier','selectedDifficulty','difficultyMode','recommendedDifficulty','adventurerRank','maxFloor',
            'lastOutcome','lastFloor','lastReason','lastRunParticipant'].filter(k=>v(k)).map(k=>k+'='+v(k)).join(' ')};
    }
  }
  return null;
}

export function packSceneView(key:string, text:string) {
  if (key === 'nativeRpg') return professionView(text);
  if (key === 'messages' && /^\[千灯纪历史消息索引\]/u.test(text))
    return text.split('mc_messages list/search')[0]!;
  if (key === 'companions') return text
    .replace(/\[伙伴当前观察；旧服务端采样不覆盖此项\]/gu,'[伙伴现况]')
    .replace(/不证明未传送、掉队或死亡。无需为等伙伴而冻结自身任务；跟随由实际配置和服务端处理。/gu,'状态未知。')
    .replace(/\[随行角色的最近服务端记录；身份与归属已确认，后续变化须查询\]/gu,'[伙伴旧采样]')
    .replace(/ 历史死亡 [^；\n]+；最近确认存活 [^；\n]+；遗物另查。/gu,'（旧死亡后已确认存活）');
  return text;
}
