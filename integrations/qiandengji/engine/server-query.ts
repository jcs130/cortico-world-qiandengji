import { guildLifeProgress, guildTaskProgress } from './guild-contracts.ts';
import { contractReceipt, receiptRequest } from './contract-receipt.ts';
import type { ServerQueryDefinition } from 'agent-mc-world/extension';
import { surveyReference } from './survey-reference.ts';
import { censusReplyView } from './companion-view.ts';
import { cleanPartyLine,partyStatusBrief } from './party-status.ts';
import { housingReply } from './housing.ts';
import { nativeRpgMessage, readNativeRpgStatus, readNativeSkills, readNativeTalentTree } from './native-rpg.ts';
import { stashFind } from './stash-find.ts';
import { inventoryBatchPreviews, STORAGE_TRADE_QUERIES } from './storage-trade-query.ts';
import { merchantOffers } from './merchant-reads.ts';
import { TRIAL_ARENA_TRAVEL } from './travel-points.ts';

/**
 * Explicit read-only subset of the optional Qiandengji protocol.
 * Sources: guides/cli.md and the MC_STATUS / MC_SITE_DUNGEON_LIST / STATE / INFO
 * receipts. These definitions do not authorize arbitrary commands containing
 * "status", nor follow a server-provided nextCommand automatically.
 *
 * matchReply is called only by the core's provenance-checked query lane. The
 * server does not echo a request nonce here; recipient/subject matching narrows
 * a fresh reply on the current connection, not proof of unique request identity.
 */
const subjectId = /^[a-z][a-z0-9_-]{0,63}$/;
const playerUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const QIANDENGJI_SKILLS_ROSTER_COMMAND = '/mycli skills mine --json';
const noArguments: NonNullable<ServerQueryDefinition['argumentsSchema']> = {
  type: 'array', minItems: 0, maxItems: 0, items: { type: 'string' },
};
const subjectArgument: NonNullable<ServerQueryDefinition['argumentsSchema']> = {
  type: 'array', minItems: 1, maxItems: 1,
  items: { type: 'string', pattern: subjectId.source, maxLength: 64,
    description: 'Copy one ID actually returned by this server; never invent or reuse an ID from another World.' },
};
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Published VortexBridge query shapes; mutation receipts never satisfy these definitions. */
function nativeDefinition(id: string, description: string, command: string, argument: boolean,
  matches: (value: Record<string, unknown>, args: string[]) => boolean): ServerQueryDefinition {
  return { id, description, argumentsSchema: argument ? subjectArgument : noArguments,
    command: args => argument ? args.length === 1 && subjectId.test(args[0]) ? `${command} ${args[0]} --json` : null
      : args.length === 0 ? `${command} --json` : null,
    matchReply: (text, args, username) => {
      if (!username || (argument ? args.length !== 1 || !subjectId.test(args[0]) : args.length !== 0)) return null;
      const value = nativeRpgMessage(text);
      return value && matches(value, [...args]) ? { data: value, ok: true } : null;
    } };
}

function payload(text: string, marker: string): Record<string, unknown> | null {
  if (!text.startsWith(marker + ' ')) return null;
  const json = text.slice(marker.length + 1);
  if (/[\r\n]/.test(json)) return null;
  try {
    const value = JSON.parse(json);
    return value && typeof value === 'object' && !Array.isArray(value)
      && value.schemaVersion === 1 ? value : null;
  } catch { return null; }
}

