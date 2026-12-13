/** Player-facing phrasing only. Machine identifiers stay in event metadata. */
export function personalActivity(goal: string, count: number, last?: string): string {
  // "正在做任务" is a legacy in-flight marker used by host idle recovery.
  const intent = goal.replace(/\s+/gu, ' ').trim().slice(0, 90);
  const state = last && /\((?:失败|blocked|partial|failed|cancelled)\)$/u.test(last)
    ? '上一步没做完' : count > 0 ? '已经做了一部分操作' : '还在着手准备';
  return `[正在做任务] 我想做的是「${intent}」。${state}，实际进展以现场为准。`;
}

// A claimed hand-off to an unnamed crew is the same split even without technical words.
// Match first-person/subjectless assertions, not a named companion, a shortage or a request.
const phantomCrew = /(?:^|[，,。！!；;：:～~…])(?:我(?:这边|自己)?|这边)?(?:刚刚?|已经|已|先|又|就|还|也|都|早就|才|正|正在|打算|准备|会|要){0,4}(?:(?:安排|调派|调动|派出?|派给|喊|叫|找|雇|请|交给|让)(?:好|来|了|到|出|一个|几个|一批|些|一些|我的|个){0,4}(?:人手|施工队|工程队|建筑队|工人|帮手|助手|小弟)|(?:派|安排)(?:了|好|出|个|几个){0,3}人(?=去|来|替我|帮我|负责)|(?:让|交给|委托)(?:了)?(?:别人|其他人)(?=去|来|替我|帮我|负责))(?!(?:吗|么|没|呢[?？]|[?？]|了[吗么?？]))/u;

// Catch delegation slips in outgoing dialogue. Never edit incoming player words,
// tool instructions, valid player nicknames in /msg, or an audio mirror.
export function internalGameLine(line: unknown): boolean {
  if (typeof line !== 'string') return false;
  const text = line.replace(/^\/(?:msg|tell|w)\s+\S+\s+/iu, '').replace(/\[[^\]\r\n]{1,32}\]/gu, '').replace(/[\s\p{Cf}]/gu,'');
  if (phantomCrew.test(text)) return true;
  return /(?:交给了?|派了?个?|安排|委托|让|叫|等|我的|转给)(?:我的|一个|那个|个|小)?(?:后台(?:任务|进程)?|(?:mc[_-]?)?workers?\b|执行线程|子进程|主脑|子代理)/iu.test(text)
    || /(?<!舞台|管理|直播间|剧场|网站|手机)(?:后台(?:任务|进程)?|(?<![a-z0-9_])(?:mc[_-]?)?workers?(?![a-z0-9_])|子进程|主脑|子代理|执行线程)[，,：:]?(?:刚|在|还在|正|正在|已经|已|会|继续|正好|先|去|又|那边|负责){0,5}(?:帮我|替我|搭|盖|建|挖|采|砍|找|收集|做|修|干活|推进|接手|接管|卡住|忙|施工|处理|完成|执行|报错|汇报|告诉我|翻车|反馈|安排)/iu.test(text);
}
export function splitGameSpeech(tool: string, args: Record<string, unknown>): boolean {
  if (tool === 'mc_chat' || (tool === 'mc_voice' && args.action === 'speak')) return internalGameLine(args.text);
  return tool === 'mc_do' && Array.isArray(args.steps) && args.steps.some(step =>
    step?.skill === 'chat' && internalGameLine(step.text));
}
export function gameDraft(draft: string): string {
  try {
    const value = JSON.parse(draft);
    if (value?.kind === 'reply' && internalGameLine(value.text)) return '{"kind":"handoff"}';
  } catch { /* the SDK validates and diagnoses malformed drafts */ }
  return draft;
}

// Scope the reminder to the one acceptance the speaker sees, without changing the SDK data or poll contract.
export function personalStart(action:unknown, text:string):string {
  if(action!=='start'&&action!=='resume')return text;
  try{
    const receipt=JSON.parse(text);
    if(receipt?.status!=='running'||typeof receipt.id!=='string')return text;
    return JSON.stringify({...receipt,perspective:'我自己'+(action==='resume'?'接着做':'准备动手')+'。这里只确认我启动了计划，还没确认进度。说自己的打算即可。'});
  }catch{return text;}
}