function professionStatus(expectedUuid?: string): ServerQueryDefinition {
  return { id: 'profession.status', argumentsSchema: noArguments,
    description: 'Read the current profession overview, including the explicit unselected state. Current MC_PROFESSION replies are scoped to the body UUID when available. Never chooses, changes or resets a class.',
    command: args => args.length === 0 ? '/mycli profession status --json' : null,
    matchReply: (text, args, username) => {
      if (!username || args.length) return null;
      if (!text.startsWith('MC_PROFESSION ')) {
        const legacy = nativeRpgMessage(text);
        return legacy?.queryOnly === true && typeof legacy.class === 'string' && subjectId.test(legacy.class)
          && (!Object.hasOwn(legacy, 'authority') || legacy.authority === 'VortexRPG')
          ? { data: legacy, ok: true } : null;
      }
      if (text.length > 65_536 || /[\r\n]/.test(text)) return null;
      let value: unknown;
      try { value = JSON.parse(text.slice('MC_PROFESSION '.length)); } catch { return null; }
      if (!object(value) || value.queryOnly !== true || value.readOnly !== true || value.authority !== 'VortexRPG'
        || value.backend !== 'vortex' || typeof value.available !== 'boolean' || typeof value.classSelected !== 'boolean'
        || typeof value.class !== 'string' || !subjectId.test(value.class)
        || value.classSelected !== (value.class !== 'none')
        || typeof value.subjectUuid !== 'string' || !playerUuid.test(value.subjectUuid)
        || expectedUuid && value.subjectUuid.toLowerCase() !== expectedUuid.toLowerCase()) return null;
      return { data: value, ok: true };
    } };
}

const talentTree: ServerQueryDefinition = {
  id: 'skills.tree', argumentsSchema: noArguments,
  description: 'Read current self Vortex talent points, allocated passive nodes and prerequisites. An unselected profession can return a known class_required precondition. This query never selects a class or spends points.',
  command: args => args.length === 0 ? '/mycli skills tree --json' : null,
  matchReply: (text, args, username) => {
    if (!username || args.length) return null;
    const value = nativeRpgMessage(text);
    if (!value) return null;
    if (value.success === false && value.reason === 'class_required' && value.outcome === 'not_executed'
      && value.changed === false && value.saved === false && value.saveState === 'not_applicable'
      && value.nextCommand === '/mycli profession list') return { data: value, ok: false };
    return readNativeTalentTree(value, new Date().toISOString()) ? { data: value, ok: true } : null;
  },
};

// AgentFriend SkillAssessments query branches: no enrollment, submission or
// transfer. The native reply identifies its self subject by UUID, not username.
// The shared lane verifies server provenance/current connection/arrival; this
// contract preserves subjectUuid but does not claim a separate UUID comparison
// or unique request nonce. Never accept an unrelated mutation/error as a query.
export const shelterVisualPolicy='goddess_shelter_v2';
export function knownShelterPolicy(value:unknown) {
  return value==='bed_and_roof_v1'||value===shelterVisualPolicy;
}
/** V2 verifies the actual build via server-side imagery as well as the physical
 * checks. A pending or detached review never authorizes a success claim. */
export function shelterVisualReady(result:Record<string,unknown>,started:unknown,until:unknown){
  const v=result.visualReview;
  const digest=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/i.test(x);
  return result.policy===shelterVisualPolicy&&object(v)&&v.status==='ready'&&v.policy===result.policy
    &&typeof v.worldUuid==='string'&&playerUuid.test(v.worldUuid)&&digest(v.imageSha256)&&digest(v.sceneSha256)
    &&typeof v.reviewedAt==='number'&&Number.isSafeInteger(v.reviewedAt)
    &&typeof started==='number'&&v.reviewedAt>=started&&typeof until==='number'&&v.reviewedAt<=until;
}
/** The clock can be absent only on the explicit untimed protocol. The caller
 * must already have authenticated this account's status via matchReply. */
export function untimedShelterStatus(a:Record<string,unknown>){
  const d=a.requirements;
  return a.type==='status'&&a.examId==='shelter_basic'&&a.untimed===true&&a.timeLimitSeconds===0
    &&a.expiresAt==null&&a.deadlineAt==null&&a.evaluationPolicy==='direct_result_v1'
    &&object(d)&&d.id===a.examId&&d.primitive==='contract_record'&&d.enabled===true
    &&d.untimed===true&&d.timeLimitSeconds===0&&d.timeout===0&&d.version===a.version
    &&Array.isArray(d.proofs)&&d.proofs.length===1&&d.proofs[0]==='shelter'
    &&object(a.result)&&knownShelterPolicy(a.result.policy);
}

/** "submitted" by itself is neither a pass nor a reason to resume building.
 * Require the filed certificate's original subject, attempt and physical proofs. */
export function shelterCertificate(a:Record<string,unknown>,now:number){
  const result=a.result;
  const empty=(v:unknown)=>Array.isArray(v)&&v.length===0;
  return untimedShelterStatus(a)&&a.available===true&&a.state==='submitted'&&a.reason==='submitted'
    &&a.phase==='complete'&&a.canSubmit===false&&a.durableConfirmed!==false
    &&typeof a.runId==='string'&&!!a.runId&&typeof a.startedAt==='number'&&Number.isSafeInteger(a.startedAt)&&a.startedAt>0
    &&Array.isArray(a.practiceProofs)&&a.practiceProofs.includes('shelter')&&empty(a.missingPracticeProofs)&&empty(a.missingProofs)
    &&object(result)&&result.ready===true&&result.available===true&&result.actorUuid===a.subjectUuid
    &&result.runId===a.runId&&result.startedAt===a.startedAt&&typeof result.observedAt==='number'
    &&Number.isSafeInteger(result.observedAt)&&result.observedAt>=a.startedAt&&result.observedAt<=now+5000
    &&(result.policy==='bed_and_roof_v1'||shelterVisualReady(result,a.startedAt,result.observedAt))
    &&empty(result.missingProofs)&&empty(result.unchecked)&&object(result.checks)&&result.checks.bed===true&&result.checks.roof===true
    &&object(result.placementProofs)&&result.placementProofs.bed===true&&result.placementProofs.roof===true;
}
function guildExam(kind: 'promotion' | 'status' | 'info'): ServerQueryDefinition {
  const valid = (args: readonly string[]) => kind === 'info'
    ? args.length === 1 && subjectId.test(args[0]) : args.length === 0;
  return { id: `guild.exam.${kind}`, argumentsSchema: kind === 'info' ? subjectArgument : noArguments,
    description: `只读公会考试${kind === 'promotion' ? '下一阶资格、声望缺项、履历与本场实操要求' : kind === 'status' ? '本人当前考试与原生分步指引' : '一项服务端已列出的考题、准备条件与验收要求'}。`
      + (kind === 'info' ? 'arguments:["实际考题ID"]。' : 'arguments:[]。')
      + '公会段位不是职业等级；保留原生 subjectUuid、历史结果和下一步命令，查询不执行 nextCommand、不报名、不交付、不晋级。无请求 nonce，由核心校验当前连接的可信服务端回包。',
    command: args => valid(args) ? `/mycli guild exam ${kind}${kind === 'info' ? ' ' + args[0] : ''} --json` : null,
    matchReply: (text, args, username) => {
      if (!username || !valid(args)) return null;
      const value = payload(text, 'MC_GUILD_EXAM');
      if (!value || value.scope !== 'self' || typeof value.subjectUuid !== 'string'
        || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value.subjectUuid)) return null;
      const matches = kind === 'info'
        ? value.type === 'definition' && value.id === args[0] && typeof value.eligibility === 'string'
        : value.type === kind && typeof value.available === 'boolean'
          && Number.isSafeInteger(value.gradeIndex) && Number(value.gradeIndex) >= 0
          && (kind !== 'promotion' || typeof value.fame === 'number' && Number.isFinite(value.fame));
      return matches ? { ok: true, data: value } : null;
    } };
}

function dungeonDefinition(kind: 'status' | 'info', marker: string, description: string): ServerQueryDefinition {
  return {
    id: `dungeon.${kind}`,
    description,
    argumentsSchema: subjectArgument,
    command: args => args.length === 1 && subjectId.test(args[0])
      ? `/mycli dungeon ${kind} ${args[0]} --json` : null,
    matchReply: (text, args, username) => {
      if (args.length !== 1 || !subjectId.test(args[0]) || !username) return null;
      const error = payload(text, 'MC_SITE_DUNGEON_RESULT');
      if (error && error.activityType === 'site_dungeon' && error.commandRoot === '/mycli dungeon'
        && error.recipient === username && error.id === args[0] && error.action === kind
        && error.success === false && typeof error.reason === 'string') return { data: error, ok: false };
      const value = payload(text, marker);
      if (!value || value.activityType !== 'site_dungeon' || value.commandRoot !== '/mycli dungeon'
        || value.recipient !== username || value.id !== args[0]) return null;
      return { data: value, ok: true };
    },
  };
}

const pagePattern = /^[1-9][0-9]{0,3}$/;
function dungeonCatalogPage(args: readonly string[]): number | null {
  if (args.length === 0) return 1;
  return args.length === 1 && pagePattern.test(args[0]) ? Number(args[0]) : null;
}

const dungeonList: ServerQueryDefinition = {
  id: 'dungeon.list',
  description: 'Read a site dungeon catalog page. Omit arguments for page 1; arguments:["2"] reads page 2. Copy a matching items[].id for dungeon.info/status or a separate join command. Catalog IDs identify sites; a run ID or event cursor is different. An active entry does not establish that you can join it.',
  argumentsSchema: {
    type: 'array', minItems: 0, maxItems: 1,
    items: { type: 'string', pattern: pagePattern.source, maxLength: 4 },
  },
  command: args => {
    const page = dungeonCatalogPage(args);
    if (page === null) return null;
    return args.length === 0 ? '/mycli dungeon list --json' : `/mycli dungeon list --page ${page} --json`;
  },
  matchReply: (text, args, username) => {
    const page = dungeonCatalogPage(args);
    if (!username || page === null) return null;
    const value = payload(text, 'MC_SITE_DUNGEON_LIST');
    if (!value || value.activityType !== 'site_dungeon' || value.commandRoot !== '/mycli dungeon'
      || value.recipient !== username || value.page !== page
      || !Number.isSafeInteger(value.pages) || Number(value.pages) < page
      || !Number.isSafeInteger(value.total) || !Array.isArray(value.items)
      || value.items.length > 64 || Number(value.total) < value.items.length
      || !value.items.every(item => object(item) && typeof item.id === 'string' && subjectId.test(item.id))) return null;
    return { data: value, ok: true };
  },
};

const legacyJournalFilters = ['all', 'guild', 'skills'];
const journalFilters = ['mine', 'ready', 'available', 'history', 'story', ...legacyJournalFilters];
const acceptedStates = ['in_progress', 'paused', 'ready_to_turn_in', 'ready_to_claim', 'blocked'] as const;
const journalCountKeys = ['accepted', ...acceptedStates, 'closed', 'available', 'sourcesPending'] as const;
type JournalCounts = Record<typeof journalCountKeys[number], number>;

/** Self journal counters are independent of the filtered total and visible page.
 * They do not convey entitlement to a reward or make any item actionable. */
export function journalCounts(v: Record<string, unknown>): JournalCounts | undefined {
  if (!object(v.counts)) return;
  const counts = {} as JournalCounts;
  for (const key of journalCountKeys) {
    const n = v.counts[key];
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return;
    counts[key] = n;
  }
  if (counts.accepted !== acceptedStates.reduce((sum, state) => sum + counts[state], 0)) return;
  return counts;
}

const journalPageNumber = /^[1-9][0-9]{0,2}$/;
function journalRequest(args: readonly string[]) {
  if (args.length > 2 || args.some(arg => typeof arg !== 'string')) return null;
  const filtered = journalFilters.includes(args[0]);
  if (args.length === 2 && !filtered) return null;
  const page = args[filtered ? 1 : 0];
  if (page !== undefined && !journalPageNumber.test(page)) return null;
  return { filter: filtered ? args[0] : 'all', page: Number(page ?? 1) };
}
const journalArgument: NonNullable<ServerQueryDefinition['argumentsSchema']> = {
  type: 'array', minItems: 0, maxItems: 2,
  items: { type: 'string', pattern: '^(?:' + journalFilters.join('|') + '|[1-9][0-9]{0,2})$', maxLength: 9,
    description: 'Optional view (' + journalFilters.join('|') + '), then optional page (1-999). A page alone is valid.' },
};
function journalDefinition(id: 'journal' | 'tasks.overview'): ServerQueryDefinition {
  return {
    id,
    argumentsSchema: journalArgument,
    description: '只读本人任务。mine 在办、ready 待交或待领、available 可接、history 已结束、story 剧情、all 全部，兼容 guild/skills。可加页码。counts.accepted 为在办数，total 仅当前视图，缺计数时不可按页内条数推算。计数不授权提交或领奖，按当前条目核对实际回执。',
    command: args => journalRequest(args) ? ['/mycli journal', ...args, '--json'].join(' ') : null,
    matchReply: (text, args, username) => {
      const request = journalRequest(args);
      if (!username || !request) return null;
      const value = payload(text, 'MC_JOURNAL');
      if (!value || value.type !== 'journal' || value.scope !== 'self' || value.readOnly !== true
        || typeof value.subjectUuid !== 'string' || !playerUuid.test(value.subjectUuid)
        || value.filter !== request.filter || value.page !== request.page
        || !Number.isSafeInteger(value.pages) || Number(value.pages) < Number(value.page)
        || value.pageSize !== 7 || !Array.isArray(value.items) || value.items.length > 7
        || (value.total !== undefined && (!Number.isSafeInteger(value.total) || Number(value.total) < 0))
        || !Array.isArray(value.groups) || value.groups.length !== 2
        || !value.groups.includes('guild') || !value.groups.includes('skills')) return null;
      if ((value.counts !== undefined || !legacyJournalFilters.includes(request.filter)) && !journalCounts(value)) return null;
      if (!value.items.every(item => object(item) && typeof item.itemId === 'string'
        && /^[a-z_]{1,32}:[A-Za-z0-9_:.-]{1,100}$/.test(item.itemId)
        && ['guild', 'skills'].includes(String(item.group))
        && typeof item.sourceSystem === 'string' && typeof item.sourceId === 'string'
        && item.itemId === item.sourceSystem + ':' + item.sourceId
        && (item.subjectUuid === undefined || item.subjectUuid === value.subjectUuid)
        && (typeof item.state === 'string' || typeof item.journalState === 'string')
        && typeof item.nextCommand === 'string'
        && item.nextCommand.startsWith('/mycli '))) return null;
      return { ok: true, data: value };
    },
  };
}

/** These legacy guild reads reject a format flag. The signed-in connection is
 * the only available scope. There is no recipient or nonce, so a matched
 * progress line/board index never proves enrolment, a reward or completion. */
function guildRead(kind:'status'|'board'):ServerQueryDefinition {
  return {
    id:'guild.'+kind, argumentsSchema:noArguments,
    description:kind==='status' ? '公会在办进度，不提交或领奖。完整清单查 journal ["mine"]。'
      : '公会看板索引，候选另见系统消息。精简列表优先 journal ["available"]。',
    command:args=>args.length===0?'/mycli guild '+kind:null,
    matchReply(text,args,username) {
      if(args.length||!username||text.length>4096||/[\n\r]/.test(text))return null;
      if(kind==='status'){
        if(text==='当前没有在办的委托。')return {ok:true,data:{active:false}};
        const progress=guildLifeProgress(text)??guildTaskProgress(text);
        if(progress)return {ok:true,data:progress};
      }
      if(!text.startsWith('{'))return null;
      let row:unknown;
      try{row=JSON.parse(text);}catch{return null;}
      if(!object(row)||row.schemaVersion!==1||'recipient' in row||'playerUuid' in row||
        'subjectUuid' in row || 'success' in row || 'mutation' in row)return null;
      if(kind==='board'){
        if(row.type!=='MC_MARKET_BOARD'||row.command!=='/mycli guild status'||
          row.nextCommand!==row.command||Object.keys(row).length!==4)return null;
        return {ok:true,data:{type:row.type,indexOnly:true,itemsInSystemFeed:true}};
      }
      if(row.type!=='MC_MARKET_STATUS'||typeof row.task!=='string'||!subjectId.test(row.task)||
        typeof row.phase!=='string'||!subjectId.test(row.phase)||
        ![row.target,row.progress,row.remaining].every(v=>Number.isSafeInteger(v)&&Number(v)>=0)||
        !row.target||Number(row.target)!==Number(row.progress)+Number(row.remaining))return null;
      const {type,phase,task,progress,target,remaining}=row;
      const reference=surveyReference(row);
      return {ok:true,data:{type,phase,task,progress,target,remaining,...(reference?{reference}: {})}};
    }
  };
}

// Exact encoder round trip only. Do not let any "preview" operation lose a
// --dry-run flag or assume that a command merely ending in "status" is safe.
const optionalFormat=new Set(['journal','guild.exam.promotion','guild.exam.status','guild.exam.info',
  'trial.status','status','skills.status','profession.list','profession.info','profession.status','skills.tree','skills.info',
  'dungeon.status','dungeon.info','dungeon.list','storage.overview','storage.find','party.status','housing.status',
  'trade.shop.list','trade.recycle.list','trade.recycle.status']);
function routeRead(query:ServerQueryDefinition){
  if(query.id==='tasks.overview')return {...query,commandRoute:false as const};
  // Same player account. Keep the canonical typed receipt with pending state.
  if(query.id==='trade.wallet')return {...query,commandRoute:{optionalFormatFlag:'--json',fixedReadAliases:['/mycli trade wallet']}};
  return optionalFormat.has(query.id)?{...query,commandRoute:{optionalFormatFlag:'--json'}}:query;
}

const sharedQueries: readonly ServerQueryDefinition[] = [
  journalDefinition('journal'), journalDefinition('tasks.overview'), guildRead('status'), guildRead('board'),
  {
    id:'journal.receipt',
    description:'本人市场委托精确对账。参数依次为 tm_ 委托 ID、原场次完整小写 UUID。仅历史，不是新交单或物品到账。unknown 不代表未完成，勿重复交单。',
    argumentsSchema:{type:'array',minItems:2,maxItems:2,items:{type:'string',maxLength:63,
      pattern:'^(?:tm_[a-z0-9_]{1,60}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$'}},
    command:args=>receiptRequest(args)?'/mycli journal receipt '+args.join(' ')+' --json':null,
    matchReply(text,args,username){
      if(!username||!receiptRequest(args))return null;
      const v=payload(text,'MC_JOURNAL_RECEIPT'),r=v&&contractReceipt(v);
      return v&&r&&r.source==='history'&&r.id===args[0]&&r.run===args[1]?{ok:true,data:v}:null;
    },
  },
  guildExam('promotion'), guildExam('status'), guildExam('info'),
  {
    id: 'trial.status',
    argumentsSchema: noArguments,
    description: 'Read the trial tower (试炼塔 / arena), NOT a site dungeon. arguments:[] only. Returns native MC_TRIAL_STATE, including participant, floor, remainingMobs and canStart. If the server directs travel to the entrance, entryTravel.step supplies the configured landing, which differs from the button coordinates. Recheck this status after travel. canStart is current server eligibility; lastOutcome is historical. Does not start or claim.',
    command: args => args.length === 0 ? '/mycli arena status --json' : null,
    matchReply: (text, args, username) => {
      if (args.length || !username) return null;
      const value = payload(text, 'MC_TRIAL_STATE');
      if (!value || value.activityType !== 'trial_tower' || value.recipient !== username
        || typeof value.active !== 'boolean' || typeof value.participant !== 'boolean'
        || !Number.isSafeInteger(value.floor) || Number(value.floor) < 0
        || !Number.isSafeInteger(value.maxFloor) || Number(value.maxFloor) < 1
        || !Number.isSafeInteger(value.remainingMobs) || Number(value.remainingMobs) < 0) return null;
      if (value.reason === 'reach_trial_entrance' && value.nextCommand === TRIAL_ARENA_TRAVEL.command
        && value.canStart === false && value.participant === false) {
        return { data: { ...value, entryTravel: { source: 'qiandengji-travel-profile',
          step: { skill: 'server_travel', command: TRIAL_ARENA_TRAVEL.command,
            at: [...TRIAL_ARENA_TRAVEL.landing], within: 3, dimension: 'overworld' }, verifyQuery: 'trial.status' } }, ok: true };
      }
      return { data: value, ok: true };
    },
  },
  {
    id: 'status',
    argumentsSchema: noArguments,
    description: 'Read current self status, including Vortex class, RPG level/xp, mana and economy when available. arguments:[] only. Requests --json and matches either the native MC_RPG status shape or legacy MC_STATUS self/name. Native replies have no subject/nonce: the core checks trusted server transport/current connection, not unique request attribution.',
    command: args => args.length === 0 ? '/mycli status --json' : null,
    matchReply: (text, args, username) => {
      if (args.length || !username) return null;
      const native = nativeRpgMessage(text);
      if (native && readNativeRpgStatus(native)) return { data: native, ok: true };
      const value = payload(text, 'MC_STATUS');
      if (!value || value.kind !== 'state' || value.scope !== 'self'
        || value.readOnly !== true || value.name !== username) return null;
      return { data: value, ok: true };
    },
  },
  {
    id: 'skills.status',
    argumentsSchema: noArguments,
    description: 'Read current self native MC_RPG available/common/learnable skills and skillPoints, preserving complete server fields such as learning cost/requiredLevel. arguments:[] only. Querying never chooses a class, learns/prepares/casts or spends points. No subject/nonce in native replies; current-connection server provenance is checked by the core.',
    command: args => args.length === 0 ? QIANDENGJI_SKILLS_ROSTER_COMMAND : null,
    matchReply: (text, args, username) => {
      if (args.length || !username) return null;
      const value = nativeRpgMessage(text);
      return value && readNativeSkills(value, new Date().toISOString()) ? { data: value, ok: true } : null;
    },
  },
  nativeDefinition('profession.list',
    'Read the native class directory. arguments:[] only; no selection or spending. No subject/nonce: trusted current-connection transport is checked, not unique request attribution.',
    '/mycli profession list', false, value => Array.isArray(value.classes) && value.classes.length <= 64
      && value.classes.every(id => typeof id === 'string' && subjectId.test(id))),
  talentTree,
  professionStatus(),
  nativeDefinition('profession.info',
    'Read one server-listed class and its starter spell. arguments:["class_id"]. Querying a class does not choose it; only an explicit separate profession choose operation may do so.',
    '/mycli profession info', true, (value, args) => value.id === args[0] && value.queryOnly === true
      && typeof value.starterSpell === 'string' && subjectId.test(value.starterSpell)),
  nativeDefinition('skills.info',
    'Read a current skill/spell or learning/talent node. arguments:["observed_id"]. Preserves the full native definition, prerequisites, actual learning state and nextCommand without executing it. Learning nodes and castable spells are distinct; no points, preparation or casting are performed.',
    '/mycli skills info', true, (value, args) =>
      value.id === args[0] && value.common === true && typeof value.available === 'boolean' && typeof value.learned === 'boolean'
      // Current common-skill definitions do not carry a learned flag: they
      // need no learning. Require the read-only definition and exact subject;
      // never substitute true for an absent learning state or accept a cast ack.
      || value.id === args[0] && value.common === true && value.queryOnly === true
        && typeof value.available === 'boolean' && typeof value.name === 'string'
        && typeof value.command === 'string' && typeof value.effect === 'string'
      || object(value.definition) && value.definition.id === args[0] && typeof value.available === 'boolean'
      || object(value.skill) && value.skill.id === args[0] && value.queryOnly === true && typeof value.learned === 'boolean'
      || object(value.talent) && value.talent.id === args[0] && value.queryOnly === true && typeof value.learned === 'boolean'),
  dungeonList,
  dungeonDefinition('status', 'MC_SITE_DUNGEON_STATE',
    'Read a site dungeon state (遗迹/墓穴), NOT the trial tower; use trial.status for 试炼塔/arena. arguments:["server_observed_id"], one lowercase ASCII ID (letters, digits, underscore or hyphen, max64). Matches the connected recipient and exact dungeon ID. Active/current room, attendance, rewards and lastOutcome remain the server response; no start, join, travel, claim or retry.'),
  dungeonDefinition('info', 'MC_SITE_DUNGEON_INFO',
    'Read a site dungeon description and entry geometry. arguments:["server_observed_id"], one lowercase ASCII ID (letters, digits, underscore or hyphen, max64). Matches the connected recipient and exact dungeon ID. An info response does not establish a current run, cooldown, room clear or successful travel.'),
  merchantOffers, ...STORAGE_TRADE_QUERIES,
];

function housingStatus(uuid?:string):ServerQueryDefinition {
  return {
    id:'housing.status', argumentsSchema:noArguments,
    description:'只读查询本人住宅地块，按 worldKey、plotId、min/max 选址，未分配或过期不能施工。不会分配或传送。',
    command:args=>args.length===0?'/mycli housing status --json':null,
    matchReply(text,args,username) {
      const d=username && !args.length && housingReply(text,uuid);
      return d ? {ok:true,data:d} : null;
    },
  };
}
function partyStatus(uuid?:string,world?:{key?:string|null;uuid?:string|null}):ServerQueryDefinition {
  return {
    id:'party.status', argumentsSchema:noArguments,
    description:'只读本人队伍。队友在线不等于同台，另查 trial.status。无邀请、集结或传送。',
    command:args=>!args.length?'/mycli social party status --json':null,
    matchReply(text,args,username){
      if(!username||args.length||text.length>65536)return null;
      const line=cleanPartyLine(text);
      const row=payload(line,'MC_PARTY_STATE');
      if(!row||row.action!=='status'||row.type!=='party'||row.queryOnly!==true||
        !Array.isArray(row.roster)||typeof row.selfUuid!=='string'||!playerUuid.test(row.selfUuid)||
        (uuid&&row.selfUuid.toLowerCase()!==uuid.toLowerCase())||
        !partyStatusBrief('[MC 系统] '+line))return null;
      const location=object(row.location)&&object(row.location.world)?row.location.world:undefined;
      if(world?.key&&location?.key!==world.key||world?.uuid&&location?.uuid!==world.uuid)return null;
      const me=row.roster.find(m=>object(m)&&m.uuid===row.selfUuid);
      if((!uuid||row.inParty)&&(!me||me.name!==username))return null;
      // Keep functional fields when cosmetic payloads exceed the SDK's
      // structured receipt limit. Never slice the roster into a partial list.
      if(line.length>8192){
        const {schemaVersion,type,action,success,queryOnly,selfUuid,inParty,leaderUuid,memberCount}=row;
        const roster=row.roster.map(({uuid,online,name,dimension,position,ready})=>({uuid,online,name,dimension,position,ready}));
        return {ok:true,data:{schemaVersion,type,action,success,queryOnly,selfUuid,inParty,leaderUuid,memberCount,roster}};
      }
      return {ok:true,data:row};
    },
  };
}
export function qiandengjiServerQueriesForPlayer(uuid?: string,world?:{key?:string|null;uuid?:string|null}): readonly ServerQueryDefinition[] {
  return [...sharedQueries.map(query => {
    if(!uuid)return query;
    if(query.id==='profession.status')return professionStatus(uuid);
    if(!['journal','tasks.overview'].includes(query.id)&&!query.id.startsWith('guild.exam.'))return query;
    return {...query,matchReply(text:string,args:readonly string[],username:string){
      const match=query.matchReply(text,args,username);
      return match&&object(match.data)&&match.data.subjectUuid===uuid?match:null;
    }};
  }),
    stashFind(uuid), ...inventoryBatchPreviews(uuid), housingStatus(uuid), partyStatus(uuid,world)]
    .map(routeRead)
    .map(query=>['trial.status','dungeon.status','party.status'].includes(query.id)
      ? {...query,presentReply:censusReplyView,foldProjectedEcho:true} : query);
}

/** Static discovery has no player identity. Account-scoped batch receipts
 * require the adapter to bind its authenticated body's UUID. */
export const QIANDENGJI_SERVER_QUERIES = qiandengjiServerQueriesForPlayer();
