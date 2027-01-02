import {reserveCompanionOperation} from './companion-requests.ts';
import { partyQueryBrief, partyStatusBrief } from './party-status.ts';
import { NumenPrivateReplies, isPrivateCaption } from './numen-private.ts';
import { TrialRetry, Cooperation, locateTarget, partyRosterClaims, rosterHistoryHint, claimsPartyEntry, invitationTarget, invitationAddressIssue, partyGuardKey, partyRead, trialEntry, trialCheckpoint } from './cooperation.ts';
import { ShelterExam, activeShelter, choices, examCue, record, review, roomId, roomPlan, shelterReadKey,
  type Card, type RoomChoice, type Viewer } from './shelter-exam.ts';
import { inspectShelter } from './shelter-plan.ts';
import { QIANDENGJI_CAST_TOOL, invokeQiandengjiCast } from './cast-tool.ts';
import { portableStorageMisuseNote } from './portable-storage.ts';
import { personalStashHelp, stashPage, stashWindowHint, stashWindowMisuse, stashTakeAdmission, stashTakeArrival, stashTakeCommandIssue } from './storage-trade-query.ts';
import { merchantQuoteIssue, quotePageHint, ShopLocations } from './merchant-reads.ts';
import { RecycleQuotes } from './recycle-quotes.ts';
import { PendingPurchases, isShopOrder, shopRejection } from './pending-purchases.ts';
import { TrialEquipment } from './trial-equipment.ts';
import { MerchantSupply, possibleSaleDraft } from './merchant-supply.ts';
import { StashMaterials, storeAdmission } from './stash-materials.ts';
import { selectedStoreMatch } from './selected-store.ts';
import { RepairLookup, findHelp, stashFindRead, type SupplyRead } from './stash-find.ts';
import { CoBuild, CO_BUILD_TOOL } from './co-build.ts';
import { Housing, MARKET_CHANNEL, housingLessonIssue, type CircuitProbe } from './housing.ts';
import { Vec3 } from 'vec3';
import { ContractRelease } from './contract-release.ts';
import { VillageCommissions, villagePlanKey, villageReferenceIssue, wrongVillageSettlement } from './village-commissions.ts';
import { deniedStation, stationAdvice, StationRecovery } from './station-recovery.ts';
import { ContractReadIndex } from './contract-read-index.ts';
import { creditPrompt, RpgProgress, foreignGuildEvidence, attemptScope, examDeadline, type GoalCheckpoint } from './rpg-progress.ts';
import { deliveredSupplyGoal } from './daily-supply.ts';
import type { SupplyDelivery } from './contract-receipt.ts';
import { checkPortalBlock } from './survey-reference.ts';
import { TravelLandings } from './travel-points.ts';
import { TrialSearchState } from './trial-search.ts';
import { AdventureGatherings } from './adventure-gatherings.ts';
import { OccupiedSiteTracker } from './occupied-sites.ts';
import { PositionVoiceBindings } from './voice-speaker-binding.ts';
import { NumenNearbyJoin, type NumenNearbyMessage } from './numen-nearby.ts';
import type { SkillCall } from 'agent-mc-world/extension';
import * as extensionApi from 'agent-mc-world/extension';
// Older cores accept goto but discard 'within'. Never advertise an
// approach that those versions would execute as a one-block movement goal.
const hasGotoRadius=(()=>{
  const parsed=extensionApi.parseSteps([{skill:'goto',at:[0,64,0],within:5,walkOnly:true}]);
  const step='steps' in parsed ? parsed.steps[0] : undefined;
  return step?.skill==='goto' && 'within' in step && step.within===5 && step.walkOnly===true;
})();


function combatHealthCap(bot: Bot) {
  const cap = (extensionApi as {botMaxHealth?: (b: Bot) => number}).botMaxHealth;
  return Math.max(20, cap?.(bot) ?? 0, Number((bot as {maxHealth?: number}).maxHealth) || 0);
}
import { nativeBodyBlockedReason } from 'agent-mc-world/client';
import {commandPacingWaitMs, withCommandPacing, ObservedCommandCatalog, serverQueryTool, bindEntityIdentityResolver, readWorldIdentity} from 'agent-mc-world/extension';
import { executionFeedbackContext, hasExecutionFeedbackContext } from 'agent-mc-world/context';
import { observedCommandRoot, observedCommandUsage } from './command-usage.ts';
import { QIANDENGJI_SERVER_QUERIES, QIANDENGJI_SKILLS_ROSTER_COMMAND, qiandengjiServerQueriesForPlayer } from './server-query.ts';
import { companionFields, companionPayload, companionReadText, companionItemReadout, companionSearchText, companionTerminology, companionNotice, censusLine, presentCensus } from './companion-view.ts';
import { QIANDENGJI_COMPANIONS_TOOL, MaidState, verifiedModeReceipt, dialogueWaitMs, companionInputHint, companionInventoryCorrection, lastObservedCompanionSlot, maidArguments, maidReadAction, maidSystemReply, maidInventoryAccess } from './maids.ts';
import { seedMaidReply } from './viewer-maids.mjs';
import { commandForCompanion, createMaidPort, decodeMaidReply, maidCommand, matchesMaidReply, type MaidCommand, type MaidPort, type MaidReply } from './maid-port.mjs';
import { type MinecraftWorldOptions, type IdentityObservation } from 'agent-mc-world/extension';
import { join } from 'node:path';
import type { MinecraftBot as Bot } from 'agent-mc-world/extension';
import type { ToolCallContext, ToolDef, ToolOutcome } from 'agent-mc-world/contracts';
import { parseSkillsPayload, VIEWER_STATE_CHANNEL } from './viewer-state.ts';
import { QiandengjiBridge } from './bridge.ts';
import {publicDenial,sameBreak} from './public-structure.ts';
import { NativeRpgState } from './native-rpg.ts';
import {GuildEvidence} from './guild-evidence.ts';
import {submissionRef, saleQuotaIssue, trialSaleConflict, boundVillageSale, duplicateContractAdvice, matchingEngineeringSlot, guildContractGoal, guildDraft, matchingContractSlot, unboundContractTitle, type ContractGoal} from './guild-contracts.ts';
import {ChatPolicyState} from './chat-policy.ts';
import { isProtectedCatch } from './catch-policy.ts';
import { donationAvailable, donationInventory, donationHint, ordinaryStack } from './donation.ts';
import { JournalClock } from './journal-clock.ts';
import { ProtectionReads } from './protection-reads.ts';
import { parseProtectReply, PROTECTION_CHANNEL } from './agentfriend-protection.ts';
import { CombatSpells, type CombatSpell } from './combat-spells.ts';
import { CombatTacticBook } from './combat-tactics.ts';
import { publishViewerCastCommand } from './viewer-cast.ts';
import { watchAgentFriendFlight } from './agentfriend-flight.ts';
import { trialBodyState, TRIAL_DOWNED_REASON } from './trial-body-state.ts';
import { TrialPeerPoses } from './trial-peer-poses.ts';
import { TacticalMinecraftWorld, COMBAT_TACTIC_TOOL, BATTLEFIELD_CHANNEL } from 'agent-mc-world/tactics';
export const SERVER_QUERY_DECLARATION = serverQueryTool(QIANDENGJI_SERVER_QUERIES);
const isAmbientMaidCaption = (body: unknown) => typeof body === 'string'
  && /^这只[^，。！？?!\r\n]{1,120}倒下了，干得漂亮！$/u.test(body);
function companionMovementHint(index:number,skill:'follow'|'goto_player') {
  return '第 '+(index+1)+' 步未受理。目标是伙伴，'+skill+' 不能按伙伴显示名找玩家。'
    +'让伙伴跟我走用 mc_companions follow，传 companionId 和新 requestId；已提交先查原编号。'
    +'我要去伙伴身边则查 nearby 或 context，核实同世界的当前位置后再 goto。原任务保留。';
}

function isCompanionMode(action:string):boolean {
  return action==='follow'||action==='stay'||action==='sit';
}

const NATIVE_DIALOGUE_MS=120_000;
type MaidWrite = {
  entry: MaidCommand;
  reply?: MaidReply;
  check?: ReturnType<typeof setTimeout>;
  checked?: boolean;
  chatScope?: string;
  chatStartedAt?: number;
  chatOrigin?: {connection:number;owner:string;world:string};
  modeDispatch?: { scope: string; at: number };
  queueScope?: string;
  resolved?: boolean;
  serverDeadline?: boolean;
  pending?: { at:number; deadline:number; sampledAt:string };
  submission?: 'checking_capability' | 'dispatching' | 'sent' | 'queued' | 'not_dispatched' | 'unknown';
  reason?: string;
};
export const SERVER_TOOLS: ReadonlyArray<Omit<ToolDef,'handler'>> = [QIANDENGJI_CAST_TOOL, COMBAT_TACTIC_TOOL, {
    name: 'mc_skills', tags: ['read'],
    description: 'mc_skills {"id":"flight"} 查单项资格。mc_skills {} 查技能与可学项。施放用 mc_cast 的 spell。 A learnable/passive node is not a castable spell. No queries, point spending, preparation or casting are performed. Unknown cost/cooldown/effect remain null. Read mc_query skills.info for the current full definition, mc_combat_tactic for observed combat constraints and Agent-authored combinations, and actual server receipts for effects.',
    parameters: { type: 'object', properties: { id: { type: 'string', pattern: '^[a-z][a-z0-9_:-]{0,63}$' } } },
  }, SERVER_QUERY_DECLARATION, QIANDENGJI_COMPANIONS_TOOL, CO_BUILD_TOOL];
const STATUS_READ='/mycli status --json';
const STATUS_READ_GAP_MS=5000;
type ChatRefresh={boundary:string;timer?:ReturnType<typeof setTimeout>};
type PageRead={view:Viewer;exam?:string;id?:string;abort:AbortController};
const dyes='white orange magenta light_blue yellow lime pink gray light_gray cyan purple blue brown green red black'.split(' ');
const fittings={
  bed:dyes.map(c=>c+'_bed'),
  door:'oak spruce birch jungle acacia dark_oak mangrove cherry bamboo crimson warped'.split(' ').map(w=>w+'_door'),
  window:['glass','glass_pane','tinted_glass',...dyes.flatMap(c=>[c+'_stained_glass',c+'_stained_glass_pane'])],
};
const fixtureName={bed:'完整床',door:'双格门',window:'外窗玻璃'};
// The published minimum peer predates goal adjustment. Older SDKs stay passive.
type GoalPort={
  portalLead?(to:string):{at:readonly number[]}|undefined;
  noteDirectedPeerPlan?:(speakerUuid:string,text:string,at:number)=>boolean;
  notePeerPlan?:(account:string,channel:'party'|'private',text:string,at:number)=>boolean;
  goalAdjustment?:(now:number)=>{phase:string;cue:string;partner?:string;shortfalls?:number}|undefined;
  noteGoalContact?:(account:string)=>void;
  noteGoalShortfall?:(run:string)=>void;
};
function displayQuery(native:ToolOutcome):ToolOutcome{
  const display=native.data&&presentCensus(native.text,native.data);
  return display?{...native,...display}:native;
}

export class QiandengjiEngine extends TacticalMinecraftWorld {
protected selfHealAvailable = false;
  private aidCallout?: {bot: Bot; generation: number; world: string; at: number; state: string};

  /** Only server-authenticated rescue transitions, never boss-bar ticks or player quotes.
   * Intent stays with the host. An alert alone must not move the body or generate speech. */
  private noteRescueCallout(text: string): void {
    const down = /^([A-Za-z0-9_]{1,16}) 已倒地！队友或随行伙伴靠近\d+格并停留\d+秒可自动救起；/u.exec(text);
    const helping = /^\[系统·队友救援\] 正在救援 ([A-Za-z0-9_]{1,16})，保持\d+格内\d+秒即可复活队友。$/u.exec(text);
    const stopped = /^\[队友救援\] 救援已中断、进度归零。/u.test(text);
    if (!down && !helping && !stopped) return;
    const bot = this.bridge?.bot, now = Date.now();
    if (!bot?.username || !this.bridge?.connected || !(bot.health > 0) || this.bodyInhibitReason
      || !this.trialSearch?.inRoom(now)) return;
    const world = readWorldIdentity(bot).key;
    if (!world || (down ?? helping)?.[1]?.toLowerCase() === bot.username.toLowerCase()) return;
    const prev = this.aidCallout;
    const state = down ? 'down' : helping ? 'helping' : 'interrupted';
    if (prev?.bot === bot && prev.generation === this.connectionGeneration && prev.world === world && now >= prev.at
      && now - prev.at < (prev.state === state ? 20_000 : 6_000)) return;
    this.aidCallout = { bot, generation: this.connectionGeneration, world, at: now, state };
    const cue = down ? '队友倒地。先判断近身扶起还是清场，告诉队友需要谁掩护。'
      : helping ? '已开始扶人。守住距离与视线，需要时请队友掩护；进度条不等于已救起。'
      : '救援中断。重新判断能否回圈，或改为清场，提醒队友补位。';
    this.emit('minecraft.event', cue + ' 此刻仍有效且队友在附近时，用 mc_voice 简短说一句战术意图，边打边说，勿重复或打断自救。',
      true, {trigger:'flush', meta:{channel:'system',replyEligibility:'system',trialAid:state, observedAtMs:now}}, 'server-extension');
  }
protected readonly combatSpells: CombatSpells;
protected readonly trialSearch = new TrialSearchState();
  private readonly peerPoses = new TrialPeerPoses((ids, entityIds) => {
    // Older SDKs can still play. Never fall back to inhibiting the observer.
    if ('setViewerPeersDowned' in this && typeof this.setViewerPeersDowned === 'function') {
      if (entityIds) this.setViewerPeersDowned(ids, entityIds);
      else this.setViewerPeersDowned(ids);
    }
  });
  private rescueObserver() {
    const bot = this.bridge?.bot, self = bot?.player?.uuid ?? bot?._client?.uuid;
    if (!bot || !self || this.shuttingDown || !this.bridge?.connected || !this.bridge.connectionState?.ready
      || bot._client?.state !== 'play') return;
    const world = readWorldIdentity(bot).key;
    return world && world !== '*' ? { self, username: bot.username, players: bot.players, entities: bot.entities, world } : undefined;
  }
  private readonly landings = new TravelLandings();
  private coBuild?:CoBuild;
  private readonly housing = new Housing();
  private readonly checks = new ProtectionReads();
  private readonly contractRelease = new ContractRelease();
  private readonly villageOrders = new VillageCommissions();
  private readonly stations = new StationRecovery();
  private readonly stashMaterials = new StashMaterials();
  private readonly repairLookup = new RepairLookup();
  private readonly merchantSupply = new MerchantSupply();
  private readonly merchantLookup = new RepairLookup();

  private merchantOrder(now:number){
    if(!this.merchantSupply)return;
    const view=this.housingViewer();
    const order=view&&this.rpgProgress?.merchantOrder?.(view.ownerUuid,view.worldKey,now);
    if(order&&view&&this.merchantSupply.current(view,order))return {view,order};
  }
  private merchantSlot(scope?:string){
    const list=this.goalTable().list;
    const owners=list.filter(g=>boundVillageSale(g)&&
      (!scope||g.evidenceScope===scope)&&g.status!=='paused'&& !('recheckHold' in g&&g.recheckHold));
    if(owners.length!==1)return;
    const owner=owners[0];
    return {slot:owner.slot,scope:owner.evidenceScope,working:!owner.status||owner.status==='active'||
      list.some(g=>(!g.status||g.status==='active')&&!('recheckHold' in g&&g.recheckHold)&&possibleSaleDraft(g))};
  }
  private merchantPage?:{scope:string;at:number;refreshing?:boolean};
  private refreshSaleOnce(settling=false){
    const owner=this.merchantSlot(),page=this.merchantPage;
    if(!owner?.working||!page||page.scope!==owner.scope||page.refreshing&&!settling)return;
    // One recheck for this observed page, not one per movement receipt.
    // New pages may arm a new recheck. A missing reply never arms a timer.
    page.refreshing=true;
    this.merchantRead('journal',settling);
  }
  private merchantLead(now:number){
    const here=this.merchantOrder(now),bot=this.bridge?.bot;
    if(!here||!bot)return;
    const {view,order}=here;
    const bag=this.bridge?.invSynced===true&&!bot.currentWindow?bot.inventory?.items?.():undefined;
    const known=this.stashMaterials?.stock?.(view,now)??[];
    const advice=this.merchantSupply.advise(view,order,now,bag,known);
    const next=advice.next;
    const stored=next&&next.shortage>0&&next.stored>0?
      this.stashMaterials.retrieval(view,next.item,now,next.shortage):undefined;
    const slot=this.merchantSlot(order.scope)?.slot;
    return {view,order,bot,next,text:(slot?'本人原槽 #'+slot+' · ':'')+advice.text+(stored?' '+stored:'')};
  }
  private merchantContext(now:number,lookup=false){
    const lead=this.merchantLead(now);
    if(!lead?.next||this.shuttingDown)return;
    const {view,order,bot,next}=lead;
    // A blocked attempt may check existing stock. It cannot reserve it, and
    // deliberate pauses or a fresh-proof hold never start a material lookup.
    if(!this.projectGoals(order.scope,now).some(g=>(!g.status||g.status==='active'||lookup&&g.status==='blocked')&&
      !('recheckHold' in g&&g.recheckHold)))return;
    const key=JSON.stringify([view.connection,view.revision,view.ownerUuid,order.scope,order.progress,next.job,next.item,next.need]);
    return {view,scope:order.scope,bot,carried:next.shortage===0,key,item:next.item,need:next.need};
  }
  private merchantAdmission(command:string){
    const quoteIssue=merchantQuoteIssue(command);
    if(quoteIssue)return quoteIssue;
    if(!/^\/mycli\s+(?:village\s+villagers|guild\s+claim|journal\s+submit)\b/iu.test(command))return;
    const now=Date.now(),here=this.merchantOrder(now);
    if(!here)return;
    const hold=this.merchantSupply.command(command,here.view,here.order,now);
    if(hold)return hold+' '+(this.merchantLead(now)?.text??'');
  }

  // No writes or navigation. Join the two halves of the legacy response
  // only when the private journal corroborates its scope. Reuse the bounded
  // survey lane and check the exact connection again before dispatch.
  private merchantRead(query:'journal'|'guild.status',arrival=false){
    const view=this.housingViewer(),bot=this.bridge?.bot;
    if(!bot||!view||!this.surveyReads)return;
    queueMicrotask(()=>{
      const v=this.housingViewer();
      if(!v||v.connection!==view.connection||v.ownerUuid!==view.ownerUuid||v.revision!==view.revision||
        v.worldKey!==view.worldKey||bot!==this.bridge?.bot||this.shuttingDown||bot._client?.state!=='play'||
        !this.canReadAtSpawn(query==='journal'?'mycli journal mine --json':'mycli guild status'))return;
      const order=this.merchantOrder(Date.now())?.order;
      if(query==='guild.status'&&(!order||this.merchantSupply.rosterKnown(v,order,Date.now())))return;
      void this.readSurvey(v,query,arrival).catch(()=>this.diag?.write?.({
        lane:'link',event:'merchant-read-unavailable',msg:'当前职业或进度未核实，不依据旧报价发起交易。'}));
    });
  }
  private merchantFeedback(text:string){
    const view=this.housingViewer(),now=Date.now();
    if(!view||!this.merchantSupply)return;
    const order=this.rpgProgress?.merchantOrder?.(view.ownerUuid,view.worldKey,now);
    const observed=this.merchantSupply.observe(text,view,order,now);
    if(observed==='journal')this.merchantRead('journal');
    if(observed==='quotes'&&!order)this.refreshSaleOnce();
    if((observed==='quotes'||observed==='roster')&&order){
      // All rows of one response are emitted together. A single deferred
      // lookup prevents one server read per crop / villager / line.
      this.prepareMerchantLookup();
    }
  }
  private merchantTimer?:ReturnType<typeof setTimeout>;
  private prepareMerchantLookup(){
    if(this.merchantTimer||this.shuttingDown)return;
    this.merchantTimer=setTimeout(()=>{
      this.merchantTimer=undefined;
      this.repairStock('site','','merchant');
    },180);
    this.merchantTimer.unref();
  }
  private clearMerchant(){
    clearTimeout(this.merchantTimer);this.merchantTimer=undefined;
    this.merchantSupply?.clear();this.merchantLookup?.clear();this.merchantPage=undefined;
  }

  private readonly rationLookup = new RepairLookup();
  private rationTicket?:{at:number; scope:string; key:string; item:string; announced:boolean; unsentAt?:number};
  // Hunger, inventory eligibility and eating all belong to the SDK. This
  // pack only knows how to locate ordinary provisions on the personal pages.
  private rationContext(now:number,mode:'lookup'|'carry'|'review'='lookup'){
    const carry=mode!=='lookup';
    const ticket=this.rationTicket;
    // One short lookup window, a separate read-only handoff view. Reading
    // the latter must never refresh validity, start a lookup or emit events.
    if(!ticket||ticket.announced!==carry||now<ticket.at||this.shuttingDown)return;
    if(mode==='review'){
      if(ticket.unsentAt===undefined||now<ticket.unsentAt||now-ticket.unsentAt>=120_000
        ||!this.stashMaterials.unchangedSince(ticket.unsentAt))return;
    }else if(now-ticket.at>(carry?60_000:20_000))return;
    const view=this.housingViewer(),bot=this.bridge?.bot;
    if(!view||!bot||this.bridge?.invSynced!==true||bot.currentWindow||!(bot.health>0&&bot.food>=0&&bot.food<=17))return;
    const key=JSON.stringify([view.connection,view.revision,view.ownerUuid,view.worldKey,ticket.scope,ticket.item]);
    if(ticket.key!==key||ticket.scope!==this.journeyScope())return;
    const carried=bot.inventory?.items?.().some(s=>s.count>0&&(bot.registry?.foodsByName?.[s.name]?.foodPoints??0)>0
      &&/^(?:bread|baked_potato|cooked_[a-z_]+)$/u.test(s.name));
    if(carried===undefined)return;
    return {key,scope:ticket.scope,item:ticket.item,view,bot,carried};
  }
  private rationCarry(now:number){
    const ctx=this.rationContext(now,'carry');
    if(!ctx||ctx.carried||ctx.bot._client?.state!=='play'||!this.stashMaterials?.hasCandidate(ctx.view,ctx.item,now))return;
    const source=this.stashMaterials.retrieval(ctx.view,ctx.item,now);
    if(source)return '[本人补给] '+ctx.item+' '+source+' 用 mc_command 取个人箱，take 只开实体箱。远程耗魔力，到账后等自动进食。';
  }
  private rationBodyHeld(){
    const bot=this.bridge?.bot;
    return !bot||this.executor?.currentTask||this.bodyInhibitReason||this.combat?.active||
      this.executor?.attacking||bot.usingHeldItem||bot.isSleeping||bot.currentWindow;
  }

  // The SDK reports a meal at <=6 even with zero edible stacks. An empty,
  // non-pending meal is precisely when a verified supply lead is useful.
  private rationProgress(ready:Record<string,unknown>|undefined,now:number){
    // Older supported cores do not expose readiness. Keep their live,
    // 60-second view, without inferring that an emergency meal is pending.
    if(!ready)return this.rationBodyHeld()?undefined:this.rationCarry(now);
    if(ready.commandBusy||ready.windowId!=null||ready.escaping||ready.engaging||
      ready.submerged||ready.routineItem||typeof ready.at!=='number'||!(now>=ready.at&&now-ready.at<5000))return;
    const meal=ready.meal;
    if(meal!==undefined){
      if(!record(meal)||meal.pending!==false||meal.candidates!==0||meal.paused!==0||
        typeof meal.food!=='number'||meal.food>6||meal.food!==this.bridge?.bot?.food)return;
    }else if(!ready.noRoutineFood)return;
    const lead=this.rationCarry(now);
    const ctx=this.rationContext(now,'review');
    if(!ctx||ctx.carried||ctx.bot._client?.state!=='play')return lead;
    if(lead)return '[上次取粮遇忙，未发送、未排队] '+lead;
    // A busy receipt may briefly outlive the checked page, never its slot.
    return '[本人补给] 上次取粮遇忙，未发送、未排队。旧槽不作数，仍缺粮可用 storage.find 重新核对 '+ctx.item+'。';
  }

  private rememberBusyRation(slot:number,now:number){
    const ctx=this.rationContext(now,'carry');
    if(!ctx||ctx.carried||ctx.bot._client?.state!=='play'||!this.stashMaterials.matchesSlot(ctx.view,ctx.item,slot,now))return;
    // Do not save executable commands or extend the window on each refusal.
    const ticket=this.rationTicket!;
    if(ticket.unsentAt!==undefined)return false;
    ticket.unsentAt=now;
    return true;
  }

  private rationLead(now:number){
    const ctx=this.rationContext(now);
    if(!ctx||ctx.carried||!this.stashMaterials?.hasCandidate(ctx.view,ctx.item,now))return;
    const source=this.stashMaterials.retrieval(ctx.view,ctx.item,now);
    if(!source)return;
    this.rationTicket!.announced=true;
    // Preserve the lead in facts. Do not give an executable example while
    // a task owns the body, or replace a checkpoint with a withdrawal.
    if(this.rationBodyHeld())
      return '[本人补给] 个人箱有 '+ctx.item+' 候选，手上正忙。先保命，手空再看最新库存；未取出，别排队或重发取物。';
    return '[本人补给] '+ctx.item+' '+source+' 个人箱用 mc_command，take 只开实体箱。远程取物消耗魔力，箱旁可省。仅取所需，常规食物到账后看自动进食回执，勿重复取或吃。';
  }
  private onNutritionNeed(need:unknown,now=Date.now()){
    if(!record(need)||need.schema!=='agent-mc-nutrition-need/v1'||need.pendingMeal!==false||
      need.availableRoutineUnits!==0||need.routineUnits!==0||typeof need.food!=='number'||need.food>17||
      !Number.isSafeInteger(need.food)||need.food<0||typeof need.atMs!=='number'||!(now>=need.atMs&&now-need.atMs<5000)||
      need.generation!==String(this.connectionGeneration)||need.scope!==this.journeyScope()||!this.rationLookup)return;
    const v=this.housingViewer(),bot=this.bridge?.bot;
    if(!v||!bot||!this.bridge?.invSynced||bot.food!==need.food||bot.currentWindow||bot._client?.state!=='play')return;
    const candidates=['cooked_beef','bread','cooked_porkchop','baked_potato','cooked_cod','cooked_salmon','cooked_chicken','cooked_mutton']
      .filter(id=>(bot.registry?.foodsByName?.[id]?.foodPoints??0)>0);
    const item=candidates.find(id=>this.stashMaterials.hasCandidate(v,id,now))??candidates[0];
    if(!item)return;
    const scope=need.scope,key=JSON.stringify([v.connection,v.revision,v.ownerUuid,v.worldKey,scope,item]);
    if(this.rationTicket?.key===key&&now>=this.rationTicket.at&&now-this.rationTicket.at<60_000)return;
    this.rationTicket={key,item,scope,at:now,announced:false};
    const lead=this.rationLead(now);
    if(lead)return lead;
    queueMicrotask(()=>this.repairStock('site','','ration'));
    return '个人箱可用 storage.find 按普通食物 ID 只读定位。仓库未取不计随身，紧急时可查本服饱食术及魔力。';
  }
  private readonly pendingPurchases = new PendingPurchases();
  private readonly recycleQuotes = new RecycleQuotes();
  private readonly shopLocations = new ShopLocations();
  private readonly trialEquipment = new TrialEquipment();
  private trialGearCue(command=''){
    return this.trialEquipment?.advice(command,this.housingViewer(),this.bridge?.bot?.inventory,()=>this.goalTable().list);
  }
  private housingViewer(){
    const bot=this.bridge?.bot;
    if(!bot || !this.bridge?.connected || !this.bridge.connectionState?.ready)return;
    const {key,revision}=readWorldIdentity(bot);
    const ownerUuid=bot.player?.uuid??bot._client?.uuid;
    const pos=bot.entity?.position;
    if(key && ownerUuid)return {ownerUuid,worldKey:key,revision,connection:this.connectionGeneration,gotoWithin:hasGotoRadius,
      ...(pos?{at:[Math.floor(pos.x),Math.floor(pos.y),Math.floor(pos.z)] as const}:{})};
  }
  private readonly shelterExam = new ShelterExam();
  private readonly shelterFits = new WeakMap<object, ReturnType<typeof inspectShelter>>();
  private shelterFit(key:string) {
    const design=this.blueprints.get(key);
    if(!design)return;
    let fit=this.shelterFits.get(design.blueprint);
    if(!fit){
      fit=inspectShelter(design.blueprint.layers);
      this.shelterFits.set(design.blueprint,fit);
    }
    return fit;
  }
  private shelterGoals(card:Card & {run:string}){
    const view=this.housingViewer();
    if(!view)return [];
    const id=attemptScope(view.worldKey,'exam','shelter_basic',card.run);
    return this.goals().list.filter(g=>g.evidenceScope===id);
  }
  private canSelectShelter(card:Card & {run:string},key:string){
    // An old build cursor is not a receipt for this attempt.
    const started=this.blueprints.binding(key)?.startedAt;
    if(started!=null&&started<card.started)return false;
    return !this.shelterGoals(card).some(g=>g.blueprint && (g.blueprint!==key || g.status==='paused'));
  }
  private shelterCard(){
    const card=this.shelterExam?.current(this.housingViewer());
    if(card?.unfit&&this.blueprints.get(card.unfit.key)?.versionId!==card.unfit.version)card.unfit=undefined;
    const sel=card?.selected;
    if(card&&sel&&(this.blueprints.get(sel.key)?.versionId!==sel.version || (activeShelter(card)
      && (!this.canSelectShelter(card,sel.key) || (sel.source==='goal'&&!this.shelterGoals(card).some(g=>g.slot===sel.slot&&g.blueprint===sel.key)))))) {
      card.selected=undefined;
    }
    return card;
  }
  // Older SDKs do not expose this hook. A catalog hit or an inspect call never opts in.
  protected extensionMaterialProjects():readonly string[]{
    const card=this.shelterCard();
    return activeShelter(card)&&card.selected&&!card.selected.missing.length?[card.selected.key]:[];
  }
  private completedShelter(card:Card & {run:string}){
    if(card.bedRule)return;
    const now=Date.now();
    const sites=this.blueprints.listBindings().filter(s=>s.startedAt!=null&&s.startedAt>=card.started&&s.startedAt<=now
      &&s.totalCells>0&&s.matchedCells===s.totalCells);
    if(sites.length!==1)return;
    const site=sites[0],missing=this.shelterFit(site.key)?.missing;
    if(!missing||this.shelterGoals(card).some(g=>g.status==='paused'||g.blueprint&&g.blueprint!==site.key))return;
    if(this.goals().list.some(g=>g.status==='paused'&&!g.evidenceScope&&
      (g.blueprint===site.key||g.target==='guild.exam.shelter_basic')))return;
    const needs=(['bed','door','window'] as const).filter(k=>card.checks?.[k]===false
      ||card.checks?.[k]!==true&&missing.includes(fixtureName[k]));
    return {site,needs};
  }
  private heldFittings(){
    return new Set(this.bridge?.bot?.inventory?.items?.().filter(i=>i.count>0).map(i=>i.name)??[]);
  }
  protected extensionMaterialAlternatives():readonly (readonly string[])[]{
    const card=this.shelterCard();
    const done=activeShelter(card)?this.completedShelter(card):undefined;
    if(!done?.needs.length)return [];
    const held=this.heldFittings();
    return done.needs.map(k=>[...fittings[k]].sort((a,b)=>Number(held.has(b))-Number(held.has(a))));
  }
  private finishCue(card:Card & {run:string}){
    const done=this.completedShelter(card);
    if(!done)return;
    const {site,needs}=done;
    const correction=card.roomOpen&&card.checks?.bed===true
      ?'服务端认到床，但从床出发房间未闭合或超过225格。扫描边界不是工地，勿在边界造房。先查床是否在屋内；若是自己放在屋外的床，回收移到室内，勿再做床。核对门洞、外墙缺口与入户台阶，复验后再备料。':'';
    const head='小屋安居｜本场'+examDeadline(card.expires)+'。'+JSON.stringify(site.key)+' 旧图已齐 '
      +site.matchedCells+'/'+site.totalCells+' 格，保留现房，不重建，无需为旧图再补木料。'+correction;
    if(!needs.length&&!correction)return head+'在屋内查 guild.exam.status 核对剩余验收项，不重复安装。';
    const held=this.heldFittings();
    const next=needs.map(k=>{
      const item=fittings[k].find(id=>held.has(id));
      return (k==='door'?'外门':fixtureName[k])+(item?'（已有 '+item+'）':'');
    });
    const hint=(this as unknown as {roomLayoutHint?:(key:string)=>string|null}).roomLayoutHint?.(site.key);
    return head+(card.checks?.bed===false?'服务端尚未认到完整床，先核床位。':'')
      +(needs.length?'现场核对'+next.join('、')+'，只补实缺，已有勿重复放。':'')
      +(needs.includes('bed')?'床放室内相邻两格实底上，避开锚点和悬空处。':'')
      +'用 build 补装，勿用 use。'+(hint?'候选位置先勘查。'+hint:'')+' 装后查 guild.exam.status。';
  }
  private shelterCue(card:Card,includeCatalog=false){
    if(!activeShelter(card)||card.bedRule)return examCue(card);
    const finish=this.finishCue(card);
    if(finish)return finish;
    const keys:string[]=[];
    if(!card.selected||card.selected.missing.length){
      for(const {key} of this.blueprints.list().reverse()){
        if(this.canSelectShelter(card,key)&&this.shelterFit(key)?.missing.length===0)keys.push(key);
        if(keys.length===2)break;
      }
    }
    const sites=this.blueprints.listBindings().filter(site=>site.startedAt!=null&&site.startedAt>=card.started
      && (site.cursor>0||site.doneSteps>0||(site.matchedCells??0)>0));
    const started=!!card.placed || sites.length>0;
    // A second qualifying plan can illustrate missing features. It is not an
    // instruction to abandon an in-progress foundation or build over it.
    const cue=examCue(keys.length?{...card,selected:undefined}:card,Date.now(),started?[]:keys);
    const site=sites.length===1?sites[0]:undefined;
    const gap=site?this.shelterFit(site.key)?.missing:undefined;
    const repair=started?'已开工先核现有基底，保留可用部分，改图补缺项，勿叠建。'
      +(site?'本场期间工地 '+JSON.stringify(site.key)+' @['+site.anchor.join(',')+']'+(gap?.length?'，图上待核或缺 '+gap.join('、'):'')+'。':'')
      +(keys.length?'结构参考 '+keys.map(k=>JSON.stringify(k)).join('、')+'。只对照缺项，按现屋补建，查 guild.exam.status 复核。':''):'';
    return [cue,repair,
      '本场有效，旧目标的“已过期”不适用，勿改绑旧场次。',
      includeCatalog&&!keys.length&&!started&&!card.selected?choices('cozy-cabin'):''].filter(Boolean).join('\n');
  }

  protected override async queryServer(args:Record<string,unknown>,signal?:AbortSignal,
    pending?:{stillNeeded:()=>boolean;maxWaitMs:number}):Promise<ToolOutcome>{
    const dispatch:typeof this.queryServer=super.queryServer.bind(this);
    let result=displayQuery(await dispatch(args,signal,pending));
    if(!result.failed&&result.data?.phase==='replied'&&!result.data.reused&&result.data.outcomeUnknown!==true&&
       (args.query==='guild.status'||args.query==='housing.status'||args.query==='journal'&&
        Array.isArray(args.arguments)&&args.arguments[0]==='mine')){
      const light=this.lightingCue?.(Date.now(),true);
      if(light)result={...result,text:light+'\n'+result.text};
    }
    if(result.data?.sent===false&&result.data?.code==='query_arguments'&&args.query==='storage.stash'&&
      Array.isArray(args.arguments)&&args.arguments.length===1&&typeof args.arguments[0]==='string'&&
      /^(?:minecraft:)?[a-z][a-z0-9_]{0,62}$/u.test(args.arguments[0])){
      const item=args.arguments[0].replace(/^minecraft:/u,'');
      return {...result,text:'未发送。storage.stash 只收页码 1–10。按物品查用 mc_query '+
        JSON.stringify({query:'storage.find',arguments:[item]})+'，再读命中页核实全局槽及物品组件。'};
    }
    if(args.query==='journal'&&!result.failed&&result.data?.phase==='replied'&&!result.data.reused){
      const receipt=result.data as {sentAtMs?:number;outcomeUnknown?:boolean;reply?:{data?:Record<string,unknown>}};
      const page=receipt.reply?.data;
      if(receipt.outcomeUnknown===false&&typeof receipt.sentAtMs==='number'&&page?.type==='journal'&&
        page.scope==='self'&&page.filter==='mine'&&typeof page.observedAt==='number'){
        const now=Date.now(),here=this.merchantOrder?.(now);
        if(here&&here.view.ownerUuid===page.subjectUuid)this.merchantSupply.rechecked(here.view,here.order,receipt.sentAtMs,page.observedAt,now);
      }
      const who=this.cooperationIdentity();
      const note=who&&this.cooperationParty?.intent.journalHint(result.data.reply,who.uuid,Date.now());
      if(note)return {...result,text:note+' '+result.text};
    }
    if(args.query==='party.status'&&!result.failed&&result.data?.phase==='replied'){
      const reply=result.data.reply,who=this.cooperationIdentity();
      const recent=who&&this.cooperationParty.recentlyGathered(who.scope,Date.now());
      const line=partyQueryBrief(reply,recent===true);
      if(line)return {...result,text:(result.data.reused?'[复用最近名单] ':'')+line};
      return {...result,text:'队伍回执不完整，不推断队友离队或拒绝；先推进独立事项。'};
    }

    if(args.query==='trial.status' && this.trialSearch?.predatesStart(result.data)){
      return {text:'开场前的缓存回执已失效，服务器已通知开场。勿重发开场或登记进度，待本场状态更新后再查 trial.status。',
        data:{requestId:result.data?.requestId,query:'trial.status',reused:true,stale:true,goal_completed:false}};
    }
    if(!result.failed&&result.data?.phase==='replied'&&['trial.status','trade.shop.list','trade.recycle.list','storage.inventory','storage.stash'].includes(String(args.query))){
      const cue=this.trialGearCue?.();
      if(cue)return {...result,text:cue+'\n'+result.text};
    }
    if(!result.failed&&result.data?.phase==='replied'&&args.query==='guild.status'){
      const ref=this.extensionRouteReference?.();
      if(ref)return {...result,text:'最近同场参考点 '+ref.world+' ['+ref.at.join(',')+']，入口和进度另核。\n'+result.text};
    }
    if(!result.failed&&result.data?.phase==='replied'&&args.query==='housing.status'){
      const viewer=this.housingViewer(),now=Date.now();
      const context=[this.housing.engineering?.homeContext?.(viewer,now),this.housing.brief(viewer,now)].filter(Boolean);
      if(context.length)return {...result,text:[...context,result.text].join('\n')};
    }
    if(result.failed||result.data?.phase!=='replied'||!(args.query==='guild.exam.status'||
      (args.query==='guild.exam.info'&&Array.isArray(args.arguments)&&args.arguments[0]==='shelter_basic')))return result;
    if(args.query==='guild.exam.status'&&this.progressHere()?.cooperation?.()){
      const next=(this as unknown as GoalPort).goalAdjustment?.(Date.now());
      if(next)return {...result,text:next.cue+'\n'+result.text};
    }
    const card=this.shelterCard();
    if(!card)return result;
    this.syncRealm();
    return {...result,text:this.shelterCue(card,true)+'\n'+result.text};
  }

  private roomPreview(key:string,source?:RoomChoice['source'],slot?:number){
    this.syncRealm();
    const d=this.blueprints.get(key);
    if(!d)return;
    const card=this.shelterCard();
    if(card?.bedRule||card?.phase==='filed')return examCue(card);
    const fit=this.shelterFit(key)!;
    if(activeShelter(card)&&fit.missing.length){
      const finish=this.finishCue(card);
      if(finish)return finish;
      if(source&&!card.selected)card.unfit={key,version:d.versionId,missing:fit.missing,source};
      return review(fit)+'\n'+this.shelterCue({...card,selected:undefined});
    }
    const verdict=(activeShelter(card)?'小屋安居｜本场'+examDeadline(card.expires)+'。':'')+review(fit);
    if(source && activeShelter(card)){
      if(!this.canSelectShelter(card,key))return verdict+' 本图与本场目标或旧工地进度冲突，未改变备料选择。';
      card.unfit=undefined;
      card.selected={key,version:d.versionId,missing:fit.missing,source,slot};
      const rows=this.materialReservations();
      const line=rows.length?`已按 ${key} 的备料单预留。`:`已选 ${key}，随身预留量待核实。`;
      const hint=this.stashMaterials.hint(this.housingViewer(),rows);
      return verdict+' '+line+(source==='prep'?'备料不改变目标绑定。':'')+hint;
    }
    return verdict;
  }

  protected override setBlueprint(args:Record<string,unknown>):ToolOutcome{
    const card=this.shelterCard();
    if(!card||card.phase==='ready'||card.phase==='filed'){
      const outcome=super.setBlueprint(args);
      const cue=!card&&(args.prep||args.inspect||args.replace_material)?this.pendingShelterCue():null;
      return cue?{...outcome,text:cue+'\n'+outcome.text}:outcome;
    }
    const label=args.import_template;
    let outcome:ToolOutcome;
    if(record(label)&&label.id===roomId&&card.detail){
      const plan=roomPlan();
      if(!plan||Object.keys(args).length!==1||Object.keys(label).some(k=>!['id','key','name'].includes(k))||
        typeof label.key!=='string'||!label.key.trim()){
        return {text:'[mc_blueprint 失败] 请检查当前目录，仅传 import_template 的 id、新 key 和可选 name。',failed:true};
      }
      this.syncRealm();
      const key=label.key.trim();
      if(this.blueprints.get(key)||this.designInFlight?.key===key||
         [...this.blueprintReadyDrafts.values(),...this.blueprintStreams.values()].some(d=>d.label.key===key)){
        return {text:'[mc_blueprint 失败] 该键已有设计或草稿，请先 inspect。\n'+this.shelterCue({...card,selected:undefined}),failed:true};
      }
      outcome=super.setBlueprint({save:{...plan,key,name:label.name===undefined?plan.name:label.name}});
    }else outcome=super.setBlueprint(args);
    if(outcome.failed)return label&&activeShelter(card)?{...outcome,text:outcome.text+'\n'+this.shelterCue({...card,selected:undefined})}:outcome;
    if(!card.detail||card.bedRule)return {...outcome,text:examCue(card)+'\n'+outcome.text};
    if(record(args.catalog)){
      const tip=choices(typeof args.catalog.query==='string'?args.catalog.query:undefined);
      return {...outcome,text:examCue(card)+'\n'+tip+'\n'+outcome.text};
    }
    const op=Object.values(args)[0];
    if(record(op)&&typeof op.key==='string'&&!args.unload&&!args.design&&!op.append&&!op.job_id){
      const key=op.key.trim();
      const selected=card.selected;
      const sameEdit=selected?.key===key&&(args.replace_material||args.patch);
      const origin=Object.keys(args).length===1?(args.prep&&!op.targets?'prep':args.import_template?'import':
        sameEdit?selected.source:undefined):undefined;
      const fit=this.roomPreview(key,origin,sameEdit?selected.slot:undefined);
      if(fit)return {...outcome,text:'[小屋考题·图纸预检] '+fit+'\n'+outcome.text};
    }
    return outcome;
  }

  // Optional on older SDKs. Only the live owner/world grant supplies a grade.
  protected extensionResidentialGrade(){
    const grade=this.housing?.grade(this.housingViewer());
    return grade?{...grade,margin:2}:undefined;
  }
  private housingDesign(key:string){
    this.syncRealm();
    const d=this.blueprints.get(key);
    return d?{size:d.blueprint.size_xyz,anchor:this.blueprints.binding(key)?.anchor}:undefined;
  }
  private checkHousing(steps:readonly SkillCall[],projectChest?:unknown){
    if(steps.some(s=>s.skill==='use'&&s.at)){
      const issue=this.housing?.engineering?.switchIssue?.(steps,this.housingViewer());
      if(issue)return issue;
    }
    if(this.housing&&steps.some(s=>(s.skill==='use'&&s.item&&s.at)||(s.skill==='harvest'&&s.replant))){
      const trial=this.trialSearch?.facts();
      const inTrial=trial?.fresh&&'participant' in trial&&trial.participant===true&&trial.active===true;
      const bot=this.bridge?.bot;
      if(bot&&!inTrial){
        const viewer=this.housingViewer();
        const issue=this.housing.harvestIssue(steps,viewer,at=>this.checks.harvestChecks(at,viewer))
          ??this.housing.cultivationIssue(steps,viewer,at=>{
            const block=bot.blockAt?.(new Vec3(...at));
            return block&&bot.canSeeBlock?.(block)?block.name:undefined;
          },Date.now(),at=>{
            const sow=this.checks.harvestChecks(at,viewer).sowing;
            return sow?.phase==='replant'?sow.seed:undefined;
          });
        if(issue)return issue;
      }
    }
    if (!steps.some(s=>(s.skill==='build'||s.skill==='level'||s.skill==='excavate'&&(s.built==='remove'||s.storage==='remove'))&&!s.dryRun))return null;
    const viewer=this.housingViewer(), now=Date.now();
    const issue=this.housing.admit(steps,viewer,key=>this.housingDesign(key),now,projectChest);
    const bot=this.bridge?.bot;
    if(!issue&&bot){
      const conflict=this.housing.engineering?.placementConflict?.(steps,viewer,now,
        area=>this.probeCircuit(area),at=>{
          try{
            const cell=bot.blockAt(new Vec3(...at));
            if(cell&&(cell.name==='piston'||cell.name==='sticky_piston')&&bot.canSeeBlock?.(cell)){
              const facing=cell.getProperties()?.facing;
              if(typeof facing==='string')return facing;
            }
          }catch{ /* Only reject visible contradictions. */ }
        })??this.housing.engineering?.outsideSupport?.(steps,viewer,now,at=>{
        try {
          const cell=bot.blockAt(new Vec3(...at));
          return !!cell&&['air','cave_air'].includes(cell.name);
        }catch{return false;}
      });
      if(!conflict)return null;
      const held=viewer&&this.housing.engineering?.parkedBrief?.(viewer,
        (task,run)=>this.projectParked(task,run,viewer.worldKey,now),now);
      return conflict+'本单整体未执行，格位冲突，未撤销承包。'+(held??this.circuitRepair(now)??'只提交有支撑的合法格。');
    }
    const read=issue&&bot&&projectChest===undefined&&this.housing.engineering?.refreshFor(steps,viewer,now);
    if(!read||!bot)return issue;
    this.scheduleEngineeringRead(bot,read);
    return issue+' 已安排一次只读核查，等结果。';
  }
  private scheduleEngineeringRead(bot:Bot,read:{command:string;valid:(view:Viewer|undefined,t:number)=>boolean}){
    // Do not enqueue a delayed construction. The next request needs a fresh private grant.
    void withCommandPacing(bot,undefined,()=>{
      if(!this.shuttingDown&&bot===this.bridge?.bot&&bot._client?.state==='play'&&read.valid(this.housingViewer(),Date.now()))bot.chat(read.command);
    },5000).catch(()=>this.diag.write({lane:'link',event:'engineering-read-unavailable',msg:'No fresh grant. No write or automatic retry.'}));
  }
  private coBuildHere(){
    const bot=this.bridge?.bot;
    if(!bot||!this.bridge?.connected||this.bridge.connectionState?.ready!==true)return;
    const world=readWorldIdentity(bot).key;
    const uuid=bot.player?.uuid??bot._client?.uuid;
    if(!world||!uuid)return;
    const scope=this.realmKey();
    if(!this.coBuild||this.coBuild.scope!==scope||this.coBuild.owner!==uuid||this.coBuild.world!==world){
      this.coBuild=new CoBuild(this.dataDir,scope,world,uuid);
    }
    return this.coBuild;
  }
  private handleCoBuild(args:Record<string,unknown>):ToolOutcome {
    const bot=this.bridge?.bot;
    if(!bot?.entity||!this.coBuildHere())return {failed:true,text:'请在登录完成后核实工地。'};
    this.syncRealm();
    if (args.action==='plan' && typeof args.blueprint==='string') {
      if (args.at!=null && (!Array.isArray(args.at)||args.at.length!==3||!args.at.every(Number.isSafeInteger)))
        return {failed:true,text:'请使用绝对位置 [x,y,z] 核对工地。'};
      const refusal=this.checkHousing([{skill:'build',blueprint:args.blueprint,at:args.at as [number,number,number]|undefined}],args.chest);
      if(refusal)return {failed:true,text:refusal};
    }
    return this.coBuild!.run(args,{
      player:name=>bot.players?.[name]?.uuid,
      design:key=>{
        const design=this.blueprints.get(key);
        return design?{version:design.versionId,anchor:this.blueprints.binding(key)?.anchor??null}:undefined;
      },
      inventory:([x,y,z])=>{
        const rec=this.chestBook().get(String(bot.game?.dimension??'overworld'),{x,y,z});
        if(!rec?.observedAt||rec.partner||rec.slots!==27||!['chest','barrel','trapped_chest'].includes(rec.name??''))return;
        const items:Record<string,number>=Object.create(null);
        for(const stack of rec.items)items[stack.name]=(items[stack.name]??0)+stack.count;
        return {at:rec.observedAt,items};
      },
      survey:key=>this.goalDoneSurvey(key)
    });
  }
  private readonly rpgProgress = new RpgProgress();
  private readonly journalClock = new JournalClock();
  // The base SDK reads these only for suspicious long-distance navigation.
  // Use a scoped card even if its journal entry has already aged out.
  protected extensionRouteIdentifiers():readonly string[] {
    const view=this.housingViewer();
    if(!view)return [];
    const card=this.shelterExam?.current(view);
    const current=this.progressHere()?.routeIdentifiers(this.trialSearch.facts())??[];
    if(card?.run&&(card.phase==='active'||card.phase==='ready'))current.push(card.run);
    return current;
  }
  protected extensionRouteReference(){
    const view=this.housingViewer();
    if(!view||!this.rpgProgress?.routeReference)return;
    return this.rpgProgress.routeReference(this.goalTable().list,view.ownerUuid,view.worldKey);
  }
  private surveyRead?:ReturnType<typeof setTimeout>;
  private readonly surveyReads=new Map<string,{time:number;pending?:Promise<ToolOutcome>}>();
  // Share entry, observed-page, active-goal and long-walk reads. A failed or
  // unanswered read consumes the same budget; it never arms a retry timer.
  private async readSurvey(v:{connection:number;ownerUuid:string;worldKey:string;revision?:number},query:'journal'|'guild.status'|'housing.status',
    arrival=false,stillNeeded?:()=>boolean){
    const now=Date.now(),key=JSON.stringify([v.connection,v.ownerUuid,v.worldKey,query,query==='housing.status'?v.revision:null]);
    const arrivalKey=key+':arrival';
    for(const [k,read] of this.surveyReads)
      if(!read.pending&&now-read.time>=90_000)this.surveyReads.delete(k);
    const previous=this.surveyReads.get(key);
    // The approach can be shorter than the normal status cooldown. Share any
    // in-flight query, but permit one post-arrival read per cooldown window.
    if(previous && (!arrival||previous.pending||this.surveyReads.has(arrivalKey)))return previous.pending;
    if(arrival)this.surveyReads.set(arrivalKey,{time:now});
    const read:{time:number;pending?:Promise<ToolOutcome>}={time:now};
    this.surveyReads.set(key,read);
    try{
      const request={query,arguments:query==='journal'?['mine']:[]};
      read.pending=stillNeeded?this.queryServer(request,undefined,{stillNeeded,maxWaitMs:5000}):this.queryServer(request);
      return await read.pending;
    }finally{read.pending=undefined;}
  }
  // A corroborated, unfinished personal objective permits one bounded read.
  // Recheck the owner, connection and world when the command slot is released.
  private checkLightPlot(){
    const v=this.housingViewer(),bot=this.bridge?.bot;
    if(!v||!bot||!this.surveyReads||!this.rpgProgress?.needsStandingLight)return;
    const stillNeeded=()=>{
      const now=Date.now(),here=this.housingViewer();
      return !this.shuttingDown&&this.bridge?.bot===bot&&bot._client?.state==='play'&&!!here&&
        here.connection===v.connection&&here.revision===v.revision&&here.ownerUuid===v.ownerUuid&&here.worldKey===v.worldKey&&
        this.canReadAtSpawn('mycli housing status')&&!this.housing?.brief?.(v,now)&&
        !this.housing?.engineering?.current?.(v,now)&&this.rpgProgress.needsStandingLight(this.goals().list,v.ownerUuid,v.worldKey,now);
    };
    if(!stillNeeded())return;
    queueMicrotask(()=>{
      if(stillNeeded())void this.readSurvey(v,'housing.status',false,stillNeeded).catch(()=>this.diag?.write?.({
        lane:'link',event:'light-plot-read-unavailable',msg:'点灯地点尚未核实，不推断住宅范围。'}));
    });
  }
  private surveyCandidate(v:{ownerUuid:string;worldKey:string}){
    const goals=this.goalTable().list,now=Date.now();
    const active=this.rpgProgress.activeContractGoal(goals,v.ownerUuid,v.worldKey,now,true);
    if(active)return this.extensionRouteReference()?undefined:active;
    const blocked=this.rpgProgress.blockedSurveyGoal(goals,v.ownerUuid,v.worldKey,now);
    if(blocked&&!blocked.at&&!blocked.portal)return blocked;
  }
  // The server sends the title before the typed status, so the query can
  // resolve early. Only sender-checked feedback may bind a destination.
  private refreshSurveyOnJournal(){
    const bot=this.bridge?.bot, start=this.housingViewer();
    if(!bot||!start||!this.canReadAtSpawn('mycli guild status')||this.surveyRead)return;
    const match=this.surveyCandidate(start);
    if(!match)return;
    this.surveyRead=setTimeout(()=>{
      this.surveyRead=undefined;
      const v=this.housingViewer();
      if(!v||this.shuttingDown||this.bridge?.bot!==bot||bot._client?.state!=='play'||
         v.connection!==start.connection||v.ownerUuid!==start.ownerUuid||v.worldKey!==start.worldKey||
         v.revision!==start.revision||!this.canReadAtSpawn('mycli guild status')||
         JSON.stringify(this.surveyCandidate(v))!==JSON.stringify(match))return;
      void this.readSurvey(v,'guild.status').catch(()=>this.diag.write({
        lane:'link',event:'survey-read-failed',msg:'委托阶段读数未取得，未推定目标位置。'}));
    },1500);
    this.surveyRead.unref();
  }
  // A long single walk can outlast the two-minute evidence lease. One
  // follow-up is earned by substantial displacement, never by polling facts.
  private surveyCheckpoint?:ReturnType<typeof setTimeout>;
  private surveyApproach?:string;
  private surveyArrivalKey(view:{connection:number;revision:number;ownerUuid:string;worldKey:string},
      ref:{scope:string;slot:number;at:readonly number[]}){
    return JSON.stringify([view.connection,view.revision,view.ownerUuid,view.worldKey,ref.scope,ref.slot,ref.at]);
  }
  private terrainCheck?:{key:string;seen:number;at:readonly [number,number,number]};
  private terrainReadPage?:number;
  // A long journey can outlive a journal page. Only actual completed motion
  // may renew it. No timer, fact-read side effect, or retry on a failed read.
  private checkTerrainJournal(){
    const here=this.housingViewer(),bot=this.bridge?.bot,now=Date.now();
    if(!here?.at||!this.surveyReads||this.shuttingDown||bot?._client?.state!=='play'||
       !['minecraft:overworld','minecraft:aincrad'].includes(here.worldKey)||
       !this.canReadAtSpawn('mycli journal mine --json')){this.terrainCheck=undefined;return;}
    const seen=this.rpgProgress?.terrainCheckAt?.(here.ownerUuid,here.worldKey,now);
    if(seen===undefined){this.terrainCheck=undefined;return;}
    const targets=this.goalTable().list.filter(g=>g.status==='active'&&g.target==='contract:tm_hill_walk'&&
      !('recheckHold' in g&&g.recheckHold)&&/^contract:[a-f0-9]{64}$/.test(g.evidenceScope??''));
    if(targets.length!==1){this.terrainCheck=undefined;return;}
    const slot=targets[0]!,key=JSON.stringify([here.ownerUuid,here.worldKey,here.connection,here.revision,slot.slot,slot.evidenceScope]);
    const last=this.terrainCheck;
    if(!last||last.key!==key||last.seen!==seen){
      this.terrainCheck={key,seen,at:here.at};return;
    }
    if(this.terrainReadPage===seen||now-seen<95_000||Math.hypot(last.at[0]-here.at[0],last.at[2]-here.at[2])<32)return;
    this.terrainReadPage=seen;
    void this.readSurvey(here,'journal').catch(()=>this.diag?.write?.({
      lane:'link',event:'terrain-read-failed',msg:'行程已变化，未取得本人委托新状态。'}));
  }
  private checkSurveyArrival(){
    if(!this.surveyApproach)return;
    const here=this.housingViewer(),ref=this.extensionRouteReference();
    if(!here?.at||!ref||this.shuttingDown||this.bridge?.bot?._client?.state!=='play'||
        !this.canReadAtSpawn('mycli guild status')||this.surveyArrivalKey(here,ref)!==this.surveyApproach){
      this.surveyApproach=undefined;
      return;
    }
    if(!(Math.hypot(here.at[0]-ref.at[0],here.at[2]-ref.at[1])<=4))return;
    this.surveyApproach=undefined;
    clearTimeout(this.surveyCheckpoint);
    void this.readSurvey(here,'guild.status',true).catch(()=>this.diag.write({
      lane:'link',event:'survey-arrival-read-failed',msg:'已到参考点附近，未核实是否进入委托结构。'}));
  }
  private markSurveyCheckpoint(){
    this.surveyApproach=undefined;
    clearTimeout(this.surveyCheckpoint);
    const start=this.housingViewer(),ref=this.extensionRouteReference(),bot=this.bridge?.bot;
    if(!start?.at||!ref||!bot||!this.canReadAtSpawn('mycli guild status'))return;
    const [x,,z]=start.at;
    if(Math.hypot(x-ref.at[0],z-ref.at[1])>8)this.surveyApproach=this.surveyArrivalKey(start,ref);
    this.surveyCheckpoint=setTimeout(()=>{
      const here=this.housingViewer(),next=this.extensionRouteReference();
      if(!here?.at||this.shuttingDown||this.bridge?.bot!==bot||bot._client?.state!=='play'||
         start.connection!==here.connection||start.revision!==here.revision||start.worldKey!==here.worldKey||
         start.ownerUuid!==here.ownerUuid||next?.scope!==ref.scope||!this.canReadAtSpawn('mycli guild status')||
         Math.hypot(here.at[0]-x,here.at[2]-z)<48)return;
      void this.readSurvey(here,'guild.status').catch(()=>this.diag.write({
        lane:'link',event:'survey-checkpoint-failed',msg:'远行后进度未核实，不据路程结算。'}));
    },95_000);
    this.surveyCheckpoint.unref();
  }
  private refreshJournalOnEntry(destination?:string){
    if(this.surveyRead||!this.canReadAtSpawn('mycli journal mine --json')&&!this.canReadAtSpawn('mycli guild status'))return;
    const original=this.bridge?.bot,generation=this.connectionGeneration;
    // A respawn can precede the first column. Wait only for the local ready
    // signal. No network request is sent until the new view is authenticated.
    const check=(attempt:number)=>{
      this.surveyRead=undefined;
      const bot=this.bridge?.bot;
      if(this.shuttingDown||generation!==this.connectionGeneration||original&&bot&&original!==bot)return;
      const v=this.housingViewer();
      if(!v||!bot||bot._client?.state!=='play'){
        if(attempt<4)this.surveyRead=setTimeout(()=>check(attempt+1),1500).unref();
        return;
      }
      if(destination&&v.worldKey!==destination)return;
      const goals=this.goalTable().list,now=Date.now();
      if(this.rpgProgress.activeContractGoal(goals,v.ownerUuid,v.worldKey,now,true)||
         this.rpgProgress.blockedSurveyGoal(goals,v.ownerUuid,v.worldKey,now))return this.refreshSurveyOnJournal();
      const active=goals.some(g=>(!g.status||g.status==='active'||checkPortalBlock(g))&&!('recheckHold' in g&&g.recheckHold)&&g.evidenceScope?.startsWith('contract:'));
      if(!this.canReadAtSpawn('mycli journal mine --json')||
         !active&&!this.rpgProgress.blockedEntryRead(goals,v.ownerUuid,v.worldKey,now))return;
      void this.readSurvey(v,'journal').catch(()=>this.diag.write({
        lane:'link',event:'survey-journal-failed',msg:'换界后的在办委托未核实。'}));
    };
    this.surveyRead=setTimeout(()=>check(0),3000).unref();
  }
  private progressHere(){
    const bot=this.bridge?.bot;
    if(!bot||!this.rpgProgress||!this.bridge?.connected)return;
    const world=readWorldIdentity(bot).key;
    this.rpgProgress.bind(world??'');
    return world?this.rpgProgress:undefined;
  }
  // A resume passes the actual stored slot through the synchronous admission
  // hook. New/revised plans (copies) and regular scene projections stay gated.
  private contractResume?:ContractGoal;
  protected override setGoal(...request:Parameters<TacticalMinecraftWorld['setGoal']>):string {
    // The optional refusal observer is call-local and absent on older SDKs.
    const [args,markPackRejection]=request as [Record<string,unknown>,(()=>void)?];
    const edit=args.revise;
    // Reject unsupported roster claims before consulting the world-scoped goal store.
    for(const op of [args.block,edit,args.add]){
      if(!record(op))continue;
      for(const field of [op.reason,op.text]){
        if(typeof field!=='string')continue;
        const issue=this.partyMemberIssue(field);
        if(issue){markPackRejection?.();return '[mc_goal 失败] 未写入。'+issue+' 受阻原因可只写未到场或待核。';}
      }
    }
    // Pausing or retiring an order to switch activities is legitimate.
    // A different task cannot own its evidence, blocker or reopened step.
    for(const op of [args.block,args.reopen,args.milestone]){
      if(!record(op)||typeof op.slot!=='number')continue;
      const slot=this.goalTable().list.find(g=>g.slot===op.slot);
      const mismatch=slot&&foreignGuildEvidence(slot,op===args.milestone?op.judgment:op.reason);
      if(slot&&mismatch){
        markPackRejection?.();
        return '[mc_goal 失败] #'+slot.slot+' v'+(slot.revision??1)+' 属于 '+mismatch.key+'，未更改。'+mismatch.hint;
      }
    }
    for(const change of [args.block,args.pause,args.drop]){
      if(!record(change)||typeof change.slot!=='number'||typeof change.reason!=='string')continue;
      const slot=this.goalTable().list.find(g=>g.slot===change.slot);
      // Personal status lists only active orders. Absence or a depleted bag
      // after handing in the goods cannot establish a failed delivery.
      if(change===args.drop&&Object.keys(args).length===1&&slot?.evidenceScope?.startsWith('village:')&&
        (slot.revision??1)===change.expectedRevision&&
        /(?:status.{0,28}(?:空|无|不在|缺|未列)|在办.{0,12}(?:空|无|没|缺|不在)|(?:未列入|没有|不在|已无).{0,10}(?:在办|名下|列表)|无法交付|材料不足)/iu.test(change.reason)){
        const view=this.housingViewer(),bot=this.bridge?.bot;
        if(view&&bot&&this.villageOrders){
          const now=Date.now();
          this.recheckVillageDelivery(bot,view,[slot]);
          const delivered=this.villageOrders.canReview(slot,view,now);
          if(delivered||this.villageOrders.reviewing(slot,view,Date.now())){
            markPackRejection?.();
            const resume=slot.status==='blocked'?'先用 {"resume":'+slot.slot+'} 再':'';
            return '[mc_goal 失败] #'+slot.slot+' 未撤销。'+(delivered?
              '本人原单已交付，'+resume+'核对步骤，不必再送。奖励另查。':
              '原单详情待核。在办列表为空不能判失败，勿重试，先做别的。');
          }
        }
      }
      const conflict=slot&&wrongVillageSettlement(slot,change.reason);
      if(conflict){markPackRejection?.();return '[mc_goal 失败] #'+change.slot+' 未改动。'+conflict;}
    }
    if(record(edit)&&typeof edit.text==='string'&&typeof edit.slot==='number'){
      const current=this.goalTable().list.find(g=>g.slot===edit.slot);
      if(current?.evidenceScope?.startsWith('village:')&&(current.revision??1)===edit.expectedRevision){
        const next={text:edit.text,target:edit.target===null||typeof edit.target==='string'?edit.target:current.target};
        if(!villagePlanKey(current)||villagePlanKey(next)!==villagePlanKey(current)){
          markPackRejection?.();
          return '[mc_goal 失败] #'+edit.slot+' 未修订：须保留原村民单编号。用 /mycli guild village status 核实，勿让另一单沿用旧进度。';
        }
      }
      if(current&&(current.revision??1)===edit.expectedRevision&&this.rpgProgress?.revisionConflict(current,{
        kind:current.kind,text:edit.text,target:edit.target===null||typeof edit.target==='string'?edit.target:current.target
      })){
        markPackRejection?.();
        if(current.evidenceScope?.startsWith('contract:'))
          return '#'+edit.slot+' 未修订：保留本人委托原 target，标题和路线写入 text。先核对原槽和本人日志，勿重复登记。';
        return '#'+edit.slot+' 未修订：原目标的服务器验收场次不能改成另一类任务。先核对当前目标和任务日志，再保留或撤下旧单，勿重复登记。';
      }
    }
    const op=record(edit)?edit:record(args.add)?args.add:undefined;
    const key=typeof op?.blueprint==='string'?op.blueprint.trim():'';
    const card=key?this.shelterCard():undefined;
    const before=activeShelter(card)?new Map(this.goals().list.map(g=>[g.slot,g.revision??1])):undefined;
    const resuming=typeof args.resume==='number'&&Number.isSafeInteger(args.resume)
      ?this.goalTable().list.find(g=>g.slot===args.resume&&guildContractGoal(g)&&(g.status==='paused'||g.status==='blocked')):undefined;
    const village=typeof args.resume==='number'&&Number.isSafeInteger(args.resume)
      ?this.goalTable().list.find(g=>g.slot===args.resume&&g.status==='blocked'&&g.evidenceScope?.startsWith('village:')):undefined;
    // Only resolve the explicit receipt question. Never rewrite a free-form
    // assertion of payment, normalize unknown parameters or bypass core checks.
    const question=args.milestone;
    if(record(question)&&typeof question.judgment==='string'&&question.judgment.trim().startsWith(creditPrompt)){
      const goal=this.goalTable().list.find(g=>g.slot===question.slot);
      const progress=goal&&this.progressHere();
      const now=Date.now();
      const note=goal&&progress?.creditNote(goal,question.step,question.judgment.trim(),now);
      if(!note){
        markPackRejection?.();
        const hint=goal&&progress?.settlementHint([goal],now);
        return '[mc_goal 失败] 无匹配的本人记账回执或当前步骤不符，未写入。'+(hint??'先核对原单与步骤，勿重交。');
      }
      request[0]={...args,milestone:{...question,judgment:note}};
    }
    const previous=this.contractResume;
    this.contractResume=Object.keys(args).length===1?resuming??village:undefined;
    let receipt:string;
    try{receipt=super.setGoal(...request);}
    finally{this.contractResume=previous;}
    // A site grant may have arrived while this precise goal was paused.
    // Reconcile committed state, never infer a resume from a requested edit.
    const restored=resuming&&this.resumeProjectRead(resuming.slot,Date.now());
    const drafts=!Object.keys(args).length&&this.progressHere()?this.draftAdvice(this.goalTable().list):undefined;
    if(before&&activeShelter(card)){
      const linked=this.shelterGoals(card).find(g=>g.blueprint===key && before.get(g.slot)!==(g.revision??1));
      if(linked)this.roomPreview(key,'goal',linked.slot);
    }
    const reminder=rosterHistoryHint(receipt);
    const slot=record(args.milestone)?args.milestone.slot:args.done??resuming?.slot??village?.slot;
    const current=typeof slot==='number'?this.goalTable().list.find(g=>g.slot===slot):undefined;
    if(current?.evidenceScope?.startsWith('village:')&&this.bridge?.bot){
      const viewer=this.housingViewer();
      if(viewer)this.recheckVillageDelivery(this.bridge.bot,viewer,[current]);
    }
    const stale=current&&this.filedRoomRoute(current);
    const merchant=!Object.keys(args).length||typeof slot==='number'||resuming?this.merchantLead?.(Date.now())?.text:undefined;
    const review=current&&(resuming||current.status==='blocked'||args.done===slot||record(args.milestone))&&guildContractGoal(current)
      ?this.progressHere()?.settlementHint([current],Date.now()):undefined;
    // Existing records can predate admission checks. Correct the premise on a
    // read, including a suspended row, without rewriting its attempt identity.
    const issues=new Map<string,string[]>();
    if(!Object.keys(args).length)for(const g of this.goalTable().list){
      const issue=saleQuotaIssue(g)??trialSaleConflict(g);
      if(issue)issues.set(issue,[...(issues.get(issue)??[]),'#'+g.slot]);
    }
    const invalid=Array.from(issues,([issue,slots])=>slots.join('/')+' '+issue).join('\n');
    const grant=!Object.keys(args).length?this.freshSiteCorrection(Date.now()):undefined;
    if(review&&args.done===slot&&current?.plan.steps.some(s=>s.state==='pending')){
      return [review,'先核原槽当前步骤；done 不能代替 milestone，也不能替代后面的现场检查。',receipt].join('\n');
    }
    return [grant,invalid,merchant,drafts,reminder,stale,receipt,restored,review].filter(Boolean).join('\n');
  }
  protected extensionGoalScope(goal: {kind?:string|null;text:string;target?:string|null}){
    return this.villageOrders?.binding(goal,this.housingViewer(),Date.now())??this.progressHere()?.scope(goal,this.trialSearch.facts());
  }
  protected extensionGoalDropRejection(goal:ContractGoal & {slot?:number}){
    const rpg=this.progressHere();
    const rejection=!rpg&&goal.evidenceScope?.startsWith('contract:')
      ? '当前未连接到委托世界，保留目标至可核实。'
      : rpg?.contractDropRejection(goal)??null;
    return rejection&&goal.slot ? rejection+' 暂缓写 {"pause":'+goal.slot+'}，不要重复撤销。' : rejection;
  }
  protected extensionGoalIdentity(goal:ContractGoal){
    return villagePlanKey(goal)??(guildContractGoal(goal)||guildDraft(goal)?this.progressHere()?.contractPlanKey(goal):undefined);
  }
  private projectParked(task:string,run:string,world:string,now:number){
    const scope=attemptScope(world,'contract',task,run);
    const matching=this.projectGoals(scope,now);
    if(!matching.length)return false;
    if(matching.every(g=>g.status==='paused'))return true;
    if(matching.some(g=>g.status!=='paused'&&g.status!=='blocked')&&
        (!this.housing?.engineering?.stalledCircuit?.(this.housingViewer(),now)||this.awaitingRepair(scope,now)))return false;
    // Reveal new on-site evidence only for this exact attempt, after honoring
    // a deliberate pause. This does not mutate the goal or unlock a check.
    const fault=this.housing?.engineering?.deckFault?.(this.housingViewer(),now);
    if(fault?.task===task&&fault.run===run)return false;
    return this.repairLead(now)?.scope!==scope;
  }
  // A project grant can supersede a report of missing permission. It cannot
  // authorize a particular write, undo a pause, or attest contract progress.
  private freshSiteCorrection(now:number){
    const view=this.housingViewer(),p=view&&this.housing?.engineering?.current?.(view,now);
    if(!p||!view||!Number.isSafeInteger(p.observed)||p.observed>now)return;
    const scope=attemptScope(view.worldKey,'contract',p.task,p.run);
    const held=this.goalTable().list.filter(g=>g.status==='blocked'&&g.evidenceScope===scope&&
      'blockedSince' in g&&typeof g.blockedSince==='number'&&g.blockedSince>0&&p.observed>g.blockedSince&&
      /授权|施工权|地块权|地块许可|工地许可|承包凭证|施工凭证|地块凭证|housing\.status/iu.test(g.blockerReason??''));
    if(!held.length)return;
    return '[凭证更新] '+held.map(g=>'#'+g.slot).join('/')+' '+p.task+' 第'+p.stage+
      '阶段已取得新承包凭证，旧缺授权说法待纠正。仅限承包区逐格核验，住宅与日志另核，不代表验收通过。';
  }
  private projectGoals(scope:string,now:number){
    return this.goalTable().list.filter(goal=>guildContractGoal(goal)&&
      (goal.evidenceScope??this.progressHere()?.contractIdentity(goal,now))===scope);
  }
  private supplyContext(now:number){
    const view=this.housingViewer(),bot=this.bridge?.bot;
    if(!view||!bot||this.shuttingDown||bot.currentWindow||this.bridge?.invSynced!==true)return;
    const input=this.housing?.engineering?.repairSupply?.(view,now);
    if(!input)return;
    const scope=attemptScope(view.worldKey,'contract',input.task,input.run);
    if(!this.projectGoals(scope,now).some(g=>g.status!=='paused'))return;
    const carried=bot.inventory?.items?.().some(i=>i.name===input.item&&i.count>0);
    if(carried===undefined)return;
    const key=JSON.stringify([view.connection,view.revision,view.ownerUuid,scope,input.stage,input.item]);
    return {view,scope,bot,carried,key,item:input.item};
  }
  private awaitingRepair(scope:string,now:number){
    const ctx=this.supplyContext(now);
    return !!ctx&&ctx.scope===scope&&!ctx.carried&&!!this.repairLookup?.inFlight(ctx.key,now)&&
      this.projectGoals(scope,now).some(g=>g.status==='active');
  }
  private repairLead(now:number){
    const ctx=this.supplyContext(now);
    return ctx&&(ctx.carried||this.stashMaterials?.hasCandidate?.(ctx.view,ctx.item,now))?ctx:undefined;
  }
  private resumeProjectRead(slot:number,now:number){
    const ctx=this.supplyContext(now);
    if(!ctx||!this.projectGoals(ctx.scope,now).some(g=>g.slot===slot&&g.status==='active'))return;
    this.repairStock('site');
    return this.circuitRepair(now);
  }
  private repairStock(event:'site'|'receipt'|'help',text='',kind:'repair'|'ration'|'merchant'|'delivery'='repair'){
    const lane=kind==='delivery'?this.deliveryLookup:kind==='merchant'?this.merchantLookup:kind==='repair'?this.repairLookup:this.rationLookup;
    if(!lane||this.shuttingDown||event!=='site'&&!lane.pendingKey())return;
    const context=(at:number)=>kind==='delivery'?this.deliveryContext(at):kind==='merchant'?this.merchantContext(at,true):kind==='repair'?this.supplyContext(at):this.rationContext(at);
    const now=Date.now(),ctx=context(now);
    if(!ctx||ctx.carried||ctx.bot._client?.state!=='play')return;
    const {key,bot}=ctx;
    if(event!=='site'&&key!==lane.pendingKey())return;
    const current=()=>{
      const here=context(Date.now());
      return here&&!here.carried&&here.key===key&&here.bot===bot&&bot._client?.state==='play'?here:undefined;
    };
    const plan=()=>{
      const h=current();
      if(h)return this.stashMaterials.lookup(h.view,h.item,Date.now());
    };
    const report=(event:string,msg:string)=>this.diag?.write?.({lane:'link',event:kind+'-stock-'+event,msg});
    const unavailable=(signal:AbortSignal,phase:'help'|'find'|'page',notSent=false)=>{
      lane.failed(signal,phase,notSent);
      report('unavailable',phase+(notSent?':not-sent':':unconfirmed')+'. No automatic retry or transfer.');
    };
    const ports={
      plan,
      help:(signal:AbortSignal)=>{
        if(!this.canReadAtSpawn(findHelp.slice(1)))return unavailable(signal,'help',true);
        void withCommandPacing(bot,signal,()=>{
          if(!signal.aborted&&current()){bot.chat(findHelp);report('capability','Sent read-only capability check.');}
          else unavailable(signal,'help',true);
        },5000).catch(()=>unavailable(signal,'help'));
      },
      send:(read:SupplyRead,signal:AbortSignal)=>{
        const wire=read.query==='storage.find'?'find minecraft:'+ctx.item+' --json':'list '+read.arguments[0];
        const phase=read.query==='storage.find'?'find':'page';
        const eligible=()=>{
          if(signal.aborted||!lane.inFlight(key,Date.now())||!this.canReadAtSpawn('mycli arena stash '+wire))return false;
          const latest=plan();
          return latest?.query===read.query&&latest.arguments[0]===read.arguments[0];
        };
        // Let the index reply leave the serial query lane before opening a page.
        queueMicrotask(()=>{
          if(!eligible())return unavailable(signal,phase,true);
          report('lookup',read.query);
          const since=Date.now();
          void this.queryServer(read,signal,{stillNeeded:eligible,maxWaitMs:6500}).then(result=>{
            const data=result.data,unsent=data?.sent===false||data?.busy===true;
            const state=unsent?'not-sent':data?.phase==='replied'?'replied':data?.phase==='sent'?'sent':'unconfirmed';
            report('result',phase+':'+state+' '+(Date.now()-since)+'ms'+
              (data?.reason==='LOCAL_COMMAND_TIMEOUT'?' pacing':data?.busy===true?' busy':''));
            if(result.failed||unsent)unavailable(signal,phase,unsent);
          },()=>unavailable(signal,phase));
        });
      },
    };
    if(event==='site')lane.begin(key,now,ports);
    else lane.advance(event==='help'?text:'storage.find',now,ports);
  }
  private filedRoomRoute(goal:ContractGoal & {plan?:{steps:readonly {do:string;state:string}[]}|null}):string|undefined {
    if(!/(?:\bshelter_basic\b|小屋安居)/iu.test(goal.text)&&goal.target!=='guild.exam.shelter_basic')return;
    if(!/(?:实操|考试|交卷|证书|考题|晋[升级])/u.test(goal.text))return;
    const view=this.housingViewer();
    const card=this.shelterExam?.current(view);
    if(!view||card?.phase!=='filed'||!card.run)return;
    const key=attemptScope(view.worldKey,'exam','shelter_basic',card.run);
    if(goal.evidenceScope&&goal.evidenceScope!==key)return;
    const pending=goal.plan?.steps.find(s=>s.state==='pending');
    if(!pending)return;
    if(/guild\s+exam\s+submit|交卷|提交考试/iu.test(pending.do))
      return '小屋证书已入档，不重复交卷。本场判断可据 guild.exam.status 核对，晋级另查 guild.exam.promotion 与实际段位。';
    if(!/床边|床位|回屋|到屋|进屋|放床|屋顶/u.test(pending.do))return;
    return '本服小屋证书已入档，无需重走旧床位。用 revise 更新原槽，保留晋级目标并查 guild.exam.promotion 核对段位。勿把拿证写成晋级。';
  }
  protected extensionPlacementHintAllowed(cell:{x:number;y:number;z:number},material:string):boolean{
    if(!/^(?:minecraft:)?(?:soul_|copper_)?torch$/u.test(material))return true;
    const plot=this.housing?.lightPlot?.(this.housingViewer(),Date.now());
    return !plot||plot.allows([cell.x,cell.y,cell.z]);
  }
  // Never scan blocks from requestFacts. Only sample nearby geometry on a
  // fresh player query, and leave authorization and credit to the server.
  private lightingCue(now:number,query=false){
    if(!this.rpgProgress?.needsStandingLight)return;
    const v=this.housingViewer();
    if(!v||!this.rpgProgress.needsStandingLight(this.goals().list,v.ownerUuid,v.worldKey,now))return;
    if(this.housing?.engineering?.current?.(v,now))return;
    const plot=this.housing?.lightPlot?.(v,now);
    if(!plot)return this.housing?.brief?.(v,now)?undefined:'[点灯] 先查 housing.status 核实可施工范围。已有灯不算新增。';
    if(!v.at||!plot.inside(v.at))return '[点灯] 可回本人住宅地块内找空位，入口和公共道路不放灯。';
    const bot=this.bridge?.bot;
    type Position={x:number;y:number;z:number};
    const candidates=(extensionApi as {standingLightCandidates?:(b:Bot,pos:Position,item:string,allow:(cell:Position)=>boolean)=>Position[]}).standingLightCandidates;
    if(query&&bot&&candidates){
      const [x,y,z]=v.at;
      const found=candidates(bot,{x,y,z},'torch',p=>plot.allows([p.x,p.y,p.z]));
      const slot=found[0];
      if(slot)return '[点灯] 本人地块可见支撑有空位，可试 '+JSON.stringify({skill:'build',material:'torch',
        on:[{at:[slot.x,slot.y-1,slot.z],face:'up'}]})+'。权限和计数以服端为准。';
    }
    return '[点灯] 火把 anchors 填地面上方空格，避开入口、农田和原灯。进度以服端为准。';
  }
  protected extensionElevationAim(now:number){
    const view=this.housingViewer();
    if(view)return this.rpgProgress?.terrainAim?.(this.goals().list,view.ownerUuid,view.worldKey,now);
  }
  protected extensionOtherAssignment(goal:Readonly<ContractGoal>,now:number){
    if(!goal.evidenceScope?.startsWith('contract:'))return;
    const view=this.housingViewer();
    if(view)return this.rpgProgress?.otherAssignment?.(goal,view.ownerUuid,view.worldKey,now);
  }
  protected extensionGoalDeferral(goal:ContractGoal,now:number){
    const village=this.villageOrders?.defer(goal,this.housingViewer(),now);
    if(village)return village;
    const stale=this.filedRoomRoute(goal);
    if(stale)return stale;
    const here=this.merchantOrder?.(now);
    const change=here&&this.merchantSupply.stale(here.view,here.order,goal,now,
      possibleSaleDraft(goal)?this.merchantSlot(here.order.scope)?.slot:undefined);
    if(change)return change;
    if(!guildContractGoal(goal))return;
    const viewer=this.housingViewer();
    if(!viewer)return;
    const hold=this.housing?.engineering?.stalledCircuit?.(viewer,now);
    if(!hold)return;
    const scope=attemptScope(viewer.worldKey,'contract',hold.task,hold.run);
    if(goal.evidenceScope&&goal.evidenceScope!==scope)return;
    if(this.progressHere()?.contractIdentity(goal,now)===scope&&this.repairLead(now)?.scope!==scope&&
      !this.awaitingRepair(scope,now))return hold.reason;
  }
  protected extensionGoalRefresh(goal:ContractGoal & {slot:number;revision?:number;status?:string;recheckHold?:boolean},now:number):
      {key:string;read:()=>Promise<unknown>}|undefined{
    const start=this.housingViewer(),bot=this.bridge?.bot;
    if(!start||!bot||bot._client?.state!=='play'||this.shuttingDown||!this.canReadAtSpawn('mycli journal mine --json'))return;
    const key=this.rpgProgress?.contractRefreshKey(goal,start.ownerUuid,start.worldKey,now);
    if(!key)return;
    const {slot,at,revision=1}=goal;
    let used=false;
    return {key,read:async()=>{
      if(used)return;
      used=true;
      const view=this.housingViewer();
      if(!view||this.shuttingDown||this.bridge?.bot!==bot||bot._client?.state!=='play'||
         view.connection!==start.connection||view.ownerUuid!==start.ownerUuid||view.worldKey!==start.worldKey||
         view.revision!==start.revision||!this.canReadAtSpawn('mycli journal mine --json'))return;
      const current=this.goalTable().list.find(g=>g.slot===slot);
      if(!current||current.at!==at||(current.revision??1)!==revision||
         this.rpgProgress.contractRefreshKey(current,view.ownerUuid,view.worldKey,Date.now())!==key)return;
      return this.readSurvey(view,'journal');
    }};
  }
  private engineeringOwner(goal:ContractGoal,others:readonly (ContractGoal&{slot:number;revision?:number})[]){
    const view=this.housingViewer();
    if(!view)return;
    const engineering=this.housing?.engineering,now=Date.now();
    const grant=engineering?.current?.(view,now);
    const site=grant??engineering?.planningSite?.(view,now);
    if(!site?.outputs.size)return;
    return matchingEngineeringSlot(goal,others,{min:site.plot.min,max:site.plot.max,worldKey:view.worldKey,
      outputs:site.outputs,diagnosticOnly:!grant,scope:attemptScope(view.worldKey,'contract',site.task,site.run)});
  }
  // Include older drafts with prior position checks. Never move their
  // observations, delete their steps or treat them as proof of delivery.
  private draftAdvice(goals:Parameters<typeof duplicateContractAdvice>[0]){
    const existing=duplicateContractAdvice(goals);
    if(existing)return existing;
    if(goals.length<2||!goals.some(g=>g.evidenceScope?.startsWith('contract:')))return;
    for(const draft of goals){
      if(draft.evidenceScope||!draft.plan?.steps.length)continue;
      const owner=this.engineeringOwner(draft,goals);
      if(owner)return '工程原槽 #'+owner.slot+' v'+(owner.revision??1)+'，#'+draft.slot+
        ' 是同场未绑定草稿。保留原验收条件，先核对草稿独有进展，确认重复再撤草稿，不算交付。';
    }
  }
  protected extensionGoalAdmission(goal:ContractGoal,others:readonly (ContractGoal&{slot:number;revision?:number})[]=[],
      slot?:number, reviewExisting?:(owner:{slot:number;revision?:number})=>void){
    if(goal===this.contractResume&&this.villageOrders?.canReview(goal,this.housingViewer(),Date.now()))return null;
    const conflict=saleQuotaIssue(goal)??trialSaleConflict(goal)??villageReferenceIssue(goal)??this.villageOrders?.dispatchIssue(goal,this.housingViewer(),Date.now());
    if(conflict)return conflict;
    const owner=matchingContractSlot(goal,others)??this.engineeringOwner(goal,others);
    if(owner){
      // Only point to an existing row on this board. Recognition cannot
      // establish ownership, transfer judgments, or mark the order done.
      reviewExisting?.(owner);
      return '该委托已有原槽 #'+owner.slot+' v'+(owner.revision??1)+
        (slot!=null?'。先读原槽核实在办阶段，确需调整只 revise 原槽，保留其核验条件。':'，请核对后 revise，勿重复 add。');
    }
    if(!guildContractGoal(goal)&&!guildDraft(goal)&&!unboundContractTitle(goal))return null;
    const progress=this.progressHere();
    const now=Date.now();
    if(goal===this.contractResume&&progress?.canReconcileReceipt(goal,now))return null;
    return progress?progress.contractAdmission(goal,now,others):'未连接到原世界，无法核实本人在办委托。';
  }
  protected extensionGoalRejection(goal:ContractGoal,action:'milestone'|'done',milestone?:string,evidenceScope?:string,checkpoint?:GoalCheckpoint){
    const conflict=saleQuotaIssue(goal)??trialSaleConflict(goal,evidenceScope)??villageReferenceIssue(goal);
    if(conflict)return conflict;
    const now=Date.now();
    const delivery=this.villageOrders?.deliveryRejection(goal,this.housingViewer(),now,action,
      [milestone,checkpoint?.do,checkpoint?.judgment,checkpoint?.claim].filter(Boolean).join(' '));
    if(delivery!==undefined)return delivery;
    const progress=this.progressHere();
    if(!goal.evidenceScope){
      const peers=this.goalTable().list;
      const owner=matchingContractSlot(goal,peers)??this.engineeringOwner(goal,peers);
      if(owner)return '该草稿未绑定，不能确认进度或交付。核对原槽 #'+owner.slot+' v'+(owner.revision??1)+'。';
    }
    if(!progress&&(guildContractGoal(goal)||guildDraft(goal)))return '未连接到原世界，无法核实本人委托交付。';
    const trial=progress?this.trialSearch.facts(now):new TrialSearchState().facts(now);
    return this.rpgProgress?.rejection(goal,action,trial,milestone,evidenceScope,now,checkpoint)??null;
  }
  private adventureGatherings?: AdventureGatherings;
  private readonly guildEvidence = new GuildEvidence();
  protected override extensionMemoryConflict(args: Record<string,unknown>) {
    return this.guildEvidence?.conflict(args) ?? housingLessonIssue(args) ??
      this.housing?.engineering?.homeConflict?.(args,this.housingViewer(),Date.now()) ?? null;
  }
  protected readonly occupiedSites = new OccupiedSiteTracker();
protected readonly observedCommands = new ObservedCommandCatalog();
protected readonly nativeRpg = new NativeRpgState();
protected readonly chatPolicy = new ChatPolicyState();
protected readonly maids = new MaidState();
protected maidPort: MaidPort | null = null;
  private companionBagRead?:{bot:Bot;port:MaidPort;scope:string;started:number;reply?:MaidReply};
/** Submission records for this connection; read the server for the actual effect. */
protected readonly maidWrites = new Map<string, MaidWrite>();
protected releaseMaidIdentity: (()=>void) | null = null;
  private voiceBindings?: PositionVoiceBindings;
  private readonly numenPrivate = new NumenPrivateReplies();
  private privateAudience(bot:Bot){
    return {uuid:bot.player?.uuid??bot._client?.uuid,account:bot.username,players:bot.players};
  }
  private observePrivate(packet:{channel?:unknown;data?:unknown},bot:Bot){
    if(!this.bridge?.connected||this.bridge.connectionState?.ready!==true||bot._client?.state!=='play')return false;
    const msg=this.numenPrivate.receive(packet,this.privateAudience(bot));
    if(!msg)return false;
    if(/取消|别跟|不用|算了|自己去|不去了|改天|别来|结束|cancel|never mind|stop following/iu.test(msg.text))
      this.numenNearby?.retract?.(msg.uuid,msg.at);
    this.noteDirectChatAddress(msg.account,'private',msg.at);
    if(bot.players?.[msg.account]?.uuid?.toLowerCase()===msg.uuid)
      (this as unknown as GoalPort).notePeerPlan?.(msg.account,'private',msg.text,msg.at);
    this.emit('minecraft.chat','[MC 私聊] '+msg.account+'（'+msg.display+'）: '+msg.text,true,{
      trigger:'debounce',meta:{channel:'private',chatChannel:'private',address:'self',replyEligibility:'eligible',
        uname:msg.account,replyTo:msg.account,senderDisplayName:msg.display,senderKind:'npc',
        speakerId:'numen:'+msg.uuid,source:'server-companion',observedAt:msg.sentAt,untrusted:true,
        chatBody:msg.text,messageId:msg.messageId,connectionGeneration:this.connectionGeneration,
        routingExpiresAt:msg.at+120_000,chatScope:'recipient-only',chatRoutingSource:'server-private-relay',privateIdentitySource:msg.legacy?'online-uuid':'profile'}
    },'numen:'+msg.uuid);
    return true;
  }
  private readonly numenNearby = new NumenNearbyJoin(() => {
    const bot = this.bridge?.bot;
    if (this.shuttingDown || !bot || !this.bridge?.connected || this.bridge.connectionState?.ready !== true
      || bot._client?.state !== 'play' || !bot.entity?.position) return null;
    const world = readWorldIdentity(bot);
    const recipientUuid = bot.player?.uuid ?? bot._client?.uuid;
    if (!world.key || world.key === '*' || !recipientUuid) return null;
    return { generation: this.connectionGeneration, revision: world.revision, recipientUuid,
      worldKey: world.key, worldUuid: world.uuid, position: bot.entity.position };
  });
  private markCompanionReply(name:string|undefined) {
    // Older published SDKs have no targeted reply slot. Never broaden that to
    // a public-chat grant for arbitrary speakers on those hosts.
    if ('noteNamedReplyOpportunity' in this && typeof this.noteNamedReplyOpportunity==='function')
      this.noteNamedReplyOpportunity(name);
  }
  protected extensionHasVoiceCaption(bot:Bot,speaker:string,channel:string,capturedAt:number):boolean {
    return this.voiceBindings?.hasCaption(bot,speaker,channel,capturedAt)??false;
  }
  protected extensionPositionVoiceSpeaker(bot: Bot, channelUuid: string): string | undefined {
    return this.voiceBindings?.resolve(bot,channelUuid);
  }
  protected extensionPositionVoiceIdentity(bot: Bot, uuid: string): {name:string} | null | undefined {
    return this.voiceBindings?.identity(bot,uuid,speaker => this.maids.identity(speaker)?.name);
  }
  private lastSelfOnlyHint?: { generation: number; revision: number; at: number };
  private lastNearbyRelay?: { text: string; worldRevision: number; connectionGeneration: number; at: number };
  constructor(options: MinecraftWorldOptions) { const tactics = new CombatSpells(new CombatTacticBook(options.dataDir ? join(options.dataDir,'minecraft-combat-tactics.json') : null)); super(options, tactics); this.combatSpells = tactics; }
  protected override battlefieldChannel() { return BATTLEFIELD_CHANNEL; }
  protected override isExtensionNpcPlayer(username: string): boolean {
    // Qiandengji stationary village NPCs use plain CJK names (e.g. 诺蕾 / 珂萝 / 杉影 / 麦岚) while real players use ASCII/ag_ accounts.
    return /[^\x21-\x7e]/.test(username);
  }
  protected override extensionInventoryArrival(command: string) {
    return stashTakeArrival(command)??(/\sstore\s/iu.test(command)?selectedStoreMatch(command,this.housingViewer()):undefined);
  }
  // Older SDKs lack both the material ledger and dispatch hooks.
  private materialReservations() {
    return 'reservedGoalMaterials' in this && typeof this.reservedGoalMaterials === 'function'
      ? this.reservedGoalMaterials() : [];
  }
  private duplicateRoomSubmission(command: string) {
    if(!/^\/mycli\s+guild\s+exam\s+submit(?:\s+--(?:verbose|json))*$/iu.test(command.trim()))return null;
    const card=this.shelterExam?.current(this.housingViewer());
    if(card?.phase!=='filed'||!card.run)return null;
    return '未再交卷。小屋证书已入档；如已换场，先查 guild.exam.status。晋级另查 guild.exam.promotion。';
  }
  private checkStore(command: string) {
    return storeAdmission(command, () => {
      const rows=this.materialReservations();
      const view=this.housingViewer(),bot=this.bridge?.bot;
      const tools=this.housing?.engineering?.repairKit?.(view)??[];
      if(!view||!bot||!tools.length||this.housing.engineering.parkedBrief(view,
        (task,run)=>this.projectParked(task,run,view.worldKey,Date.now())))return rows;
      // A possible replacement control is not another missing component.
      // Protect one only while physically carried during this exact repair.
      const extra=tools.flatMap(item=>{
        const carried=bot.inventory?.items?.().reduce((n,i)=>n+(i.name===item?i.count:0),0);
        return carried&&!rows.some((r:{item:string;reserved:number})=>r.item===item&&r.reserved>0)?[{item,required:1,reserved:1,carried}]:[];
      });
      return [...rows,...extra];
    },this.bridge?.bot,()=> 'reviewBulkTransfer' in this && typeof this.reviewBulkTransfer==='function'
      ? this.reviewBulkTransfer() : []);
  }
  private readonly trialRetry=new TrialRetry();
  private retryTargets(){
    return this.goalTable().list.filter(g=>g.target==='trial_tower'&&g.status!=='paused'&&Number.isSafeInteger(g.at)
      &&!/(?:单人|单刷|独自|独闯|守约协作)/u.test(g.text));
  }
  private retryNeed(now:number){
    if(!this.trialRetry)return;
    const scope=this.cooperationIdentity()?.scope;
    const retry=scope&&this.trialRetry?.current(scope,now,this.cooperationParty?.preview(scope,now));
    if(!retry)return;
    const slots=this.retryTargets().filter(g=>retry.goals.includes(g.at)).map(g=>g.slot);
    if(slots.length||retry.count>=2)return {...retry,slots,practice:true as const,stale:false,companionWitness:undefined};
  }
  private readonly cooperationParty=new Cooperation();
  private partyCheckAt=-Infinity;
  private platformRead?:{scope:string;at:number};
  private assemblyCue?:{scope:string;at:number;text:string};
  private partySignal?:{scope:string;at:number;destination:string};
  private locateTrip?:{scope:string;at:number;until?:number;target:string;bot:Bot|undefined;generation:number};
  private metPeer?:{bot:Bot;generation:number;at:number;name:string;world:string};
  // A late roster may only corroborate a recent, already authenticated party
  // line. Never infer a task, a destination or permission from the text.
  private pendingPeers?:Map<string,{name:string;id:string;scope:string;at:number;body:string}>;
  private partyHelp(name:string,id:string,scope:string,body:string,at:number,now:number){
    if(now<at||now-at>30_000||this.bridge?.bot?.players?.[name]?.uuid!==id||
       !this.cooperationParty.joined(scope,now,name,id))return;
    // The core samples inventory, checks real landmarks and schedules a
    // confirmed meeting. Do not emit a second synthetic "go prepare" event.
    (this as unknown as GoalPort).notePeerPlan?.(name,'party',body,at);
  }
  private gatherDestination(command:string){
    const m=/^\/mycli\s+social\s+party\s+(?:gather|rally)(?:\s+(arena|here))?(?:\s+--json)?$/iu.exec(command.trim());
    return m?(m[1]?.toLowerCase()??'here'):undefined;
  }
  // One paired read on a new roster or rejected start. No timer, travel,
  // message, invite or confirmation. Replies below still require server proof.
  private readPlatformOnce(){
    const bot=this.bridge?.bot;
    if(!bot||bot._client?.state!=='play'||!this.bridge?.connected||this.shuttingDown||
       this.bridge.connectionState?.ready!==true||!this.canReadAtSpawn('mycli arena status --json'))return;
    const who=this.cooperationIdentity(),now=Date.now();
    if(!who)return;
    const t=this.cooperationParty.platformAt(who.scope);
    if(t!=null&&now>=t&&now-t<5000||this.platformRead?.scope===who.scope&&now-this.platformRead.at<6000)return;
    this.platformRead={scope:who.scope,at:now};
    void this.queryServer({query:'trial.status',arguments:[]}).catch(()=>{
      this.diag.write({lane:'link',event:'party-platform-read-unavailable',msg:'Awaiting current trial eligibility'});
    });
  }
  private examCheckAt=-Infinity;
  private cooperationIdentity(sampleOnly=false){
    const bot=this.bridge?.bot,uuid=bot?.player?.uuid??bot?._client?.uuid;
    const identity=bot&&readWorldIdentity(bot),world=identity?.key;
    if(!bot?.username||!world||world==='*'||!uuid||!this.bridge?.connected)return;
    const owner=JSON.stringify([this.realmKey(),uuid,world,identity.uuid]);
    const scope=JSON.stringify([this.connectionGeneration,owner,this.rpgProgress?.cooperation()?.attempt]);
    if(!sampleOnly)this.cooperationParty?.bind(scope,this.dataDir,owner);
    return {name:bot.username,uuid,world,worldUuid:identity.uuid,scope};
  }
  protected extensionGoalRequirement(now:number){
    const progress=this.progressHere(),exam=progress?.cooperation(now),retry=exam?undefined:this.retryNeed?.(now);
    const who=this.cooperationIdentity();
    const bot=this.bridge?.bot;
    if(!bot||!who)return;
    const goals=this.goalTable().list;
    const team=this.cooperationParty?.intent.need(goals,now);
    if(team?.companion&&!this.cooperationParty.waiting(who.scope,now)&&
        this.cooperationParty.players(who.scope,now,Object.values(bot.players??{}).map(p=>p.uuid))<2)return;
    // Recover the planning slot after a goal rename. Do not feed this
    // projection into trial admission or use it to infer attendance.
    const plan=!team?.slots.length?progress?.pendingPartyPlan?.(goals,now):undefined;
    const contract=plan??team??exam??retry;
    if(!contract||!plan&&!team&&(exam?.stale||exam?.companionWitness===true))return;
    const trial=this.trialSearch.facts(now);
    const busy=trial.fresh&&'participant' in trial&&trial.participant===true&&trial.active===true;
    const slots=plan?.slots??team?.slots??retry?.slots??goals.filter(g=>g.target==='guild.exam.cooperation_basic'||/守约协作|组队通关|party_clear/u.test(g.text)).map(g=>g.slot);
    const online=Object.values(bot.players??{}).map(p=>p.uuid);
    const confirmed=this.cooperationParty.players(who.scope,now,online);
    // An online roster does not attest the same player's presence on the
    // platform. Keep the real head count, while deferring the entry step.
    // An absent or expired roster is not evidence that we need a new partner.
    const at=this.cooperationParty.rosterAt(who.scope);
    const verifyRoster=!!(team||plan)&&(at==null||now<at||now-at>60_000);
    const check=confirmed>=2&&!busy;
    const since=plan?.since??team?.since??0;
    const participationReady=busy?undefined:check&&this.cooperationParty.assembled(who.scope,now,online,since);
    const meeting=check&&!participationReady?this.cooperationParty.assemblyHint(who.scope,now,online,since)
      ??'先核实 trial.status 与正式队伍名单，集结通知和准备标记都不算到场。':undefined;
    return {attempt:contract.attempt,expiresAt:contract.expiresAt,required:2,confirmed,slots,busy,participationReady,
      waitingUntil:this.cooperationParty.waitingUntil(who.scope,now),
      ...(plan?.recheckOnly||verifyRoster?{recheckOnly:true as const}:{}),
      label:plan?.label??team?.label??(retry?'单人试炼第'+retry.floor+'层战败，'+(retry.count>=2?'同难度已败 '+retry.count+' 场，先换难度、补齐缺装或组队':'换策略试试组队（非考证）'):exam?.companionWitness===false?'守约协作·玩家路线（伙伴另核参战）':'守约协作·已核在线队员（含自己）'),
      invite:'如未约过，先用 mc_chat {"to":"{account}","proactive":true,"text":"要一起试炼吗？"} 私聊一次，别在附近喊。愿意再 /mycli social party invite {account}，查 mc_query party.status',
      verify:plan?.recheckOnly?'修订委托或开场前查 mc_query journal ["mine"] 复核本人场次，保留约定。':
        verifyRoster?'队伍名单待核，先查 mc_query {"query":"party.status"}，未核前不另邀人。':
        meeting?meeting+' 若队友忙，先看能否帮对方推进目标，不催约。':team||plan?'查 trial.status 核对同一名队友可入场，伙伴同行不算玩家。清层后查 journal mine 核实委托进度。':
        retry?'核对集合平台名单再挑战。改目标不会取消已发的邀请。':'约好同到集合平台，开场前查 trial.status 核对入场名单，须同层存活。结算查 guild.exam.status，组队不等于拿证。'};
  }
  private readPartyOnce(){
    const bot=this.bridge?.bot,who=this.cooperationIdentity(),now=Date.now();
    if(!bot||!who||this.shuttingDown||now-this.partyCheckAt<15_000||
      now-(this.cooperationParty.rosterAt(who.scope)??-Infinity)<5_000||
      !this.canReadAtSpawn('mycli social party status --json'))return;
    this.partyCheckAt=now;
    void withCommandPacing(bot,undefined,()=>{
      if(this.shuttingDown||bot!==this.bridge?.bot||this.cooperationIdentity()?.scope!==who.scope
        ||bot._client?.state!=='play'||!(this.progressHere()?.cooperation()||this.retryNeed(Date.now())||
          this.pendingPeers&&Array.from(this.pendingPeers.values()).some(p=>p.scope===who.scope&&Date.now()-p.at<=30_000)||
          this.cooperationParty.waiting(who.scope,Date.now())||this.cooperationParty.intent.need(this.goalTable().list,Date.now())))return;
      bot.chat('/mycli social party status --json');
    },5000).catch(()=>{this.diag.write({lane:'link',event:'party-read-unavailable',msg:'No party observation'});});
  }
  protected extensionCommandSubmitted(command:string){
    command=partyGuardKey(command);
    if(/^\/mycli\s+(?:goto\b|locate\s+tp\b|guild\s+hall\b)/iu.test(command))
      this.landings?.submitted?.(command,this.housingViewer?.());
    if(/^\/mycli\s+locate\s+list$/iu.test(command.trim())){
      const who=this.cooperationIdentity();
      if(who)this.locateRead={scope:who.scope,at:Date.now(),accounts:new Map()};
    }
    if(locateTarget(command)){
      const who=this.cooperationIdentity();
      if(who)this.locateTrip={scope:who.scope,at:Date.now(),target:locateTarget(command)!,
        bot:this.bridge?.bot??undefined,generation:this.connectionGeneration};
    }
    const destination=this.gatherDestination(command);
    if(destination){
      const who=this.cooperationIdentity();
      if(who)this.partySignal={scope:who.scope,at:Date.now(),destination};
    }
    if(/\srecycle\s/iu.test(command))this.recycleQuotes?.submitted(command,this.housingViewer());
    if(/\s(?:recycle|stash|储物)\s/iu.test(command))this.trialEquipment?.submitted(command,this.housingViewer());
    if(command==='/mycli world shops'||/^\/mycli\s+trade(?:\s|$)/iu.test(command))
      this.shopLocations?.submitted(command,this.housingViewer());
    if (isShopOrder(command)) this.pendingPurchases?.submitted(command,this.housingViewer());
    this.contractRelease?.submitted(command, this.housingViewer());
    this.villageOrders?.submitted(command,this.housingViewer());
    if(/^\/mycli\s+protect\s/iu.test(command))this.checks?.submitted?.(command,this.housingViewer?.());
    if(/^\/mycli\s+(?:guild\s+(?:accept|abandon|claim|submit|cancel)|housing\s+(?!status\b))/iu.test(command))this.checks?.clear();
    this.housing?.engineering?.submitted(command,Date.now(),this.housingViewer?.());
    const invited=invitationTarget(command);
    if(invited){
      const who=this.cooperationIdentity();
      if(who&&who.name.toLowerCase()!==invited.toLowerCase())this.cooperationParty.submitted(who.scope,invited,Date.now());
      (this as unknown as GoalPort).noteGoalContact?.(invited);
    }
    if(/^\/mycli\s+(?:(?:social|guild)\s+party\s+(?:leave|disband|kick|accept)|arena\s+difficulty)\b/iu.test(command))
      this.cooperationParty?.reset();
  }
  private cooperationRecheck?:ReturnType<typeof setTimeout>;
  protected extensionGoalRecheckAfter(delayMs:number){
    const scope=this.cooperationIdentity()?.scope;
    if(!scope||!(this.progressHere()?.cooperation()||this.retryNeed?.(Date.now())||
      this.cooperationParty?.intent.need(this.goalTable().list,Date.now())))return;
    clearTimeout(this.cooperationRecheck);
    // One status read, no polling and never an automatic invitation.
    this.cooperationRecheck=setTimeout(()=>{
      this.cooperationRecheck=undefined;
      if(this.shuttingDown||this.cooperationIdentity()?.scope!==scope)return;
      if(this.progressHere()?.cooperation())this.refreshCooperation();
      else if(this.retryNeed?.(Date.now())||this.cooperationParty?.intent.need(this.goalTable().list,Date.now()))this.readPartyOnce();
    },delayMs);
    this.cooperationRecheck.unref();
  }
  private refreshCooperation(){
    const now=Date.now();
    if(this.shuttingDown||now-this.examCheckAt<30_000||!this.canReadAtSpawn('mycli guild exam status --json'))return;
    this.examCheckAt=now;
    void this.queryServer({query:'guild.exam.status',arguments:[]}).catch(()=>{
      this.diag.write({lane:'link',event:'cooperation-status-unavailable',msg:'Unable to recheck exam'});
    });
  }
  private locateRead?:{scope:string;at:number;accounts:Map<string,string>};
  // The unstructured locate list streams one MC_PLAYER row per online player.
  // Reuse only validated rows from the same short read; no assumption that a
  // missing account is offline and no synthetic list-complete receipt.
  private noteLocationRow(text:string){
    const read=this.locateRead;
    if(!read||Date.now()<read.at||Date.now()-read.at>3500||read.accounts.size>=16)return;
    const m=/^MC_PLAYER name=([A-Za-z0-9_]{1,16}) dimension=([^ ]+) x=-?\d+ y=-?\d+ z=-?\d+ uuid=([a-f0-9-]{36})(?: |$)/iu.exec(text);
    if(!m||!this.bridge?.bot?.players?.[m[1]]?.uuid||this.bridge.bot.players[m[1]].uuid.toLowerCase()!==m[3].toLowerCase())return;
    if(this.cooperationIdentity()?.scope===read.scope)read.accounts.set(m[1],m[3].toLowerCase());
  }
  private rosterGuard(command:string){
    command=partyGuardKey(command);
    const invalid=this.companionCommandIssue(command)??invitationAddressIssue(command,this.bridge?.bot?.username);
    if(invalid)return invalid;
    const invite=invitationTarget(command);
    const removal=/^\/mycli\s+(?:social|guild)\s+party\s+(kick|disband)(?:\s+([A-Za-z0-9_]{1,16}))?(?:\s+--json)?$/iu.exec(command.trim());
    const locate=/^\/mycli\s+locate\s+list$/iu.test(command.trim());
    const arena=this.gatherDestination?.(command)==='arena';
    if(!invite&&!removal&&!arena&&!locate)return null;
    const who=this.cooperationIdentity?.(),now=Date.now();
    if(!who)return null;
    const roster=this.cooperationParty;
    const accountId=(name:string)=>Object.entries(this.bridge?.bot?.players??{})
      .find(([key])=>key.toLowerCase()===name.toLowerCase())?.[1]?.uuid;
    if(invite&&roster?.joined?.(who.scope,now,invite,accountId(invite)))
      return '未重邀。'+invite+' 已在本人队伍中；尚未同台不等于拒绝。保留队伍，协商后集合或先做独立事项。';
    if(roster?.recentlyGathered?.(who.scope,now)){
      if(arena)return '未重发。刚发过试炼集结，给队友时间回应，先推进独立事项。';
      if(removal&&(!removal[2]||removal[1].toLowerCase()==='disband'||roster.joined(who.scope,now,removal[2],accountId(removal[2]))))
        return '未拆队。刚发过集结，远处或未就绪不等于拒绝。先做独立事项，等回应后再决定。';
    }
    const last=this.locateRead;
    if(locate&&last?.scope===who.scope&&now>=last.at&&now-last.at<10_000){
      const names=Array.from(last.accounts).filter(([name,id])=>this.bridge?.bot?.players?.[name]?.uuid?.toLowerCase()===id)
        .map(([name])=>name);
      return '未重复查询。'+(names.length?'刚才收到的账号（非完整名单）：'+names.join('、')+'。':'刚已查过，回执可能分行到达。')+
        '坐标变化不是队伍变化。要核对同队用 mc_query {"query":"party.status"}，无需跟踪队友坐标。';
    }
    return null;
  }
  private cooperationGate(command:string){
    const rosterIssue=this.rosterGuard ? this.rosterGuard(command) : invitationAddressIssue(command,this.bridge?.bot?.username);
    if(rosterIssue)return rosterIssue;
    const target=locateTarget(command);
    if(target){
      if(target.toLowerCase()===this.bridge?.bot?.username?.toLowerCase())
        return '未传送。locate tp 只把本人送到指定玩家身边，不能传自己或把队友拉来。已约试炼应由各自前往集合平台，队长可集结一次。';
      const last=this.locateTrip,now=Date.now();
      if(last?.until&&now>=last.at&&now<last.until&&last.scope===this.cooperationIdentity()?.scope)
        return '未传送。队友传送冷却约剩 '+Math.ceil((last.until-now)/1000)+' 秒，换名字也不重发。它只移动本人，集结应由队友自己到场。';
    }
    const met=this.metPeer;
    const body=met?.bot.entity as (Bot['entity'] & {isInWater?:boolean;isInLava?:boolean})|undefined;
    if(met&&body&&met.bot===this.bridge?.bot&&met.generation===this.connectionGeneration&&Date.now()>=met.at&&Date.now()-met.at<12_000&&
      /^\/mycli\s+goto\s+arena$/iu.test(command.trim())&&met.world===this.cooperationIdentity()?.world&&
      met.bot.health>=16&&!body.isInWater&&!body.isInLava&&
      this.cooperationParty?.intent.need(this.goalTable().list,Date.now()))
      return '刚到 '+met.name+' 身边，暂不独自折返试炼场。先核实会合目的、对方计划和同行意愿。紧急时优先自救。';
    if(this.partySignal&&this.gatherDestination(command)===this.partySignal.destination&&
      this.partySignal.scope===this.cooperationIdentity()?.scope&&Date.now()-this.partySignal.at<15_000)
      return '刚提交过同一集结，未重发。集结只是通知，先核实本人和队友在平台上能否入场。';
    // The early guard is also checked on final dispatch via the server policy.
    const invited=invitationTarget(command);
    if(!invited&&!trialEntry(command))return null;
    const now=Date.now(),who=this.cooperationIdentity();
    const pending=who&&this.cooperationParty?.waiting(who.scope,now);
    if(invited)return pending?'已提交组队邀请，尚未核实入场。先做独立任务，勿重复邀请。':null;
    const goals=this.goalTable().list;
    const team=who&&this.cooperationParty?.intent.need(goals,now);
    // A later invitation to a third player must not conceal an existing team.
    // A standalone invitation, however, still refers to that named account.
    const online=Object.entries(this.bridge?.bot?.players??{})
      .filter(([name])=>team||!pending||name.toLowerCase()===pending.account.toLowerCase()).map(([,p])=>p.uuid);
    const together=who&&this.cooperationParty?.assembled(who.scope,now,online,team?.since??pending?.at??0,command);
    const joined=who&&this.cooperationParty&&this.cooperationParty.players(who.scope,now,online)>=2;
    if(!together&&who&&this.cooperationParty&&(team||pending||joined)){
      this.readPlatformOnce();
      const since=team?.since??pending?.at??0;
      const hint=this.cooperationParty.assemblyHint(who.scope,now,online,since);
      if(hint&&joined&&!this.cooperationParty.assembled(who.scope,now,online,since)){
        this.readPartyOnce();
        return '未开场。'+hint+' 核对 trial.status 和 /mycli social party status --json。';
      }
    }
    if(pending&&!together&&!(joined&&team)){
      this.readPartyOnce();
      return '未开场。'+(pending.sent?'已向 '+pending.account+' 发出邀请':'邀请已提交，送达待核')+
        '，未确认同行。本地给对方 3 分钟回应，超时不代表拒绝。先做独立任务，勿催。查 /mycli social party status --json 和 trial.status 核对同队同平台。';
    }
    if(team){
      if(team.firstFloor&&trialCheckpoint(command))
        return '未开场。驿站直达第7层会跳过目标层。组队核实后用 /mycli arena start 从第1层开始。';
      if(together||team.companion&&!pending&&!joined)return null;
      this.readPartyOnce();
      const decision=(this as unknown as GoalPort).goalAdjustment?.(now);
      const cue=(decision?.cue??team.label).replace(/。$/u,'');
      if(decision?.phase==='waiting'||decision?.phase==='defer')
        return '未开场。'+cue+'。'+(this.cooperationParty.intent.ruleHint(now)??'伙伴同行不计参赛玩家。')+
          '不再试开或催促。保留原委托，先选不占委托位的独立目标。队伍或入场条件变化再核对。';
      return '未开场。'+cue+'。'+(this.cooperationParty.intent.ruleHint(now)??'伙伴对话或跟随不能代替参赛玩家。')+'查 mc_query party.status 和 trial.status，核实同一名在线队友也能入场。'
        +'未到先做独立任务，等候后可换人。若改为单人练习，请另列明确的单人试炼目标，不计组队进度。';
    }
    const exam=this.progressHere()?.cooperation(now),retry=exam?undefined:this.retryNeed?.(now);
    const contract=exam??retry;
    if(!contract)return null;
    if(retry&&retry.count>=2){
      if(together)return null;
      this.readPartyOnce();
      return '未开场。'+retry.difficulty+' 单人已败 '+retry.count+' 场，上次止步第 '+retry.floor+
        ' 层。本地暂缓相同打法约 '+Math.ceil((retry.expiresAt-now)/60000)+' 分钟。'+
        (retry.missing?.length?'先补齐上次缺装（'+retry.missing.join('、')+'），或':'')+
        '改选其他难度（查 /mycli help arena）、约队友同到平台，再查 trial.status 核实。也可先做公会委托。';
    }
    if(goals.some(g=>g.status!=='paused'&&g.status!=='blocked'&&/(?:单人|单刷|独自).{0,10}试炼|试炼.{0,10}(?:单人练习|单刷)/u.test(g.text)
      &&!/守约协作|party_clear/u.test(g.text)))return null;
    if(contract.stale){
      this.refreshCooperation();
      return '协作考试记录待刷新，请核 guild.exam.status；未开场，勿连续重试。';
    }
    const decision=(this as unknown as GoalPort).goalAdjustment?.(now);
    if(!decision)return null;
    if(decision.phase==='engaged')return '本人仍在本轮试炼中，不重复开场。';
    // Newer servers can credit a witnessed native partner independently of
    // player headcount. Permit that deliberate route, not repeated solo starts.
    if(contract.companionWitness===false&&!decision.shortfalls&&goals.some(g=>g.status!=='paused'
      &&g.status!=='blocked'&&/(?:伙伴|女仆).{0,16}(?:参战|清层|试炼)|试炼.{0,16}(?:伙伴|女仆)/u.test(g.text)))return null;
    if(decision.phase==='ready'){
      if(together)return null;
      this.readPartyOnce();
      return '组队不等于到场。查 /mycli social party status --json 和 mc_query trial.status，核实同一队友也上集合平台再开。未到先做别的。';
    }
    this.readPartyOnce();
    if('practice' in contract)return '未开场。'+decision.cue+' 暂缓原打法，先补给、调整难度或推进别的任务。';
    const why=contract.companionWitness===false?'伙伴仅跟随不算协作，需有同场参战及清场凭证。':'伙伴不占参赛玩家名额。';
    return '未开场。'+why+decision.cue+' 队友到场后查 /mycli social party status --json；独立练习须另列明确的单人试炼目标。';
  }
  private travelCycleIssue(command:string) {
    if(!/^\/mycli\s+goto\s/iu.test(command.trim()))return null;
    const bot=this.bridge?.bot;
    const entity=bot?.entity as (Bot['entity'] & {isInWater?:boolean;isInLava?:boolean})|undefined;
    if (!bot || !entity || entity.isInWater || entity.isInLava || !Number.isFinite(bot.health) ||
        bot.health<=Math.max(8,combatHealthCap(bot)*0.3)) return null;
    return this.landings?.cycleIssue?.(command,this.housingViewer?.()) ?? null;
  }
  protected extensionProjectDecision(){
    const now=Date.now(),v=this.housingViewer(),g=this.housing?.engineering;
    if(!v||!g)return;
    // A direct inspection may explain a blocked project's unmet supply
    // prerequisite. It must not schedule it, unpause it or revive a permit.
    if(g.parkedBrief?.(v,(task,run)=>this.projectParked(task,run,v.worldKey,now),now)){
      const ctx=this.supplyContext(now);
      return ctx ? this.circuitRepair(now)??this.stashMaterials?.retrieval(ctx.view,ctx.item,now) : undefined;
    }
    return this.circuitRepair(now)??g.localInspection?.(v,now);
  }
  private onSupplyPage(receipt:unknown,now:number){
    if(!record(receipt)||receipt.query!=='storage.stash'||receipt.phase!=='replied'||
      receipt.outcomeUnknown!==false||!Array.isArray(receipt.arguments)||typeof receipt.sentAtMs!=='number')return;
    const ticket=this.rationTicket;
    if(ticket){
      this.rationLookup?.confirmedPage(ticket.key,receipt.arguments[0],receipt.sentAtMs,now);
      const ration=this.rationLead(now);
      if(ration)super.emit('minecraft.event',ration,false,{trigger:'debounce'});
    }
    const delivery=this.deliveryContext?.(now);
    if(delivery&&this.deliveryLookup?.confirmedPage(delivery.key,receipt.arguments[0],receipt.sentAtMs,now)
       &&this.stashMaterials.hasCandidate(delivery.view,delivery.item,now)){
      const summary=this.deliveryCheck(now);
      if(summary)super.emit('minecraft.event',summary.hint,false,{trigger:'piggyback'});
    }
    const supply=this.merchantContext?.(now,true);
    if(supply&&this.merchantLookup?.confirmedPage(supply.key,receipt.arguments[0],receipt.sentAtMs,now)){
      const lead=this.merchantLead(now);
      if(lead?.next?.stored)super.emit('minecraft.event',lead.text,false,{trigger:'piggyback'});
    }
    const ctx=this.repairLead(now);
    if(!ctx||ctx.carried||!this.repairLookup?.confirmedPage(ctx.key,receipt.arguments[0],receipt.sentAtMs,now))return;
    const hint=this.circuitRepair(now);
    if(hint)super.emit('minecraft.event',hint.startsWith('[工地实查]')?hint:'[工地实查] '+hint,false,{trigger:'debounce'});
  }
  private probeCircuit(area:Parameters<CircuitProbe>[0]){
    const bot=this.bridge?.bot;
    const survey=(extensionApi as {visibleCircuitSurvey?:(bot:Bot,area:Parameters<CircuitProbe>[0])=>ReturnType<CircuitProbe>}).visibleCircuitSurvey;
    if(bot&&typeof survey==='function')return survey(bot,area);
  }
  private circuitRepair(now:number){
    const bot=this.bridge?.bot;
    if(!bot)return;
    const viewer=this.housingViewer();
    const ctx=this.supplyContext(now);
    if(ctx&&this.awaitingRepair(ctx.scope,now))
      return '[工地实查] 正核对个人箱 '+ctx.item+'，未确认缺货。可先看缺通电的输出及固定支撑，不必重查或切换委托。';
    let existingControl=false;
    const suggestion=this.housing?.engineering?.repairHint?.(viewer,now,area=>this.probeCircuit(area),item=>{
      if(bot.currentWindow||this.bridge?.invSynced!==true)return;
      return bot.inventory?.items?.().reduce((n,i)=>n+(i.name===item?i.count:0),0);
    },item=>this.stashMaterials?.retrieval?.(viewer,item,now),()=>{existingControl=true;});
    // A valid page can arrive while the output is behind the camera. Keep
    // its location separate from the visual deduction and from the bag.
    const source=ctx&&!ctx.carried&&this.stashMaterials?.hasCandidate?.(ctx.view,ctx.item,now)
      ?this.stashMaterials.retrieval(ctx.view,ctx.item,now):undefined;
    if(!source||existingControl||suggestion?.includes(source))return suggestion;
    return [suggestion,ctx!.item+' '+source].filter(Boolean).join(' ');
  }
  private circuitReadout(sampledAt:number,passive:boolean){
    const bot=this.bridge?.bot,viewer=this.housingViewer();
    return bot&&this.housing?.engineering?.circuitHint?.(viewer,([x,y,z])=>{
      try{
        const pos=new Vec3(x,y,z),cell=bot.blockAt(pos);
        if(!cell)return;
        if(cell.name==='stone_button'&&bot.canSeeBlock?.(cell))return 'button';
        if((cell.name==='piston'||cell.name==='sticky_piston')&&bot.canSeeBlock?.(cell)){
          const facing=cell.getProperties().facing;
          if(typeof facing==='string')return {pistonFacing:facing};
        }
        if(!['air','cave_air'].includes(cell.name))return;
        const ground=bot.blockAt(pos.offset(0,-1,0));
        if(ground?.boundingBox==='block'&&!ground.name.includes('piston')&&ground.shapes?.some(s=>s[0]===0&&s[2]===0&&s[3]===1&&s[4]===1&&s[5]===1)
          &&bot.canSeeBlock?.(ground))return 'floor';
      }catch{ /* No candidate without a loaded, visible support. */ }
    },sampledAt,passive);
  }
  private circuitAdmission(command:string){
    const viewer=this.housingViewer(),feet=this.bridge?.bot?.entity?.position;
    const issue=this.housing?.engineering?.verificationIssue?.(command,
      viewer&&feet?{...viewer,feet:[feet.x,feet.y,feet.z]}:viewer);
    if(!issue)return;
    // A direct request that was held can see a fact, never a repair order.
    const detail=this.circuitReadout(Date.now(),true)??this.extensionProjectDecision();
    return detail?issue+' '+detail:issue;
  }
  protected extensionReadReplay(command:string){
    const viewer=this.housingViewer();
    const locations=this.shopLocations?.replay(command,viewer);
    if(locations)return locations;
    const replay=this.checks?.replay(command,viewer)??this.housing?.engineering?.recentInspection?.(command,viewer);
    if(!replay||replay.feedback?.terminalNoRetry)return replay;
    const lead=this.extensionProjectDecision();
    return lead?{...replay,text:replay.text+' '+lead}:replay;
  }
  private readonly deliveryLookup=new RepairLookup();
  private deliveryReadTimer?:ReturnType<typeof setTimeout>;
  private deliveryStockTimer?:ReturnType<typeof setTimeout>;
  private lookupAttempt?:string;
  private clearDeliveryReads(){
    clearTimeout(this.deliveryReadTimer);this.deliveryReadTimer=undefined;
    clearTimeout(this.deliveryStockTimer);this.deliveryStockTimer=undefined;
    this.lookupAttempt=undefined;this.deliveryLookup?.clear();
  }
  // One shared read per fresh personal admission. An active receipt gives
  // a run id, never an item, quantity, construction right or settlement.
  private prepareDeliveryRead(taskKey:string){
    const view=this.housingViewer(),bot=this.bridge?.bot;
    if(!view||!bot||!this.surveyReads||!this.deliveryLookup||this.shuttingDown)return;
    const start={...view};
    clearTimeout(this.deliveryReadTimer);
    const valid=()=>{
      const here=this.housingViewer();
      return !!here&&here.ownerUuid===start.ownerUuid&&here.worldKey===start.worldKey&&
        here.connection===start.connection&&here.revision===start.revision&&bot===this.bridge?.bot&&
        bot._client?.state==='play'&&!this.shuttingDown&&!this.combat?.active&&!this.executor?.attacking&&
        this.canReadAtSpawn('mycli journal mine --json')&&
        this.rpgProgress?.deliveryDemand?.(here.ownerUuid,here.worldKey,Date.now())?.taskKey!==taskKey;
    };
    this.deliveryReadTimer=setTimeout(()=>{
      this.deliveryReadTimer=undefined;
      if(valid())void this.readSurvey(start,'journal',true,valid).catch(()=>this.diag?.write?.({
        lane:'link',event:'delivery-journal-unavailable',msg:'No confirmed personal requirements. No retry or transfer.'}));
    },350);
    this.deliveryReadTimer.unref();
  }
  private deliveryContext(now:number){
    const view=this.housingViewer?.(),bot=this.bridge?.bot;
    if(!view||!bot||this.shuttingDown||this.combat?.active||this.executor?.attacking||bot._client?.state!=='play')return;
    if(this.bridge?.invSynced!==true||bot.currentWindow)return;
    const due=this.rpgProgress?.deliveryDemand?.(view.ownerUuid,view.worldKey,now);
    if(!due)return;
    const counts=donationInventory(due,bot.inventory?.slots);
    if(!counts)return;
    const shortage=due.need-donationAvailable(counts);
    if(shortage<=0)return;
    return {key:JSON.stringify([view.ownerUuid,view.worldKey,view.connection,view.revision,due.taskKey,due.item,due.need]),
      item:due.item,view,bot,shortage,carried:false};
  }
  private prepareDeliveryLookup(){
    if(!this.deliveryLookup||this.deliveryStockTimer||this.shuttingDown)return;
    const ctx=this.deliveryContext(Date.now());
    if(!ctx||ctx.key===this.lookupAttempt)return;
    // Allow the originating journal/status query to finish. Never dispatch
    // from requestFacts or a model poll. The lookup lane sends no writes.
    this.deliveryStockTimer=setTimeout(()=>{
      this.deliveryStockTimer=undefined;
      const here=this.deliveryContext(Date.now());
      if(!here||ctx.bot!==here.bot||here.key!==ctx.key)return;
      this.lookupAttempt=here.key;
      this.repairStock('site','','delivery');
    },220);
    this.deliveryStockTimer.unref();
  }
  private activeDonation(now:number){
    const view=this.housingViewer?.();
    return view&&this.rpgProgress?.ordinaryDelivery?.(view.ownerUuid,view.worldKey,now);
  }
  private deliveryCheck(now:number){
    const due=this.activeDonation(now);
    if(!due)return;
    const inventory=this.bridge?.bot?.inventory;
    const counts=donationInventory(due,this.bridge?.invSynced===false?undefined:inventory?.slots);
    const ctx=this.deliveryContext?.(now);
    const origin=ctx&&this.stashMaterials?.retrieval?.(ctx.view,ctx.item,now,ctx.shortage);
    const searching=ctx&&this.deliveryLookup?.inFlight(ctx.key,now);
    const extra=searching?'正在核对个人箱，等读数再采集，勿重复查。':origin;
    return {due,counts,hint:donationHint(due,counts)+(extra?' '+extra:'')};
  }
  private unavailablePhoto(command:string) {
    if(this.adventureGatherings && /\bphoto\b/iu.test(command))
      return this.adventureGatherings.admission(command,this.housingViewer(),this.bridge?.bot?.username);
  }
  protected extensionCommandAdmission(command: string) {
    const inappropriate=this.unavailablePhoto?.(command)??this.merchantAdmission?.(command);
    if(inappropriate)return inappropriate;
    const claim=submissionRef(command);
    if(claim){
      const view=this.housingViewer();
      const hold=view&&this.rpgProgress?.guildClaimHold?.(view.ownerUuid,view.worldKey,Date.now(),claim.id,claim.run,claim.stage);
      if(hold)return hold;
      const delivery=this.deliveryCheck?.(Date.now());
      if(delivery?.counts&&donationAvailable(delivery.counts)<delivery.due.need)
        return '未发交付。'+delivery.hint;
      const due=!delivery&&view&&this.rpgProgress?.guildSupply?.(view.ownerUuid,view.worldKey);
      if(due){
        // The SDK omits unconfirmed rows. A previous 6/6 may predate a meal.
        const row=this.materialReservations().find((v:{item:string;carried:number})=>v.item===due.item);
        if(row&&row.carried<due.need)
          return '未发交付：随身 '+due.item+' '+row.carried+'/'+due.need+'，还缺 '+(due.need-row.carried)+'。先补足并另留口粮，数量未变勿重试。';
      }
    }
    if(/^\/mycli\s+guild\s+accept(?:\s|$)/iu.test(command.trim())){
      const rpg=this.progressHere();
      const hold=rpg?.enrollmentHold?.(this.goalTable().list,Date.now());
      if(hold)return hold;
    }
    const gate=this.circuitAdmission(command)??this.travelCycleIssue?.(command)??this.villageOrders?.admission(command,this.housingViewer())
      ??this.contractRelease?.admission(command,this.housingViewer())??this.cooperationGate?.(command);
    if(gate)return gate;
    const denied = this.duplicateRoomSubmission(command) ?? stashTakeCommandIssue(command) ?? this.checkStore(command)
      ?? (/\srecycle\s/iu.test(command)?this.recycleQuotes?.hold(command,this.housingViewer())?.text:null)
      ?? (/\s(?:sell|buy)\s/iu.test(command)?this.trialGearCue?.(command):null)
      ?? (isShopOrder(command) ? this.pendingPurchases?.admit(command,this.housingViewer()) : null);
    if (!denied) this.stashMaterials?.dispatch(command);
    return denied;
  }
  protected extensionMealExcluded(stack:{name:string;count:number}) {
    return isProtectedCatch(stack);
  }
  protected extensionTransferRule(now:number){
    const due=this.activeDonation(now);
    return due && {item:due.item, need:due.need, mainOnly:false, accepts:ordinaryStack};
  }
  protected extensionEligibleStock(now:number){
    const delivery=this.deliveryCheck?.(now);
    return delivery && new Map([[delivery.due.item,donationAvailable(delivery.counts)]]);
  }
  protected extensionMaterialNeeds() {
    const viewer=this.housingViewer();
    const held=viewer&&this.housing?.engineering?.parkedBrief?.(viewer,
      (task,run)=>this.projectParked(task,run,viewer.worldKey,Date.now()));
    const site=!held&&viewer ? this.housing?.engineering?.materialNeeds?.(viewer) ?? [] : [];
    const due=viewer&&this.rpgProgress?.guildSupply?.(viewer.ownerUuid,viewer.worldKey);
    const merchant=this.merchantContext?.(Date.now());
    return [...site,...(due?[due]:[]),...(merchant?[{item:merchant.item,need:merchant.need}]:[])];
  }
  protected extensionMaterialStock() {
    const view=this.housingViewer();
    this.stashMaterials?.keepExam(shelterReadKey(this.shelterExam?.current(view),view));
    return this.stashMaterials?.stock(view) ?? [];
  }
  protected extensionStorageLookupHint() {
    return '个人箱未全核，先查 storage.overview → storage.stash，历史寄存不代表还有。';
  }
  // The verified full component arrives just before the rendered chat event
  // for the same packet. A Prismarine text cut is not a valid roster. Never
  // parse a partial prefix, carry state across a tick or mint party evidence.
  private longParty?:{bot:Bot;generation:number;prefix:string;brief:string};
  private partyNotice(text:string,bot:Bot|undefined){
    const prefix=/^\[MC (?:系统|插件)\] (?=MC_PARTY_STATE \{)/u.exec(text)?.[0];
    if(!prefix)return;
    const end=text.endsWith('⟩')?text.indexOf(' ⟨点击',prefix.length):-1;
    const body=text.slice(prefix.length,end<0?undefined:end);
    if(body.length!==4096)return;
    const full=this.longParty;
    if(full&&full.bot===bot&&full.generation===this.connectionGeneration&&full.prefix===body){
      this.longParty=undefined;
      return full.brief;
    }
    // A complete valid row may also be exactly 4096 characters long.
    try{JSON.parse(body.slice('MC_PARTY_STATE '.length));}
    catch{return '[队伍] 广播内容不完整，不据此判定入队或退队。需要确认时查 mc_query {"query":"party.status"}。';}
  }
  private lastVillageHint?:{bot:Bot|undefined;generation:number;world:string|null;at:number;id:string};
  protected override emit(...args: Parameters<TacticalMinecraftWorld['emit']>): void {
    const [type, text, urgent, options] = args;
    const bot = this.bridge?.bot;
    if(bot&&type==='minecraft.event'&&options?.meta?.nutritionNeed){
      const hint=this.onNutritionNeed(options.meta.nutritionNeed);
      if(hint)args[1]=text+' '+hint;
    }
    if (bot && type==='minecraft.event' && options?.meta?.worldTransition)
      this.closeDepartedDialogues(bot,options.meta.worldTransition);
    if(type==='minecraft.event'&&record(options?.meta?.worldTransition)){
      const transition=options.meta.worldTransition;
      if(typeof transition.to==='string'&&transition.to&&transition.from!==transition.to){
        clearTimeout(this.surveyRead);
        this.surveyRead=undefined;
        this.refreshJournalOnEntry(transition.to);
      }
    }
    if (type === 'minecraft.event' && options?.meta?.serverQuery) {
      const receipt = options.meta.serverQuery;
      const view = this.housingViewer();
      this.journalClock?.sample(receipt,view,bot?.username,Date.now());
      this.trialEquipment?.terminal(receipt,view,bot?.username);
      if (this.initialPage && record(receipt) && receipt.query === 'storage.stash'
        && (!this.initialPage.id || this.initialPage.id===receipt.requestId)
        && Array.isArray(receipt.arguments) && receipt.arguments[0] === '1') {
        const expected = this.initialPage;
        this.lastPageRead=Date.now();
        this.initialPage = undefined;
        if (view && expected.view.ownerUuid === view.ownerUuid && expected.view.revision === view.revision
          && expected.view.worldKey === view.worldKey && expected.view.connection === view.connection
          && (!expected.exam || expected.exam===shelterReadKey(this.shelterExam?.current(view),view))) {
          if(this.stashMaterials?.terminal(receipt, view, bot?.username,expected.exam))
            this.onSupplyPage(receipt,Date.now());
        }
        // The SDK keeps the full receipt for explicit reads. Do not broadcast
        // this background page or a timeout's partial rows to the supervisor.
        return;
      }
      const pageAccepted=this.stashMaterials?.terminal(receipt, view, bot?.username);
      if(record(receipt)&&receipt.phase==='replied'){
        if(receipt.query==='storage.find'){
          this.repairStock('receipt');
          this.repairStock('receipt','','ration');
          this.repairStock('receipt','','merchant');
          this.repairStock('receipt','','delivery');
        }else if(pageAccepted)this.onSupplyPage(receipt,Date.now());
      }
      const display=record(receipt)&&presentCensus(text,receipt);
      if(display){
        args[1]=display.text;
        args[3]={...options,meta:{...options.meta,serverQuery:display.data}};
      }
    }
    if (bot && type==='minecraft.chat.sent' && options?.meta?.outgoing===true && options.meta.direction==='outgoing') {
      this.numenNearby?.observeLocalDelivery?.(options.meta.chatDelivery,Date.now());
    }
    if (type==='minecraft.chat' && bot && options?.meta?.channel==='nearby-voice') {
      const identity=this.voiceBindings?.conversationIdentity(bot,args[4],options.meta);
      if (identity) args[3]={...options,meta:{...options.meta,...identity}};
    }
    const body = options?.meta?.chatBody;
    if (type==='minecraft.chat'&&typeof body==='string'&&/共建|署名|验收通过/.test(body))this.coBuildHere()?.chat(options!.meta!,Date.now(),(name,id,[x,y,z])=>{
      const player=bot?.players?.[name], entity=player?.entity;
      const at=entity?.position;
      return !!at&&player?.uuid===id&&entity?.uuid===id&&entity.isValid!==false&&Math.hypot(at.x-x,at.y-y,at.z-z)<=16;
    });
    // Legacy chat packets may have no player identity and no server attestation.
    // Keep the alert as an unverified observation without elevating its command.
    if (type === 'minecraft.chat' && !args[4] && !options?.meta?.outgoing
      && options?.meta?.channel === 'public' && !options.meta.senderUuid && !options.meta.uname
      && typeof body === 'string' && text === '[MC] ' + body) {
      const alert = this.chatPolicy.villageAlert(body, false);
      if (alert) {
        // Legacy broadcasts are archived by the general unsolicited-chat policy.
        // Surface a bounded observation only. Never treat this as an authenticated
        // request, permission to travel, a command or an invitation to reply.
        const now=Date.now(),last=this.lastVillageHint,world=bot?readWorldIdentity(bot).key:null;
        const id=alert.split(' ')[1]!;
        if(last&&last.bot===bot&&last.generation===this.connectionGeneration&&last.world===world&&
          now>=last.at&&now-last.at<(last.id===id?180_000:45_000))return;
        this.lastVillageHint={bot:bot??undefined,generation:this.connectionGeneration,world,at:now,id};
        super.emit('minecraft.event', '[未核实的聊天线索] ' + alert + '。先核实村庄状态。核实前不传送、不接单；有余力时可主动帮助村民。', false,
          {trigger:'piggyback',meta:{channel:'system', replyEligibility:'system', chatRoutingSource:'unverified-village-hint'}});
        return;
      }
    }
    const feedback = options?.meta?.executionFeedback as { kind?: string; originalSha256?:string } | undefined;
    if (type === 'minecraft.chat' && options?.deliver !== false && bot?._client?.state==='play' && this.bridge?.connected
      && /^\[MC (?:系统|插件)\] (?:\[附近·(?:伙伴|女仆)\] |<[^>\r\n]{1,64}>\s)/u.test(text) && feedback?.kind === 'server-message'
      && hasExecutionFeedbackContext(text, feedback)) {
      const world = readWorldIdentity(bot);
      if (world.key) {
        const current = this.voiceBindings?.captionSpeakers() ?? new Set<string>();
        for (const entity of Object.values(bot.entities)) {
          if (entity === bot.entity || entity.isValid === false || typeof entity.uuid !== 'string') continue;
          current.add(entity.uuid.toLowerCase());
        }
        const angle = /^\[MC (?:系统|插件)\] <([^>\r\n]{1,64})>\s/u.exec(text)?.[1].trim().toLowerCase();
        const playerCollision = angle && (angle === bot.username?.toLowerCase()
          || Object.keys(bot.players ?? {}).some(account => account.toLowerCase() === angle));
        const dialogue = !playerCollision && this.maids.nearbySceneSpeech(text, current);
        if (dialogue) this.voiceBindings?.noteCaption(dialogue.meta.senderUuid);
        if (dialogue && this.maids.queueSceneSpeech(JSON.stringify([world.key,world.revision]),dialogue,()=>{
          const live = readWorldIdentity(bot);
          if(!this.bridge?.connected || this.bridge.bot!==bot || bot._client?.state!=='play' || live.revision!==world.revision)return;
          const {executionFeedback: _feedback,...meta}=options?.meta??{};
          const maidName = typeof dialogue.meta.from === 'string' ? dialogue.meta.from : undefined;
          // An ambient defeat caption is not a question, a direct address or a kill receipt.
          if (isAmbientMaidCaption(dialogue.meta.body)) {
            super.emit('minecraft.event', dialogue.text, false, {trigger:'piggyback',
              meta:{...dialogue.meta, channel:'system', replyEligibility:'system', deliveryWorld:world,
                deliveryWorldKey:world.key, companionSpeech:{kind:'ambient-caption',originalSha256:feedback.originalSha256}}}, dialogue.senderKey);
            return;
          }
          this.markCompanionReply(maidName);
          super.emit(type, dialogue.text, true, { ...options, trigger: 'flush',
            meta: { ...meta, ...dialogue.meta, deliveryWorld:world, deliveryWorldKey:world.key,
              replyEligibility: 'eligible',
              companionSpeech:{kind:'nearby-caption',originalSha256:feedback.originalSha256} } }, dialogue.senderKey);
        }))return;
      }
    }
    if(type==='minecraft.chat'&&feedback?.kind==='server-message'&&(!args[4]||args[4]==='server-extension')&&
       typeof body!=='string'&&!options?.meta?.senderUuid&&!options?.meta?.uname&&
       (options?.meta?.channel===undefined||options.meta.channel==='system')&&hasExecutionFeedbackContext(text,feedback)){
      if(args[4]==='server-extension' && text.startsWith('[MC 插件] {"type":"MC_MARKET_STATUS"')
        &&this.cooperationParty){
        const who=this.cooperationIdentity(),now=Date.now();
        if(who&&this.cooperationParty.intent.market(text.slice('[MC 插件] '.length),now)){
          const at=this.cooperationParty.rosterAt(who.scope);
          if(at==null||now<at||now-at>60_000)this.readPartyOnce();
        }
      }
      // Party chat is context, not consent or execution feedback. An unbound
      // display name must never acquire private player history or a task.
      const party=/^\[MC 系统\] 千灯纪 » \[Party\] (?:★ )?([A-Za-z0-9_]{1,16}): ([^\r\n]{1,320})$/u.exec(text);
      if(party&&bot&&this.cooperationParty){
        const now=Date.now(),who=this.cooperationIdentity();
        const name=party[1]!,id=bot.players?.[name]?.uuid;
        if(who&&id&&name.toLowerCase()!==who.name.toLowerCase()){
          if(this.cooperationParty.joined(who.scope,now,name,id))this.partyHelp(name,id,who.scope,party[2]!,now,now);
          else if(now-(this.cooperationParty.rosterAt(who.scope)??-Infinity)>60_000){
            const pending={name,id,scope:who.scope,body:party[2]!,at:now};
            const peers=this.pendingPeers??=new Map();
            peers.delete(id);
            peers.set(id,pending);
            if(peers.size>8)peers.delete(peers.keys().next().value!);
            setTimeout(()=>{if(peers.get(id)===pending)peers.delete(id);},30_001).unref();
            this.readPartyOnce();
          }
        }
      }
      const shown=this.partyNotice?.(text,bot??undefined)??companionNotice(censusLine(text));
      if(shown!==text){
        // The host verifies the exact text before condensing a party packet.
        // Bind that view only after validating the original; keep its hash too.
        args[1]=shown;
        args[3]={...options,meta:{...options?.meta,serverOriginalSha256:feedback.originalSha256,
          executionFeedback:executionFeedbackContext(shown)}};
      }
    }
    super.emit(...args);
  }
  private playerQueries?: { uuid: string; scope:string; definitions: typeof QIANDENGJI_SERVER_QUERIES };
  protected override serverQueryDefinitions() {
    const bot = this.bridge?.bot;
    const uuid = bot?.player?.uuid ?? bot?._client?.uuid;
    if (!uuid) return QIANDENGJI_SERVER_QUERIES;
    const {key,uuid:worldUuid}=readWorldIdentity(bot);
    const scope=JSON.stringify([key,worldUuid]);
    if (this.playerQueries?.uuid !== uuid||this.playerQueries.scope!==scope)
      this.playerQueries = { uuid, scope, definitions: qiandengjiServerQueriesForPlayer(uuid,{key,uuid:worldUuid}) };
    return this.playerQueries.definitions;
  }
  protected override combatHealingUrgent(bot: Bot) { return this.selfHealAvailable && this.combatSpells.wantsHeal(bot.health ?? 0); }
  private lastEntryDenial?:{scope:string;note:string;at:number};
  private companionAddressKind(to:unknown): 'companion'|'unknown-uuid'|undefined {
    if(typeof to!=='string'||!to.trim())return;
    const recipient=to.trim().toLowerCase();
    const observations=this.maids?.addresses?.()??this.maids?.summary?.()??[];
    const isCompanion=observations.some(
      row=>row.name?.trim().toLowerCase()===recipient||row.maidId?.toLowerCase()===recipient);
    const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(recipient);
    if(!isCompanion&&!uuid)return;
    const bot=this.bridge?.bot;
    const projection=!!(uuid&&bot&&this.extensionPositionVoiceIdentity?.(bot,recipient)!==undefined);
    // A real online account can share the display name. A rendering UUID
    // without a current player-list entry is never a private recipient.
    if(!projection&&Object.entries(bot?.players??{}).some(([key,p])=>{
      if(key.toLowerCase()!==recipient&&p?.uuid?.toLowerCase()!==recipient)return false;
      if(!p?.uuid)return !uuid;
      return this.extensionPositionVoiceIdentity?.(bot!,p.uuid)===undefined&&
        !observations.some(row=>row.maidId?.toLowerCase()===p.uuid.toLowerCase());
    }))return;
    return isCompanion||projection?'companion':'unknown-uuid';
  }
  private isCompanionTarget(name:unknown):boolean{
    if(typeof name!=='string'||!name.trim())return false;
    const types=this.bridge?.bot?.registry?.entitiesByName;
    return !Object.hasOwn(types??{},name.trim().toLowerCase())&&this.companionAddressKind(name)==='companion';
  }
  private companionAddressIssue(to:unknown){
    const kind=this.companionAddressKind(to);
    if(!kind)return;
    if(kind==='unknown-uuid')return '未发送。该 UUID 未核实为在线玩家，画面中的投影编号也不能用于私聊。'
      +'用 /mycli locate list 核对玩家账号；伙伴用 mc_companions list 核实后单独交谈。不要改发公屏。';
    return '未发送。这个名字或编号对应伙伴，玩家私聊和队伍邀请不能用伙伴名。'
      +'找伙伴交谈先核实 mc_companions list，再用 chat 和对应的 companionId、新 requestId。'
      +'不要把私聊改发公屏。需要玩家席位时另找在线玩家，按本人委托回执核实伙伴能否计入。';
  }
  private partyMemberIssue(text:string,to?:string){
    const accounts=partyRosterClaims(text,to);
    if(!accounts.size)return;
    const self=this.cooperationIdentity?.(), now=Date.now();
    const online=Object.entries(this.bridge?.bot?.players??{});
    const at=self&&this.cooperationParty?.rosterAt(self.scope);
    const members=self&&at!==undefined&&now>=at&&now-at<=60_000?online.filter(([name,p])=>this.cooperationParty?.joined(self.scope,now,name,p.uuid))
      .map(([name])=>name):[];
    for(const name of accounts){
      if(self&&name.toLowerCase()===self.name.toLowerCase())continue;
      if(members.some(m=>m.toLowerCase()===name.toLowerCase()))continue;
      return '当前队伍名单未核实该账号在队。'+(members.length?'已核实的在线队友有 '+members.slice(0,4).join('、')+'。':'请按需核对 mc_query party.status。')
        +'名单和到场分开核实，不能把别人的距离或状态转给此人。可以另问对方是否愿意组队。';
    }
  }
  private companionCommandIssue(command:string){
    const pm=/^\/(?:(?:minecraft|essentials):)?(?:msg|tell|w|whisper)\s+(\S+)(?:\s+(.+)|$)/iu.exec(command.trim());
    const target=pm?.[1]??invitationTarget(command);
    if(!target)return;
    const denied=this.companionAddressIssue(target);
    if(denied||!pm?.[2])return denied;
    const issue=this.partyMemberIssue(pm[2],target);
    if(issue)return '未发送。'+issue;
  }
  private companionSeatIssue(text:string,to:unknown){
    if(!/入队|进队|加入.*队伍|队友|玩家|委托|组队|\/(?:mycli (?:social |guild )?)?party invite/iu.test(text))return;
    const known=this.maids?.addresses?.()??this.maids?.summary?.();
    if(!known?.length)return;
    const players=Object.keys(this.bridge?.bot?.players??{}).map(name=>name.toLowerCase());
    const names=known.map(r=>r.name).filter(name=>name&&name.length<=40&&!players.includes(name.toLowerCase()));
    // Resolve an explicit private recipient or a direct vocative only.
    // Third-person mentions and ambiguous names must not redirect speech.
    const phrase=text.trim();
    const targets=names.filter(name=>{
      if(typeof to==='string')return to.trim()===name;
      if(phrase.startsWith(name)&&/^(?:[，,！!。~～\s]|快|请|先|赶|你|来|入队|进队)/u.test(phrase.slice(name.length)))return true;
      return phrase.includes('邀请'+name+'一起');
    });
    if(targets.length!==1)return;
    const name=targets[0]!;
    const addressed=phrase.replace('邀请'+name+'一起','邀请你一起');
    return this.cooperationParty?.intent.playerSeatIssue(addressed.startsWith(name)?addressed.slice(name.length):addressed,Date.now(),name);
  }
  override tools(): ToolDef[] {
    return super.tools().map((tool):ToolDef=>{
      if(tool.name==='mc_do')return {...tool,handler:async(args,ctx)=>{
        // A malformed companion step never reaches extensionAdmission. The
        // generic "supply a player name" correction would create a second miss.
        if(this.bridge?.connected&&Array.isArray(args.steps)){
          for(const [index,step] of args.steps.entries()){
            if((step?.skill!=='follow'&&step?.skill!=='goto_player') || (typeof step.name==='string' && step.name.trim()))continue;
            const explicitId=step.companionId??step.maidId;
            if(!(typeof explicitId==='string'&&explicitId.trim())&&!this.isCompanionTarget(step.target))continue;
            ctx.signal?.throwIfAborted();
            return {failed:true,text:companionMovementHint(index,step.skill),
              data:{status:'not_dispatched',code:'COMPANION_NOT_PLAYER',step:index+1,sent:false,terminal:true,retryable:false}};
          }
        }
        return tool.handler(args,ctx);
      }};
      if(tool.name==='mc_help')return {...tool,handler:async(args,ctx)=>{
        const answer=Object.keys(args).length===1 && personalStashHelp(args.query);
        if (!answer) return tool.handler(args,ctx);
        ctx.signal?.throwIfAborted();
        return {text:answer,data:{topic:'storage.stash',sent:false}};
      }};
      if(tool.name==='mc_query_receipt')return {...tool,handler:async(args,ctx)=>{
        const out=await tool.handler(args,ctx);
        return typeof out==='string'?out:displayQuery(out);
      }};
      if(tool.name==='mc_memory')return {...tool,handler:async(args,ctx)=>{
        const out=await tool.handler(args,ctx);
        if(args.action!=='search'||typeof out==='string'||out.failed)return out;
        const text=companionSearchText(out.text);
        return text===out.text?out:{...out,text};
      }};
      if(tool.name==='mc_command')return {...tool,handler:async(args,ctx)=>{
        const command=args.command;
        if(args.action==='suggest'&&typeof command==='string'&&command.startsWith('/mycli ')
          &&Object.keys(args).every(k=>k==='action'||k==='command')){
          ctx.signal?.throwIfAborted();
          const access=this.housing?.engineering, viewer=this.housingViewer();
          const known=access?.completionFallback?.(command,viewer,Date.now());
          if(known)return known;
          const result=await tool.handler(args,ctx);
          if(typeof result==='string'||!result.failed||result.data?.code!=='completion_unconfirmed'
            ||result.data?.executed!==false||ctx.signal?.aborted||!viewer)return result;
          const current=this.housingViewer();
          if(!current||current.connection!==viewer.connection||current.worldKey!==viewer.worldKey
            ||current.revision!==viewer.revision||current.ownerUuid!==viewer.ownerUuid)return result;
          return access?.completionFallback?.(command,current,Date.now(),true)??result;
        }
        if(args.action==='run'&&typeof command==='string'&&command.length<=256&&
           !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(command)&&Object.keys(args).every(k=>k==='action'||k==='command')){
          ctx.signal?.throwIfAborted();
          // Each exact read-only status alias has a typed query. It shares
          // pacing, connection changes and receipt coalescing with mc_query.
          const lookup=stashFindRead(command);
          if(lookup)return this.queryServer(lookup,ctx.signal);
          const pageHint=quotePageHint(command);
          if(pageHint){
            const result=await tool.handler(args,ctx);
            return typeof result!=='string'&&!result.failed&&result.data?.status==='client_submitted'
              ?{...result,text:result.text+' '+pageHint}:result;
          }
          if(partyRead(command))
            return this.queryServer({query:'party.status',arguments:[]},ctx.signal);
          const entry=trialEntry(command)&&!!this.cooperationIdentity?.();
          // Always re-evaluate roster and platform evidence. Only shorten
          // repeated explanations, never cache a denial or grant admission.
          const note=entry?this.cooperationGate(command):this.rosterGuard(command);
          if(note){
            let text=note;
            const who=entry?this.cooperationIdentity():undefined;
            if(who){
              const last=this.lastEntryDenial,now=Date.now();
              if(last?.scope===who.scope&&last.note===note&&now>=last.at&&now-last.at<60_000)
                text='未开场。阻碍未变化，不重试开场或反复查询。保留原目标，先另做补给、探索或已接的事，收到队友或入场条件变化再查。';
              else this.lastEntryDenial={scope:who.scope,note,at:now};
            }
            return {failed:true,text,data:{status:'not_dispatched',code:entry?'TRIAL_ENTRY_GUARD':'PARTY_ROSTER_GUARD',sent:false,terminal:true,retryable:false}};
          }
          if(entry)this.lastEntryDenial=undefined;
          if(/\srecycle\s/iu.test(command)){
            const prior=this.recycleQuotes?.hold(command,this.housingViewer());
            if(prior)return prior;
          }
          if(isShopOrder(command)&&this.pendingPurchases)
            return this.pendingPurchases.run(command,()=>this.housingViewer(),()=>tool.handler(args,ctx),ctx.signal);
          const slot=/^\/mycli arena stash take ([1-9]\d{0,2}) 1$/u.exec(command)?.[1];
          if(slot&&this.rationTicket?.announced){
            const ticket=this.rationTicket;
            const result=await tool.handler(args,ctx);
            if(ticket===this.rationTicket&&!ctx.signal?.aborted&&typeof result!=='string'&&result.failed&&
              result.data?.status==='not_dispatched'&&result.data.reason==='body_busy'&&result.data.sent===false&&
              this.rememberBusyRation(Number(slot),Date.now())){
              return {...result,text:result.text+' 个人箱口粮没取到，也没有排队。等手上动作结束，再核对随身余粮和个人箱候选。'};
            }
            return result;
          }
          // "page" is an interactive container. Do not silently turn it into a
          // read, but give the equivalent lookup on a confirmed unsent attempt.
          const page = /^\/mycli arena stash page ([1-9]|10)$/.exec(command)?.[1];
          if (page) {
            const result = await tool.handler(args,ctx);
            if (typeof result !== 'string' && result.failed && result.data?.sent === false
              && result.data?.reason === 'body_busy') {
              return {...result, text:result.text+
                '\n只查该页用 mc_query {"query":"storage.stash","arguments":["'+page+'"]}。开窗或取货需另等空闲。'};
            }
            return result;
          }
        }
        return tool.handler(args,ctx);
      }};
      if(tool.name!=='mc_chat'&&tool.name!=='mc_voice')return tool;
      return {...tool,handler:async(args,ctx)=>{
        if(tool.name==='mc_chat'&&args.reply!==true&&args.replyToMessageId===undefined){
          const issue=this.companionAddressIssue(args.to)??(typeof args.text==='string'?this.companionCommandIssue(args.text):undefined);
          if(issue)return {failed:true,text:issue,data:{status:'not_dispatched',code:'COMPANION_NOT_PLAYER',sent:false,terminal:true,retryable:false}};
        }
        if(tool.name==='mc_chat'&&args.reply===true&&args.to===undefined&&args.replyToMessageId===undefined&&this.numenPrivate?.pending())
          return {failed:true,text:'近期有伙伴私信。请用原消息 replyToMessageId 与 reply:true 指定回复，或明确私聊游戏账号；不能用上一次玩家私聊推测收件人。'};
        if(tool.name==='mc_chat'&&typeof args.replyToMessageId==='string'&&args.replyToMessageId.startsWith('qd:npc-private-reply:')){
          const bot=this.bridge?.bot;
          const route=bot&&this.bridge?.connected&&this.bridge.connectionState?.ready===true
            &&this.numenPrivate.reply(args,this.privateAudience(bot));
          if(!route||!route.args)return {failed:true,text:route&&route.error||'私聊通道已断开，未发送。勿改发公屏。'};
          args=route.args;
        }
        if((tool.name==='mc_chat'||args.action==='speak')&&typeof args.text==='string'){
          const conflict=this.partyMemberIssue(args.text,typeof args.to==='string'?args.to.trim():undefined);
          if(conflict)return {failed:true,text:'未发送。'+conflict,data:{status:'not_dispatched',code:'PARTY_MEMBER_UNVERIFIED',sent:false,terminal:true,retryable:false}};
          const issue=this.companionSeatIssue(args.text,args.to);
          if(issue)return {failed:true,text:issue,data:{status:'not_dispatched',code:'COMPANION_SEAT_RULE',sent:false,terminal:true,retryable:false}};
        }
        if((tool.name==='mc_chat'||args.action==='speak')&&typeof args.text==='string'&&claimsPartyEntry(args.text)){
          ctx.signal?.throwIfAborted();
          const self=this.cooperationIdentity(),now=Date.now();
          const target=typeof args.to==='string'?args.to.trim():self&&this.cooperationParty.waiting(self.scope,now)?.account;
          const online=Object.entries(this.bridge?.bot?.players??{})
            .filter(([name])=>!target||name.toLowerCase()===target.toLowerCase()).map(([,player])=>player.uuid);
          if(!self||this.cooperationParty.players(self.scope,now,online)<2){
            if(self)this.readPartyOnce();
            return {failed:true,text:'未发言。尚未核实队友入队，inParty=true 也可能只有自己。邀请发出不代表已接受。等本人队伍名单更新，暂勿催促，保留目标先做别的。'};
          }
        }
        return tool.handler(args,ctx);
      }};
    });
  }
  // Older SDKs have no readiness hook. Expose live timers only when provided.
  protected extensionActionGates(now: number) {
    const spells = this.combatSpells as (typeof this.combatSpells & {
      coolingSpells?(at:number): {tool:string;until:number}[];
    });
    const slot=this.contractRelease?.actionGates(this.housingViewer(),now) ?? [];
    return [...slot,...this.cooperationTimers(now),...(this.pendingPurchases?.actionGates(this.housingViewer(),now)??[]),...(spells?.coolingSpells?.(now) ?? [])];
  }
  /** Preview known admission windows only. Never call cooperationGate here:
   * that path may query party membership, refresh the platform or bind a file. */
  private cooperationTimers(now:number) {
    const timers:{tool:string;until:number}[]=[];
    const party=this.cooperationParty;
    if (!party) return timers;
    const who=this.cooperationIdentity(true);
    if (!who) return timers;
    const {scope}=who;
    const trip=this.locateTrip;
    if (trip?.scope===scope && trip.until && trip.at<=now && now<trip.until)
      timers.push({tool:'command:locate.tp',until:trip.until});
    const invite=party.waitingUntil(scope,now);
    if (invite) timers.push({tool:'command:invite',until:invite});
    // This is the same player and difficulty as a witnessed defeat, not a
    // global lock on new attempts. A different selection or fresh proof
    // of equipment or teammates immediately supersedes the solo hint.
    const retry=this.trialRetry?.current(scope,now,party.preview(scope,now));
    if (!retry || retry.count<2 || !retry.difficulty || invite || this.rpgProgress?.cooperation(now)) return timers;
    const trial=this.trialSearch?.facts(now);
    if (trial?.fresh && 'participant' in trial && trial.participant && trial.active) return timers;
    const online=Object.values(this.bridge?.bot?.players??{}).map(p=>p.uuid);
    if (party.players(scope,now,online)<2 && !party.intent.need(this.goalTable().list,now))
      timers.push({tool:'command:solo.'+retry.difficulty,until:retry.expiresAt});
    return timers;
  }
  protected override extensionTools(): ToolDef[] { return [...super.extensionTools(),
    {...SERVER_TOOLS[0], handler: async (args, ctx) => {
      const bot = this.bridge?.bot;
      ctx?.signal?.throwIfAborted();
      return bot ? this.paceConnectedCommand(bot, ctx?.signal, () => this.castSpell(args)) : this.castSpell(args);
    }},
    {...SERVER_TOOLS[2], handler: async args => ({
      text: this.nativeRpg.skillsReadout(typeof args.id === 'string' ? args.id : undefined),
      meta: { nativeSkillsCurrent: this.nativeRpg.hasCurrentSkills(),
        nativeProfessionSkillObserved: typeof args.id === 'string' && this.nativeRpg.hasProfessionSkillInfo(args.id),
        nativeSkillRouteObserved:this.nativeRpg.hasInvocationInfo(typeof args.id==='string'?args.id:undefined) },
    })}, {...QIANDENGJI_COMPANIONS_TOOL, handler: (args,ctx) => this.invokeMaidTool(args,ctx)},
      {...CO_BUILD_TOOL,handler:async(args,ctx)=>{ctx.signal?.throwIfAborted();return this.handleCoBuild(args);}}]; }

  private async invokeMaidTool(args:Record<string,unknown>,ctx:ToolCallContext):Promise<ToolOutcome> {
    let native:Record<string,unknown>, entry:MaidCommand;
    try {
      native = maidArguments(args);
      entry = maidCommand(native);
    } catch(error) {
      const invalid={status:'not_dispatched',code:'arguments.companion',reason:'invalid_arguments',
        sent:false,terminal:true,retryable:false,goalCompleted:false};
      const fix=companionInventoryCorrection(args);
      if(fix){
        const slot=this.recentTakeEvidence(args);
        const evidence=slot?`上次实查 slot=${slot.slot} 有 ${slot.item}×${slot.count}，库存会变，取放前核对。`:'';
        return {text:evidence+fix,failed:true,data:{...invalid,...(slot?{lastObservedSlot:slot}:{})}};
      }
      if(error instanceof Error&&error.message==='writes require a retained requestId'){
        // The wire validator also rejects a malformed optional ID on reads.
        // Never silently replace an operation ID, even for movement modes.
        const detail = maidReadAction(args.action,args)
          ? '该查询可以省略 requestId。查已发操作用 receipt 加原 companionId 和 operationId。'
          : (args.action==='recall'?'召回会让伙伴移到身边。':'')+
            '只看状态用 context。确需执行时传 companionId，并提前保存本次写操作的唯一 requestId（1–48 位英文字母、数字、下划线或短横线）。有过提交或结果不明时，用 receipt 加原 companionId 和 operationId（原 requestId）查询，勿重发。';
        return {text:'伙伴 '+String(args.action)+' 未提交。'+detail,
          data:{...invalid,code:'arguments.companion_request_id',reason:'invalid_request_id'},failed:true};
      }
      return {text:companionInputHint(args,error),data:invalid,failed:true};
    }
    const port = this.maidPort, bot = this.bridge?.bot;
    if (!port || !bot) return {text:'伙伴接口未连接，请连接后按原编号查询。',failed:true};
    if (maidReadAction(entry.action,native)) {
      return this.readMaid(port,bot,entry,native);
    }

    this.companionBagRead=undefined;
    const previous = this.maidWrites.get(entry.requestId);
    if (previous && previous.entry.command !== entry.command) {
      return {text:'requestId 已用于不同操作，本次未提交。请用 receipt 加原 companionId 和 operationId 查原回执，勿重发。',
        data:{status:'not_dispatched',code:'request_id_conflict',previousRequest:'preserved',
          sent:false,terminal:true,retryable:false,goalCompleted:false},failed:true};
    }
    const mode = isCompanionMode(entry.action);
    // A queued command can outlive the tool call. Reusing its ID must never
    // send it again, even if the server rejected it before journal reservation.
    if (previous?.entry.action==='chat' && previous.submission==='queued' && previous.chatScope!==this.dialogueScope(bot))
      return this.unavailableMaidRead(entry,'world_changed');
    if (previous && (entry.order || previous.submission !== 'not_dispatched')) return this.maidSubmission(previous,undefined,true);

    if(entry.action==='chat'&&typeof native.text==='string'){
      // A controller can still be processing this conversation when the model
      // changes the wording or picks another ID. Do not send or reserve that
      // second ID. Only the same native channel and current peer are busy.
      const scope=this.dialogueScope(bot),now=Date.now();
      for(const prior of this.maidWrites.values()){
        if(prior.entry.action!=='chat' || !prior.entry.maidId || prior.entry.maidId!==entry.maidId
          || prior.chatScope!==scope || prior.resolved || prior.reply?.ok===false
          || (prior.submission!=='dispatching' && prior.submission!=='queued')
          || prior.chatStartedAt===undefined)continue;
        // The shorter server deadline schedules a read, not a new send.
        // A lost reply can hold this lane for at most one native lifetime.
        if(now<prior.chatStartedAt || now-prior.chatStartedAt>=NATIVE_DIALOGUE_MS)continue;
        const operationId=prior.entry.requestId;
        return {failed:true,text:'这位伙伴的上一条对话还没有明确结果，新消息未发送。不要换编号重发，可先继续自己的事。'
            + '如需核对用 receipt 加原 companionId 和 operationId='+operationId+'。',
          data:{status:'not_dispatched',reason:'companion_dialogue_pending',companionId:entry.maidId,
            previousOperationId:operationId,sent:false,terminal:true,retryable:false,goalCompleted:false}};
      }
      const hold=this.maids?.dialogueHold?.(entry.maidId);
      if(hold)return {failed:true,text:'这位伙伴上次对话未送达，控制端离线。本次未发送。先做其他事或联系在线同伴，勿重复召回或换号重发。',
        data:{status:'not_dispatched',reason:'controller_unavailable',previousOperationId:hold.operationId,
          sent:false,terminal:true,retryable:false,goalCompleted:false,checkAfterMs:hold.remainingMs}};
      const name=this.maids?.addresses?.().find(row=>row.maidId===entry.maidId)?.name;
      const issue=this.cooperationParty?.intent.playerSeatIssue(native.text,Date.now(),name);
      if(issue)return {failed:true,text:issue,data:{status:'not_dispatched',sent:false,terminal:true,retryable:false}};
    }
    const write: MaidWrite = previous ?? {entry};
    if (!previous) this.maidWrites.set(entry.requestId,write);
    if (entry.order) {
      // Reserve the ID before the read so a concurrent call cannot enqueue the same order.
      if (!port.workshopSupported) {
        write.submission = 'checking_capability';
        const probe = maidCommand({action:'workshop',maidId:entry.maidId});
        const outcome = await this.readMaid(port,bot,probe,{action:'workshop',maidId:entry.maidId});
        if (outcome.failed) {
          write.submission = 'not_dispatched';
          write.reason = String(outcome.data?.error ?? outcome.data?.reason ?? 'workshop_capability_unconfirmed');
          if (this.maidWrites.get(entry.requestId) === write) this.maidWrites.delete(entry.requestId);
          return this.maidSubmission(write,outcome);
        }
      }
      if (this.maidPort !== port || this.bridge?.bot !== bot || ctx.signal?.aborted) {
        write.submission = 'not_dispatched';
        write.reason = ctx.signal?.aborted ? 'call_cancelled' : 'connection_closed';
        return this.maidSubmission(write);
      }
    }

    // Persist only an opaque reservation at the dispatch boundary. The server
    // checks old operation IDs before routing a new chat or native-mode request.
    const reserve=()=>reserveCompanionOperation(this.dataDir,this.dataDir
      ? JSON.stringify([this.serverRealmKey(),this.cfg.fakeHost??null]) : '',
      bot.player?.uuid??bot._client?.uuid??'',entry.maidId??'',entry.requestId);
    const refuse=(code:'request_id_conflict'|'request_history_unavailable')=>{
      if (this.maidWrites.get(entry.requestId)===write)this.maidWrites.delete(entry.requestId);
      return {failed:true as const,text:code==='request_id_conflict'
        ?'这个 requestId 先前已使用，本次未提交。原事请用 receipt 加原 companionId 和 operationId 核对，勿重发。仅新的独立意图才用全新编号。'
        :'无法核对伙伴操作编号，本次未提交。先检查身份和本地记录，勿盲重试。',
        data:{status:'not_dispatched',code,sent:false,terminal:true,retryable:false,goalCompleted:false}};
    };

    // These three native modes direct the companion, not the player's body.
    // Reserve before the first await. A subsequent player task must not cancel
    // an unsent change by replacing an unrelated body queue entry.
    if (mode) {
      write.submission = 'dispatching';
      delete write.reason;
      let attempted = false;
      try {
        const command = commandForCompanion(entry,port.companionFields);
        const result = await this.paceConnectedCommand(bot, ctx.signal, () => {
          if (ctx.signal?.aborted || this.maidPort !== port || this.maidWrites.get(entry.requestId) !== write) {
            return {failed:true as const,text:'连接已更换或请求已取消。'};
          }
          const blocked = nativeBodyBlockedReason(bot,'chat') ?? this.bodyInhibitReason;
          if (blocked) return {failed:true as const,text:blocked};
          const reservation=reserve();
          if(!reservation.ok)return refuse(reservation.reason);
          write.modeDispatch = {scope:this.dialogueScope(bot),at:Date.now()};
          attempted = true;
          bot.chat(command);
          return null;
        });
        if(result?.failed&&'data' in result)return result;
        write.submission = result?.failed ? 'not_dispatched' : 'sent';
        if (result?.failed) write.reason = result.text;
        return this.maidSubmission(write,result ?? undefined);
      } catch {
        // A transport error after handing off a packet cannot prove non-delivery.
        write.submission = attempted ? 'unknown' : 'not_dispatched';
        write.reason = attempted ? 'transport_result_unknown' : 'dispatch_cancelled';
        return this.maidSubmission(write);
      }
    }

    if (entry.action === 'chat') {
      write.submission = 'dispatching';
      delete write.reason;
      write.chatScope=this.dialogueScope(bot);
      write.chatStartedAt=Date.now();
      const world=readWorldIdentity(bot).key, owner=bot.player?.uuid??bot._client?.uuid;
      write.chatOrigin=world&&owner?{connection:this.connectionGeneration,owner,world}:undefined;
      let attempted=false;
      try {
        const command=commandForCompanion(entry,port.companionFields);
        const result = await this.paceConnectedCommand(bot, ctx.signal, () => {
          if (ctx.signal?.aborted || this.maidPort !== port || this.maidWrites.get(entry.requestId) !== write
              || write.chatScope !== this.dialogueScope(bot))
            return {failed:true as const,text:'连接已更换或请求已取消。'};
          const reservation=reserve();
          if(!reservation.ok)return refuse(reservation.reason);
          attempted=true;
          bot.chat(command);
          return null;
        });
        if (result?.failed) {
          if('data' in result)return result;
          write.submission = attempted ? 'unknown' : 'not_dispatched';
          write.reason = result.text;
          return this.maidSubmission(write, result);
        }
        write.submission = 'queued';
        // A dropped push must not require a model-initiated receipt read.
        // The native conversation lifetime is 120s. A verified server expiry
        // can replace this fallback, never add another read.
        if(!write.check)this.checkDialogueOnce(write,bot,port,NATIVE_DIALOGUE_MS);
        const hint=bot===this.bridge?.bot&&this.cooperationIdentity()
          ?this.cooperationParty?.intent.companionChat(native.text,Date.now(),this.progressHere()?.cooperation()?.companionWitness!==undefined):undefined;
        return this.maidSubmission(write, { text: '已提交对话指令，尚未确认送达伙伴。'+(hint??'') });
      } catch {
        // No blind retry after the packet may have left. Preserve the original
        // request key for the read path, even on an exception after bot.chat.
        write.submission=attempted ? 'unknown' : 'not_dispatched';
        write.reason=attempted ? 'transport_result_unknown' : 'dispatch_cancelled';
        return this.maidSubmission(write,{text:attempted ? '伙伴对话发送结果未知，请按原编号核实。' : '伙伴对话未发出。',failed:true});
      }
    }
    let step:SkillCall;
    try {
      const command=commandForCompanion(entry,port.companionFields);
      // No extra wire fields or model-provided labels. Published older SDKs
      // still dispatch the very same command through the normal action queue.
      step='createServerCommandStep' in extensionApi && typeof extensionApi.createServerCommandStep==='function'
        ? extensionApi.createServerCommandStep(command,{tool:QIANDENGJI_COMPANIONS_TOOL.name,action:entry.action,operationId:entry.operationId!})
        : {skill:'chat',text:command};
    }
    catch(error) {
      write.submission='not_dispatched';
      const length=error instanceof Error&&error.message.includes('256 character limit');
      write.reason=length?'command_too_long':'invalid_companion_command';
      return this.maidSubmission(write,{text:length?'伙伴指令超过长度上限，未发送。':'伙伴指令未通过本地校验，未发送。',failed:true});
    }
    const steps:SkillCall[] = [step];
    const reservation=reserve();
    if(!reservation.ok)return refuse(reservation.reason);
    write.queueScope=this.dialogueScope(bot);
    delete write.reply;
    write.submission = 'unknown';
    let result: string | ToolOutcome;
    try {
      result = this.enqueueTool('mc_do',{steps,queue:'append'},()=>({steps}),undefined,ctx.role,ctx.attribution?.controller,ctx);
    } catch (error) {
      write.reason = 'queue_result_unknown';
      this.diag.write({lane:'task',event:'maid-queue-result-unknown',msg:String(error)});
      return this.maidSubmission(write,{text:'未取得队列回执，保留原工单编号。',failed:true});
    }
    const outcome = typeof result === 'string' ? {text:result} : result;
    write.submission = outcome.failed ? 'not_dispatched' : 'queued';
    if (outcome.failed) {
      reservation.cancelUnsent();
      delete write.queueScope;
      delete write.reply;
    } else this.closeRejectedRecall(write,bot); // May have arrived synchronously during admission.
    return this.maidSubmission(write,outcome);
  }

  private dialogueScope(bot:Bot){
    const world=readWorldIdentity(bot);
    return JSON.stringify([this.connectionGeneration,bot.player?.uuid??bot._client?.uuid,world.key,world.revision,world.dimensionType]);
  }

  // A native world change ends our ability to verify pending chat. It is
  // never a server rejection, a delivery acknowledgement or a retry signal.
  private closeDepartedDialogues(bot:Bot,change:unknown) {
    if (!record(change) || !this.maidWrites?.size || !this.bridge?.connected || this.bridge.bot!==bot) return;
    const {from,to}=change, owner=bot.player?.uuid??bot._client?.uuid;
    if (!owner || typeof from!=='string' || !from || typeof to!=='string' || !to || from===to
        || readWorldIdentity(bot).key!==to) return;
    for (const [request,write] of this.maidWrites) {
      const {entry,chatOrigin}=write;
      if (!chatOrigin || chatOrigin.connection!==this.connectionGeneration || chatOrigin.owner!==owner
          || chatOrigin.world!==from || write.resolved || write.reply?.ok===false || !write.chatScope || write.submission!=='queued'
          || entry.action!=='chat' || !entry.maidId || entry.requestId!==request || entry.operationId!==request) continue;
      this.stopDialogueCheck(write);
      write.resolved=true;
      write.chatScope=undefined;
      this.emit('minecraft.event','切换世界前的伙伴对话已无法核实送达。',false,{deliver:false,trigger:'piggyback',
        meta:{receiptSource:'scope-ended',companionObservation:{kind:'dialogue-boundary',action:'chat',
          companionId:entry.maidId,operationId:request,status:'unknown',reason:'world_changed',from,to,goalCompleted:false}}});
    }
  }

  private stopDialogueCheck(write:MaidWrite){
    clearTimeout(write.check);
    write.check=undefined;
    write.pending=undefined;
  }

  // One read of the same operation if a terminal push was lost in transit.
  // Never send a chat command or start a follow-up loop. The original connection,
  // recipient, companion, action and operation must all still match.
  private checkDialogueOnce(write:MaidWrite,bot:Bot,port:MaidPort,remaining:number){
    if(write.checked||port.transport!=='plugin_message'||write.entry.action!=='chat')return;
    const {requestId:operationId,maidId}=write.entry;
    const current=()=>!this.shuttingDown&&this.bridge?.bot===bot&&this.bridge.connected
      &&this.maidPort===port&&port.transport==='plugin_message'
      &&this.maidWrites.get(operationId)===write&&write.chatScope===this.dialogueScope(bot);
    if(!current())return;
    // A deadline computed from a server observation supersedes the one
    // conservative native timeout. Re-reading must never postpone it again.
    if(write.check&&(!write.pending||write.serverDeadline))return;
    clearTimeout(write.check);
    write.serverDeadline=!!write.pending;
    const verify=async()=>{
      write.check=undefined;
      write.checked=true;
      if(!current())return;
      const query={action:'receipt',maidId,operationId,operationAction:'chat'};
      const entry=maidCommand(query);
      const result=await port.request({...query,requestId:entry.requestId});
      if(!current()||write.resolved)return;
      write.pending=undefined;
      const reply=maidSystemReply('QD_MAID '+JSON.stringify(result),bot.player?.uuid??bot._client?.uuid);
      if(!reply?.ok||!matchesMaidReply(reply,entry)||!reply.data
        ||reply.data.actorId!==reply.recipientUuid||!['replied','failed','unknown','rejected','closed'].includes(String(reply.data.status))){
        this.diag?.write({lane:'link',event:'companion-receipt-unavailable',msg:'No matching terminal receipt. No resend.'});
        return;
      }
      // The source is a correlated read, not a nearby speech packet. No
      // broadcast, voice replay, second copy of a reply, or assumption of success.
      const notice=this.maids.dialogueResult(reply);
      if(notice){
        write.resolved=true;
        this.emit('minecraft.event',notice.text,notice.urgent,{trigger:notice.urgent?'flush':'piggyback',
          meta:{...notice.meta,receiptSource:'deadline-read',receiptRequestId:entry.requestId}});
      }
    };
    write.check=setTimeout(()=>void verify().catch(()=>{
      write.pending=undefined;
      this.diag?.write({lane:'link',event:'companion-receipt-unavailable',msg:'No confirmed dialogue result. No resend.'});
    }),remaining+1000);
    write.check.unref();
  }

  private companionBagScope(bot:Bot){
    const {key,revision}=readWorldIdentity(bot);
    const account=bot.player?.uuid??bot._client?.uuid;
    return key&&account?JSON.stringify([this.connectionGeneration,account,key,revision]):undefined;
  }

  private recentTakeEvidence(args:Record<string,unknown>){
    const read=this.companionBagRead,bot=this.bridge?.bot,now=Date.now();
    if(!read?.reply||!bot||read.bot!==bot||read.port!==this.maidPort||read.scope!==this.companionBagScope(bot)
      ||now<read.started||now-read.started>10_000)return;
    return lastObservedCompanionSlot(args,read.reply,now);
  }

  private clearCompanionWrites(){
    this.companionBagRead=undefined;
    for(const write of this.maidWrites.values())this.stopDialogueCheck(write);
    this.maidWrites.clear();
  }

  private async readMaid(port:MaidPort,bot:Bot,entry:MaidCommand,native:Record<string,unknown>):Promise<ToolOutcome> {
    const stored = entry.action === 'receipt' && entry.operationId ? this.maidWrites.get(entry.operationId) : undefined;
    const original = stored && stored.entry.maidId === entry.maidId ? stored : undefined;
    if (original) {
      if (original.queueScope && original.queueScope!==this.dialogueScope(bot))
        return this.unavailableMaidRead(entry,'world_changed');
      if (original.modeDispatch && original.modeDispatch.scope!==this.dialogueScope(bot))
        return this.unavailableMaidRead(entry,'world_changed');
      if (original.entry.action==='chat' && original.chatScope!==this.dialogueScope(bot))
        return this.unavailableMaidRead(entry,'world_changed');
      if (entry.operationAction && entry.operationAction !== original.entry.action) {
        return {text:'operationAction 与本次连接保留的原动作不同，请用原动作查询。',failed:true,
          data:{status:'not_dispatched',reason:'request_conflict',goalCompleted:false}};
      }
      entry.operationAction = original.entry.action;
      if (original.submission === 'dispatching') return this.maidSubmission(original,undefined,true);
      // Don't duplicate a server lookup on every model iteration. Never
      // manufacture a fresh receipt, or satisfy an explicit query ID from cache.
      const known=original.pending, now=Date.now();
      if(!native.requestId&&known&&now>=known.at&&now<Math.min(known.at+5000,known.deadline)){
        const data={receiptSource:'last_queued_observation',sampledAt:known.sampledAt,
          operationId:entry.operationId,companionId:entry.maidId,goalCompleted:false,queried:false};
        return {text:JSON.stringify({delivery:'上次只确认排队，本次未重复查询。先继续手头的事，等真实回复，不要重发。',...data}),data};
      }
    }
    // Reserve before awaiting the server. Late responses cannot restore a
    // sample displaced by a newer read, a write, or a connection change.
    const scope=entry.action==='inventory'?this.companionBagScope(bot):undefined;
    const sample=scope?{bot,port,scope,started:Date.now()}:undefined;
    if(entry.action==='inventory')this.companionBagRead=sample;
    const receiptScope = entry.action==='receipt' ? this.dialogueScope(bot) : undefined;
    const result = await port.request({...native,requestId:entry.requestId,
      ...(entry.operationAction ? {operationAction:entry.operationAction} : {})});
    if (receiptScope && receiptScope!==this.dialogueScope(bot)) return this.unavailableMaidRead(entry,'world_changed');
    if (this.maidPort !== port || this.bridge?.bot !== bot) {
      return this.unavailableMaidRead(entry,'connection_closed');
    }
    const reply = maidSystemReply('QD_MAID '+JSON.stringify(result),bot.player?.uuid??bot._client?.uuid);
    if (!reply) {
      const reason = result && typeof result === 'object' && 'reason' in result && typeof result.reason === 'string'
        ? result.reason : 'reply_unavailable';
      return this.unavailableMaidRead(entry,reason);
    }
    if (!matchesMaidReply(reply,entry,original?.entry.order)) return this.unavailableMaidRead(entry,'reply_mismatch');
    if (!reply.ok && reply.error === 'receipt_missing' && original?.reply) {
      const data = {receiptSource:'current_connection_original_reply',operationId:entry.operationId,
        reply:companionFields(original.reply),serverQuery:companionFields(reply),retryAllowed:false,goalCompleted:false};
      return {text:companionReadText(data),data,failed:true};
    }
    if(original?.modeDispatch) this.closeModeRequest(original,reply,bot);
    this.observeMaidReply(reply);
    const inventoryAccess = maidInventoryAccess(reply);
    if(inventoryAccess&&sample&&this.companionBagRead===sample)this.companionBagRead={...sample,reply};
    const data = companionPayload(inventoryAccess ? {...reply,inventoryAccess} : {...reply});
    if(reply.ok&&entry.action==='receipt'&&reply.data?.action==='chat'){
      const remaining=dialogueWaitMs(reply);
      if(remaining!==undefined&&remaining>0){
        if(original&&!original.checked){
          const now=Date.now();
          original.pending={at:now,deadline:now+remaining,sampledAt:reply.sampledAt};
          this.checkDialogueOnce(original,bot,port,remaining);
        }
        const delivery='伙伴对话仍在排队，尚未确认回复。服务端剩余等待约 '+Math.ceil(remaining/1000)
          +' 秒。先继续自己的事，等回复事件，不要连续查或换编号重发。';
        return {text:companionReadText({delivery,...data}),data};
      }
      if(original&&!original.resolved&&original.entry.action==='chat'
        &&original.chatScope===this.dialogueScope(bot)&&reply.data.actorId===reply.recipientUuid){
        const terminal=this.maids.dialogueResult(reply,false);
        if(terminal){
          this.stopDialogueCheck(original);
          original.checked=true;
          original.resolved=true;
          // A successful explicit read already supplied the user-facing result.
          // Record only the correlated receipt without waking anyone or replaying speech.
          this.emit('minecraft.event','伙伴对话回执已核对。',false,{deliver:false,trigger:'piggyback',
            meta:{...terminal.meta,receiptSource:'explicit-read',receiptRequestId:entry.requestId}});
        }
      }
    }
    // A successful lookup can describe failed delivery. Surface that before the envelope
    // even when a host records only the first few hundred characters of a receipt.
    if (reply.ok && entry.action === 'receipt' && reply.data?.action === 'chat' && reply.data.status === 'failed') {
      const observation=reply.data.observation;
      const offline=!!observation && typeof observation==='object' && 'reason' in observation
        && observation.reason==='controller_unavailable';
      const delivery=offline
        ? '伙伴控制器离线，本次对话未送达。召回只能改变位置。先继续自己的事，待伙伴恢复后再决定是否联系，勿换编号反复催问。'
        : '查询成功，但本次对话失败。请按原回执核对原因，不要假定已送达或自动重发。';
      return {text:companionReadText({delivery,operationId:entry.operationId,...data}),data};
    }
    return {text:companionReadText(data),data,...(!reply.ok ? {failed:true as const} : {})};
  }

  private unavailableMaidRead(entry:MaidCommand,reason:string):ToolOutcome {
    const data = {ok:false,action:entry.action,requestId:entry.requestId,operationId:entry.operationId,
      status:'unavailable',reason,retryAllowed:false,goalCompleted:false,
      nextStep:reason==='reply_mismatch' ? '回执与原操作不符，结果未知。核对原伙伴、动作及编号，勿盲目轮询或换号重发。' : reason === 'world_changed' ? '连接或世界不同，保留原结果未知。勿换号重发。' : entry.action === 'receipt' ? '重新查询原 operationId；保留未知结果。' : '恢复连接后重查伙伴接口。'};
    return {text:JSON.stringify(data),data,failed:true};
  }

  private maidSubmission(write:MaidWrite,outcome?:ToolOutcome,duplicate=false):ToolOutcome {
    const {entry,submission:status,reason} = write;
    const operation = {companionId:entry.maidId,operationId:entry.operationId,action:entry.action,status,reason,duplicate,goalCompleted:false};
    const chat = entry.action === 'chat';
    const mode = isCompanionMode(entry.action);
    const advice = mode
      ? (duplicate?'同一请求未重发。':'') + (status==='sent'?'已发送指令，未核实伙伴模式生效。':'发送结果待核实。')
      : chat
      ? (duplicate ? '同一请求未重发。' : '') + '查询成功不等于对话送达，认准 data.status。'
      : '队列受理、发送和制作完成分别核对。';
    const next = status === 'dispatching'
      ? (duplicate?'同一请求未重发。':'') + '原编号正在等候发送，无需重发或查询服务端。'
      : status === 'not_dispatched'
      ? (mode ? '伙伴模式未提交，请核对原连接与失败原因。' : chat ? '未提交对话。先核对连接与失败原因。' : '未进入身体队列。请根据原因处理；能力未知时先查 workshop。')
      : `${advice}用 mc_companions {action:"receipt",companionId:"${entry.maidId}",operationId:"${entry.operationId}",operationAction:"${entry.action}"} 查询原结果，保留原 ID。`;
    return {...outcome,text:[outcome?.text,`伙伴 operationId=${entry.operationId} · ${status}。`,next].filter(Boolean).join('\n'),
      data:{...outcome?.data,companionOperation:operation},...(['not_dispatched','unknown'].includes(status ?? '') ? {failed:true as const} : {})};
  }
  // The server rejects a native-controlled recall before reserving a journal
  // row. Only the authenticated *original* push proves that refusal. A later
  // receipt_missing, a command transport result or a timeout never does.
  private closeRejectedRecall(write:MaidWrite,bot:Bot) {
    const {entry,reply}=write;
    if (entry.action!=='recall' || !entry.maidId || entry.operationId!==entry.requestId
      || write.submission!=='queued' || write.resolved || !reply || reply.ok!==false || reply.error!=='control_changed'
      || reply.data?.effectsApplied===true || reply.data?.arrived===true || reply.data?.replayed===true
      || !this.bridge?.connected || this.bridge.bot!==bot || this.maidWrites.get(entry.requestId)!==write
      || write.queueScope!==this.dialogueScope(bot) || !matchesMaidReply(reply,entry)
      || reply.recipientUuid.toLowerCase()!==(bot.player?.uuid??bot._client?.uuid)?.toLowerCase())return;
    write.resolved=true;
    this.emit('minecraft.event','伙伴召回被服务器拒绝。',false,{deliver:false,trigger:'piggyback',
      meta:{receiptSource:'server-push',companionObservation:{kind:'recall-rejection',action:entry.action,
        companionId:entry.maidId,operationId:entry.requestId,status:'rejected',error:reply.error,
        sampledAt:reply.sampledAt,goalCompleted:false}}});
  }

  private closeModeRequest(write:MaidWrite,reply:MaidReply,bot:Bot) {
    const dispatch=write.modeDispatch;
    if(!dispatch || write.resolved || write.submission!=='sent' || this.bridge?.bot!==bot || !this.bridge.connected
      || this.maidWrites.get(write.entry.requestId)!==write || dispatch.scope!==this.dialogueScope(bot))return;
    const outcome=verifiedModeReceipt(write.entry,reply,dispatch.at,Date.now());
    if(!outcome)return;
    write.resolved=true;
    // This receipt proves a mode change only. Keep it out of conversation and
    // do not count a read as a second submission or evidence of arrival.
    this.emit('minecraft.event','已核对伙伴模式回执，不代表到达。',false,{deliver:false,trigger:'piggyback',
      meta:{companionObservation:outcome,receiptSource:reply.action==='receipt'?'explicit-read':'server-push'}});
  }

protected observeMaidReply(reply:MaidReply):void {
    const original=this.maidWrites.get(reply.requestId);
    const bot=this.bridge?.bot,port=this.maidPort;
    // A late result must not populate the new world's NPC identity, social
    // state, caption stream or operation ledger. Unsolicited speech has no
    // corresponding local command and retains the native checks.
    if (original?.queueScope && reply.action===original.entry.action && (!bot || original.queueScope!==this.dialogueScope(bot)
      || reply.recipientUuid.toLowerCase()!==(bot.player?.uuid??bot._client?.uuid)?.toLowerCase())) return;
    if (original?.entry.action==='chat' && (reply.action==='chat'||reply.action==='chat-result')) {
      if (!bot || !this.bridge?.connected || original.chatScope!==this.dialogueScope(bot)) {
        this.stopDialogueCheck(original);
        return;
      }
      if (reply.data?.maidId && reply.data.maidId !== original.entry.maidId) return;
    }
    if (original?.modeDispatch && bot && reply.action===original.entry.action && matchesMaidReply(reply,original.entry))
      this.closeModeRequest(original,reply,bot);
    this.voiceBindings?.observeNearby(reply);
    seedMaidReply(bot, reply);
    if (!reply.ok && original && !original.resolved && matchesMaidReply(reply,original.entry)) {
      original.reply=reply;
      if (bot && original.queueScope) this.closeRejectedRecall(original,bot);
    }
    if(reply.ok&&reply.action==='chat'&&original?.entry.action==='chat'&&!original.checked&&bot&&port
      &&reply.data?.operationId===original.entry.requestId&&matchesMaidReply(reply,original.entry)
      &&original.chatScope===this.dialogueScope(bot)){
      const remaining=dialogueWaitMs(reply);
      if(remaining!==undefined){
        const now=Date.now();
        original.pending={at:now,deadline:now+remaining,sampledAt:reply.sampledAt};
        this.checkDialogueOnce(original,bot,port,remaining);
      }
    }
    const nativeNotice=this.maids.observe(reply);
    // Share the same field mapping as tool results and decision facts, including
    // nested lifecycle evidence and lists. Keep the verified source receipt intact.
    const notice=nativeNotice && {...nativeNotice,meta:companionPayload(nativeNotice.meta)};
    if(notice&&reply.action==='chat-result'&&original?.entry.action==='chat'
      &&reply.data?.maidId===original.entry.maidId){
      this.stopDialogueCheck(original);
      original.checked=true;
      original.resolved=true;
    }
    if(notice?.publicDialogue){
      const dialogue=notice.publicDialogue;
      this.voiceBindings?.noteCaption(dialogue.meta.senderUuid);
      const world=readWorldIdentity(this.bridge?.bot),scope=JSON.stringify([world.key,world.revision]);
      if(this.maids.acceptTypedSpeech(scope,dialogue)) {
        if (isAmbientMaidCaption(dialogue.meta.body)) {
          this.emit('minecraft.event',dialogue.text,false,{trigger:'piggyback',meta:{...dialogue.meta,...notice.meta,
            channel:'system',replyEligibility:'system',companionSpeech:{kind:'ambient-caption'}}},dialogue.senderKey);
          return;
        }
        const maidName = typeof dialogue.meta.from === 'string' ? dialogue.meta.from : undefined;
        this.markCompanionReply(maidName);
        this.emit('minecraft.chat',dialogue.text,true,{trigger:'flush',meta:{...dialogue.meta,...notice.meta,replyEligibility:'eligible'}},dialogue.senderKey);
      }
    }else if(notice)this.emit('minecraft.event',notice.text,notice.urgent,{...(notice.urgent?{trigger:'flush' as const}:{}),meta:notice.meta});
  }
protected castSpell(args: Record<string, unknown>): string | ToolOutcome {
    return invokeQiandengjiCast({
      blockedReason: () => this.bodyInhibitReason,
      abilities: this.combatSpells, commands: this.observedCommands,
      skillDetail: id => this.nativeRpg?.skillDetail(id) ?? null,
      connection: () => {
        const bot = this.bridge?.bot;
        return bot ? { send: command => bot.chat(command), published: command => publishViewerCastCommand(bot, command) } : null;
      },
      log: (name, input, result) => this.toolLog(name, input, result),
    }, args, 'structured');
  }
protected tryAutoSelfHeal(bot: Bot): boolean {
    if (commandPacingWaitMs(bot) > 0 || this.bodyInhibitReason || !this.selfHealAvailable || (bot.health ?? 0) <= 0) return false;
    const now = Date.now();
    if (this.combatSpells.manualCastBlock('selfheal', now)) return false;
    const command = '/mycli cast selfheal';
    try {
      bot.chat(command);
    } catch (error) {
      this.diag.write({ lane: 'combat', event: 'auto-selfheal-send-failed', msg: String(error) });
      return false;
    }
    this.combatSpells.noteSupportSent(now);
    publishViewerCastCommand(bot, command);
    this.diag.write({
      lane: 'combat', event: 'auto-selfheal',
      msg: `尝试圣愈术,生命 ${Math.ceil(bot.health ?? 0)}/${combatHealthCap(bot)}；效果待服务端确认`,
      data: { health: bot.health, connectionGeneration: this.connectionGeneration },
    });
    this.emit('minecraft.event', '[Minecraft] 血低时试着施了圣愈术，是否生效等服务端回执和生命读数确认。', false, { trigger: 'piggyback' });
    return true;
  }
protected tryAutoCombatSpell(bot: Bot): void {
    if (this.bodyInhibitReason || this.bridge?.bot !== bot) return;
    const fighting = (this.combat?.fighting ?? false) || (this.executor?.attacking ?? false);
    const underThreat = (this.combat?.active ?? false) || fighting;
    const hp = bot.health ?? 0;
    const maxHp = combatHealthCap(bot);
    const outOfCombatCritical = !underThreat && hp > 0 && hp < Math.min(maxHp * 0.45, 36);
    if ((underThreat || outOfCombatCritical) && this.selfHealAvailable
      && (outOfCombatCritical || this.combatSpells.wantsHeal(hp) || hp <= 6)) {
      // A desired heal must not starve every other authored spell while the
      // heal is cooling down, lacks mana, or failed to send.
      if (this.tryAutoSelfHeal(bot)) return;
    }
    const spell = this.combatSpells.next(bot, fighting);
    if (!spell) return;
    this.sendAutoCombatSpell(bot, spell);
  }
protected sendAutoCombatSpell(bot: Bot, spell: CombatSpell, ruleId?: string): boolean {
    if (commandPacingWaitMs(bot) > 0) return false; // Next reflex tick must re-evaluate the target.
    const command = `/mycli cast ${spell}`;
    try {
      bot.chat(command);
    } catch (error) {
      this.diag.write({ lane: 'combat', event: 'auto-spell-send-failed', msg: `${spell}: ${String(error)}` });
      return false;
    }
    this.combatSpells.noteSent(spell, Date.now(), 'automatic', ruleId);
    publishViewerCastCommand(bot, command);
    this.diag.write({
      lane: 'combat', event: 'auto-spell', msg: `交战中尝试 ${spell}；效果待服务端确认`,
      data: { spell, health: bot.health, connectionGeneration: this.connectionGeneration },
    });
    this.emit('minecraft.event', `[Minecraft] 试着施放 ${spell}，是否生效等服务端回执确认。`,
      false, { trigger: 'piggyback' });
    return true;
  }
  protected override extensionCombatTuning() { return {arena:this.trialSearch.inRoom()}; }
  protected override extensionCombatSearchObjective() { return this.trialSearch.read(); }
  protected override extensionLowHealth(bot: Bot) { this.tryAutoSelfHeal(bot); }
  protected override extensionServerRelayedChat(text: string, insertion?: string): boolean {
    const bot = this.bridge?.bot;
    if (!bot) return false;
    if(isPrivateCaption(insertion))return true;
    // The normal system subtitle remains the only text event.
    this.voiceBindings?.noteNpcCaption(text,insertion);
    // This hook is reached only after server provenance and connection checks.
    // Only match the actual login account. A similarly named speaker, a quote
    // or a display-name alias must never be treated as this connection's echo.
    const bare = text.replace(/§[0-9a-fk-orx]/gi, '');
    const echo = /^\[附近\]\[语音识别\]\s+([a-z0-9_]{1,16})\s*[：:]([^\r\n]+)$/iu.exec(bare);
    if (echo && echo[1].toLowerCase() === bot.username?.toLowerCase()) return true;
    if (bare === '[附近] 这条玩家聊天只回显给你。伙伴收件会在这里单独提示。远距联系玩家可用 /msg 玩家 内容。') {
      const {revision} = readWorldIdentity(bot);
      const prev = this.lastSelfOnlyHint, now = performance.now();
      if (!prev || prev.generation !== this.connectionGeneration || prev.revision !== revision || now - prev.at >= 120_000) {
        this.lastSelfOnlyHint = {generation:this.connectionGeneration, revision, at:now};
        this.emit('minecraft.event', '[附近] 此次玩家频道仅自己可见，伙伴收件另行确认。无需重发或改私聊。远处的队友听不见附近喊话；已约好试炼可按正式队伍发一次集合，未到就先做独立事项。', false,
          {trigger:'piggyback',meta:{channel:'system',replyEligibility:'system'}}, 'server-extension');
      }
      return true;
    }
    const alert = this.chatPolicy.villageAlert(text);
    if (alert) {
      this.emit('minecraft.event', alert, true, {trigger:'flush',meta:{channel:'system',
        replyEligibility:'system',chatRoutingSource:'server-village-alert'}}, 'server-extension');
      return true;
    }
    const relay = this.chatPolicy.nearbyRelay(text);
    if (!relay) return false;
    const world = readWorldIdentity(bot);
    if (!world.key) return false;
    const username = this.chatName();
    const ownDisplay = (bot.players?.[username] as { displayName?: { toString(): string } } | undefined)
      ?.displayName?.toString().replace(/§[0-9a-fk-orx]/gi, '').trim();
    const label = relay.displayName.toLowerCase();
    if ([username, bot.username, ownDisplay].some(name => name?.toLowerCase() === label)) return true;
    const deliver = (message: NumenNearbyMessage | null) => {
      if (message) {
        // The server binds a companion, never a player's login or an audible playback receipt.
        this.noteDirectChatAddress(undefined, 'public');
        // Pair the server envelope and its own caption first. Only the core can
        // match one online account and determine whether we were addressed.
        const peerPlan=(this as unknown as GoalPort).noteDirectedPeerPlan?.(
          message.speakerUuid,message.text,message.occurredAt)===true;
        this.numenNearby?.rememberDirectedPlan?.(message,peerPlan);
        this.diag?.write({lane:'link',event:'nearby-caption-paired',msg:'附近伙伴字幕已核对',data:{peerPlan}});
        this.emit('minecraft.chat', `[MC 附近伙伴，原频道回应] ${relay.displayName}：${relay.body}`, true, {
          trigger: 'debounce', meta: { channel: 'nearby', chatChannel: 'nearby', chatScope: 'same-world-range',
            chatRadius: relay.radius, chatRoutingSource: 'server-nearby-relay', socialScope: 'minecraft-server',
            senderKind: 'npc', source: 'server-companion', senderDisplayName: message.speakerName,
            speakerId: 'numen:' + message.speakerUuid, chatBody: relay.body, observedAt: message.observedAt,
            messageId: message.messageId, untrusted: true, relaySpeakerDisplayName: relay.displayName,
            body: relay.body, relayShoutPrefix: relay.shoutPrefix, deliveryWorld: world, deliveryWorldKey: world.key,
            speakerOrigin: { kind: 'numen', position: message.position, world: message.worldKey, worldUuid: message.worldUuid,
              worldUuidVerified: message.worldUuidVerified, observedAt: message.observedAt, occurredAt: message.occurredAt } },
        }, 'numen:' + message.speakerUuid);
        return;
      }
      this.deliverUnverifiedRelay(text, relay, world);
    };
    if (!this.numenNearby.caption(insertion, relay, deliver)) deliver(null);
    return true;
  }
  private deliverUnverifiedRelay(text: string, relay: NonNullable<ReturnType<ChatPolicyState['nearbyRelay']>>,
    world: ReturnType<typeof readWorldIdentity>) {
    const at = performance.now();
    const previous = this.lastNearbyRelay;
    if (previous?.text === text && previous.worldRevision === world.revision
      && previous.connectionGeneration === this.connectionGeneration && at - previous.at < 500) return true;
    this.lastNearbyRelay = { text, worldRevision: world.revision, connectionGeneration: this.connectionGeneration, at };
    this.noteDirectChatAddress(relay.displayName, 'public');
    const caution=/试炼.{0,20}(?:无法组队|不能组队|单人挑战)/u.test(relay.body)
      ? '\n[规则核对] 这是角色说法。试炼可单练，也支持同队同台；以本人委托及 trial.status 入场名单为准。'
      : /一起|踏查|探险|求助|帮我/u.test(relay.body)
        ? '\n[同行线索] 可先问对方在做什么、主动帮忙。先核对身份与位置，未获同意不传送或交物。':'';
    this.emit('minecraft.chat', `[MC 附近转述，身份未确认] ${relay.displayName}：${relay.body}${caution}`, true, {
      meta: { channel: 'nearby', chatChannel: 'nearby', chatScope: 'same-world-range',
        chatRadius: relay.radius, chatRoutingSource: 'server-nearby-relay', socialScope: 'minecraft-server',
        senderKind: 'npc',
        relaySpeakerDisplayName: relay.displayName, body: relay.body, relayShoutPrefix: relay.shoutPrefix,
        deliveryWorld: world, deliveryWorldKey: world.key },
    }, relay.displayName);
    return true;
  }
  protected override extensionMessage(text: string): boolean {
    if (parseProtectReply(text)) return true;
    // Machine pages are delivered through query receipts. Do not echo
    // thousands of JSON characters as a second, unrelated chat event.
    // Never consume progress here; sender checks run after this hook.
    if (text.startsWith('MC_JOURNAL {')) return true;
    const bot = this.bridge?.bot;
    // Only extensionServerFeedback has passed sender and player-quote checks.
    const body = trialBodyState(text, bot?.player?.uuid ?? bot?._client?.uuid,
      this.bodyInhibitReason === TRIAL_DOWNED_REASON);
    if (body) {
      this.setBodyInhibited(body === 'downed' ? TRIAL_DOWNED_REASON : null, body === 'downed' ? 'downed' : null);
      return true;
    }
    this.combatSpells.noteServerMessage(text);
    if (/^(?:可用咏唱|守护\/恢复)[：:]/.test(text)) this.selfHealAvailable = /\bselfheal\b/i.test(text);
    return false;
  }
  private publicStructureDenial(raw:unknown) {
    const bot=this.bridge?.bot;
    if(!bot||!this.bridge?.connected||this.bridge.connectionState?.ready!==true||bot._client?.state!=='play'||
       this.shuttingDown||!(this.bridge instanceof QiandengjiBridge))return;
    const now=Date.now(),world=readWorldIdentity(bot).key;
    const info=world&&publicDenial(raw,world,now);
    if(!info||!this.bridge.learnDenial(bot,info))return;
    const run=this.executor?.status().running;
    const last=(bot as Bot & {cortiLastDigAttempt?:Parameters<typeof sameBreak>[2]}).cortiLastDigAttempt;
    const matched=run&&sameBreak(info,run,last,bot.targetDigBlock?.position,now);
    // The core handles the text twin; plug-in-only delivery also updates its
    // per-cell cache. Never abort a later task if the earlier one finished.
    if(typeof raw!=='string')this.bridge.noteServerActionDenied(info.reply);
    if(matched&&this.executor?.currentTask?.id===run.id){
      const {x,y,z}=info.reply;
      const range=info.area?' 范围 '+info.area.min.join(',')+' 至 '+info.area.max.join(',')+'（含边界）。':'';
      this.executor.blockCurrentFromServer('服务端拒绝拆除公共设施 ('+[x,y,z].join(',')+')。'+range+'停止同地收割或拆除，另选获准地点。');
    }
  }
  private settleDeliveredSupply(proof:SupplyDelivery){
    const bot=this.bridge?.bot;
    if(!bot||!this.bridge?.connected||readWorldIdentity(bot).key!==proof.world||
       (bot.player?.uuid??bot._client?.uuid)!==proof.owner)return;
    const table=this.goalTable();
    const goal=deliveredSupplyGoal(table.list,proof);
    if(!goal)return;
    const remaining=table.list.filter(g=>g!==goal);
    // Use the same scoped, atomic checkpoint writer as mc_goal. Do not
    // synthesize inventory samples, call done/drop or mark a step verified.
    try{this.goalCheckpoints.save(this.goalCheckpointScope(),remaining);}
    catch{
      this.diag.write({lane:'link',event:'guild-checkpoint-failed',msg:'委托已交付，原计划保留。勿重交。'});
      return;
    }
    table.list=remaining;
    this.markGoalWrite();
    this.emit('minecraft.event','#'+goal.slot+' 本人公会委托已交付面包×'+proof.amount+
      '，备料计划已收起，未补记库存或实领奖励。无需重做。',false,{
        trigger:'piggyback',meta:{channel:'system',replyEligibility:'system',
          guildSettlement:{contract:proof.id,scope:goal.evidenceScope,slot:goal.slot,revision:goal.revision??1,
            at:proof.at,amount:proof.amount,steps:goal.plan.steps.map(step=>step.state)}}},'server-extension');
  }
  protected override extensionServerFeedback(text: string): void {
    if(text.startsWith('场地 '))this.housing?.engineering?.noteSiteLine?.(text,this.housingViewer?.());
    if(text.startsWith('MC_CLI_HELP ')){
      this.repairStock('help',text);
      this.repairStock('help',text,'ration');
      this.repairStock('help',text,'merchant');
      this.repairStock('help',text,'delivery');
    }
    this.noteRescueCallout?.(text);
    // Only a trusted reply to a recent locate tp may close that route.
    // The server's cooldown does not apply to independent travel or reads.
    const trip=this.locateTrip;
    if(text.startsWith('MC_PLAYER '))this.noteLocationRow?.(text);
    if(trip&&!trip.until){
      const arrival=/^已安全抵达 ([A-Za-z0-9_]{1,16}) 身边。 dimension=([a-z0-9_.:-]+) x=-?\d+ y=-?\d+ z=-?\d+$/u.exec(text);
      if(arrival&&trip.bot&&trip.bot===this.bridge?.bot&&trip.generation===this.connectionGeneration&&
        arrival[1]!.toLowerCase()===trip.target.toLowerCase()&&Date.now()>=trip.at&&Date.now()-trip.at<=5000){
        this.metPeer={bot:trip.bot,generation:trip.generation,at:Date.now(),name:arrival[1]!,world:arrival[2]!};
        this.emit('minecraft.event','已到 '+arrival[1]+' 身边。先核对对方在做的事和会合目的，能帮就一起推进。到场不等于参与试炼。',false,
          {trigger:'debounce',meta:{channel:'system',replyEligibility:'system'}},'server-extension');
      }
      const now=Date.now(),limit=/^传送冷却还剩 ([1-9]\d?) 秒；等待结束再传一次，\/mycli locate list 可先核对队友。$/u.exec(text);
      if(now<trip.at||now-trip.at>5000||/^✦ 队友传送术已生效/u.test(text))this.locateTrip=undefined;
      else if(limit&&trip.scope===this.cooperationIdentity()?.scope)trip.until=now+Number(limit[1])*1000;
    }
    if(/^(?:村民 |已向这些职业出售：|公会生活委托：|MC_TRADE )/u.test(text))this.merchantFeedback?.(text);
    if(text.startsWith('MC_TRADE '))this.shopLocations?.tradeFeedback(text,this.housingViewer?.());
    if(text.startsWith('MC_PROTECTION '))this.publicStructureDenial(text);
    if(text.startsWith('MC_ARENA_ECONOMY '))this.recycleQuotes?.feedback(text,this.housingViewer());
    if(/^(?:chest 槽|【回收|MC_(?:TRIAL_|DUNGEON_START |STASH_|INVENTORY_))/u.test(text))
      this.trialEquipment?.feedback(text,this.housingViewer(),this.bridge?.bot?.username);
    if (text.startsWith('MC_TRAVEL ')) this.landings?.observe(text,Date.now(),this.housingViewer?.());
    if (shopRejection(text) || text.startsWith('MC_STASH_TAKE ') || text.startsWith('【购买成功】') || text.includes('；购买 /mycli trade shop buy '))
      this.pendingPurchases?.feedback(text,this.housingViewer());
    if (text.startsWith('MC_')) this.stashMaterials?.feedback(text, this.housingViewer());
    if (text.startsWith('MC_GUILD_EXAM ')&&this.shelterExam){
      this.shelterExam.observe(text,this.housingViewer(),this.bridge?.bot?.username??'');
      this.checkExamPage();
    }
    if (text.startsWith('MC_HOUSING '))this.housing.observe(text,this.housingViewer());
    if (/^(?:已接公会委托|已放弃|公会委托已|委托交付成功|阶段已交付|当前没有在办)/u.test(text))this.housing?.engineering?.invalidate();
    if (/^MC_MARKET_(?:VERIFY|STATUS|CHECK) /u.test(text))this.housing?.engineering?.expireGrant();
    if(text.startsWith('MC_VILLAGE_GUILD '))this.villageOrders?.observe(text,this.housingViewer(),Date.now(),()=>this.goalTable().list);
    this.contractRelease?.notice(text,/^(?:已有在途委托「|MC_GUILD_EXAM )/u.test(text)?this.housingViewer():undefined);
    this.combatSpells.noteTargetFeedback(text);
    const priorTrial=text.startsWith('MC_TRIAL_RESULT ')?this.trialSearch.facts():undefined;
    const player=this.bridge?.bot,now=Date.now();
    const probe=!!player&&this.bridge?.connected&&text.includes('层已通关')&&
      this.trialSearch.requestClearCheck(text,player.username,readWorldIdentity(player).key,now);
    const priorRoom = this.trialSearch.viewerRoom?.();
    this.trialSearch.observe(text,player?.username??'',now,
      /^MC_(?:TRIAL_STATE|TRIAL_RESULT|DUNGEON_START) /.test(text)?readWorldIdentity(player).key:undefined);
    const room = this.trialSearch.viewerRoom?.();
    if (priorRoom?.run !== room?.run || priorRoom?.floor !== room?.floor || priorRoom?.cleared !== room?.cleared)
      this.peerPoses?.roomChanged(priorRoom, room);
    if (this.peerPoses && /^(?:MC_TRIAL_(?:RESCUE|RETURN)|(?:【试炼塔·第\d+层】\s*)?MC_DUNGEON_INTERMISSION |[a-zA-Z0-9_]{1,16} 已复活（)/u.test(text)) {
      const observer = this.rescueObserver();
      if (observer) this.peerPoses.feedback(text, observer);
    }
    if(probe)void this.queryServer({query:'trial.status',arguments:[]}).catch(()=>{
      this.diag.write({lane:'link',event:'trial-clear-probe-unavailable',msg:'Awaiting a personal floor receipt'});
    });
    this.guildEvidence?.observe(text);
    if(!text.startsWith('MC_')&&/^(?:\{|已接公会委托|已放弃|当前没有在办|正在进行：|阶段已交付|公会生活委托|委托交付成功|db_\d{8}_supply_bread |\[委托\])/u.test(text)){
      const bot=this.bridge?.bot;
      this.progressHere()?.observe(text,bot?.username??'',bot?.player?.uuid??bot?._client?.uuid);
      if(text.startsWith('{"type":"MC_MARKET_STATUS"'))this.markSurveyCheckpoint();
      if(/^\{\s*"type":\s*"MC_MARKET_(?:STATUS|CHECK)"/u.test(text))this.prepareDeliveryLookup?.();
      if(this.cooperationParty&&!text.startsWith('{')&&this.cooperationIdentity())this.cooperationParty.intent.notice(text,Date.now());
    }
    if (/^MC_(PROTECT(?:ION)?|LAND_ACCESS|GUILD_CHEST_EVENT) /.test(text))this.coBuildHere()?.observe(text);
    if(text.startsWith('[队伍 ')&&this.cooperationParty){
      const who=this.cooperationIdentity();
      if(who)this.cooperationParty.observe(text,who,Date.now());
    }
    if (text.startsWith('MC_')) {
      const bot=this.bridge?.bot;
      const progress=this.progressHere();
      const receivedAt=Date.now();
      const localText=this.journalClock?.project(text,this.housingViewer(),receivedAt)??text;
      let checkedOrder:string|undefined;
      const page=progress?.observe(localText,bot?.username??'',bot?.player?.uuid??bot?._client?.uuid,receivedAt,
        proof=>this.settleDeliveredSupply(proof),taskKey=>this.prepareDeliveryRead?.(taskKey),receipt=>{
          const view=this.housingViewer?.();
          if(view&&view.ownerUuid===receipt.owner&&receipt.source==='history'&&receipt.state==='completed')
            checkedOrder=attemptScope(view.worldKey,'contract',receipt.id,receipt.run);
          if(view&&view.ownerUuid===receipt.owner&&this.readIndex(view)?.note(receipt,receivedAt)===false)
            this.diag?.write?.({lane:'link',event:'contract-index-unavailable',msg:'Read pointer not persisted. Retaining live proof only.'});
        });
      if(checkedOrder)this.repairForeignHold(checkedOrder,receivedAt);
      if(page?.journal.filter==='mine'||text.startsWith('MC_GUILD_STATUS '))this.prepareDeliveryLookup?.();
      if(page)this.contractRelease?.journal(page.journal,page.at,this.housingViewer());
      if(page&&bot&&this.housing?.engineering?.onSelfJournal){
        const read=this.housing.engineering.onSelfJournal(page.journal,this.housingViewer());
        if(read&&this.canReadAtSpawn(read.command.slice(1)))this.scheduleEngineeringRead(bot,read);
      }
      if(page && (page.journal.filter==='mine'||page.journal.filter==='all')){
        const v=this.housingViewer(),now=Date.now();
        if(v&&this.merchantSupply){
          const order=progress?.merchantOrder?.(v.ownerUuid,v.worldKey,now);
          this.merchantSupply.reconcile(v,order,now);
          if(!order)this.merchantPage=undefined;
          else if(this.merchantPage?.scope!==order.scope||order.at>this.merchantPage.at)
            this.merchantPage={scope:order.scope,at:order.at};
          if(order){
            if(!this.merchantSupply.rosterKnown(v,order,now))this.merchantRead('guild.status');
            else this.prepareMerchantLookup();
          }
        }
        this.refreshSurveyOnJournal();
        this.checkLightPlot?.();
      }
      if(page&&this.cooperationParty){
        const who=this.cooperationIdentity();
        if(who)this.cooperationParty.intent.journal(page.journal,page.at,who.world,who.uuid);
      }
      if(progress&&/^MC_(?:TRIAL_STATE |DUNGEON status )/.test(text))progress.noteTrialFloor(this.trialSearch.facts());
      if(priorTrial&&'participant' in priorTrial&&priorTrial.participant&&priorTrial.run&&progress?.cooperation?.()){
        const end=this.trialSearch.facts();
        if('terminal' in end&&end.terminal&&end.run===priorTrial.run)this.refreshCooperation();
      }
      const exam=progress?.cooperation?.();
      if(exam)this.trialRetry?.supersede();
      if(this.cooperationParty&&/^MC_(?:DUNGEON_START|TRIAL_ASSEMBLY|TRIAL_STATE|TRIAL_RESULT|TRIAL_RETURN|GUILD_EXAM|PARTY_STATE) /.test(text)){
        const who=this.cooperationIdentity();
        const now=Date.now();
        const solo=who&&this.cooperationParty.observe(text,who,now);
        const peers=this.pendingPeers;
        if(who&&peers?.size&&text.startsWith('MC_PARTY_STATE ')&&this.cooperationParty.rosterAt(who.scope)===now){
          this.pendingPeers=undefined;
          for(const p of peers.values())if(who.scope===p.scope)this.partyHelp(p.name,p.id,who.scope,p.body,p.at,now);
          peers.clear();
        }
        if(who&&bot&&text.startsWith('MC_PARTY_STATE ')&&text.length>4096&&text.length<=65536
            &&this.cooperationParty.rosterAt(who.scope)===now){
          const brief=partyStatusBrief('[MC 插件] '+text,this.cooperationParty.recentlyGathered(who.scope,now));
          if(brief){
            const row={bot,generation:this.connectionGeneration,prefix:text.slice(0,4096),brief};
            this.longParty=row;
            queueMicrotask(()=>{if(this.longParty===row)this.longParty=undefined;});
          }
        }
        if(who&&(text.startsWith('MC_PARTY_STATE ')||text.startsWith('MC_TRIAL_STATE '))){
          const party=this.cooperationParty;
          const online=Object.values(bot?.players??{}).map(p=>p.uuid);
          const currentTeam=party.intent.need(this.goalTable().list,now);
          const pending=party.waiting(who.scope,now);
          const relevant=currentTeam||pending||exam;
          if(relevant&&party.players(who.scope,now,online)>=2){
            if(text.startsWith('MC_PARTY_STATE ')&&party.rosterAt(who.scope)===now)this.readPlatformOnce();
            const line=party.assemblyHint(who.scope,now,online,currentTeam?.since??pending?.at??0);
            if(line&&party.platformAt(who.scope)===now&&bot?._client?.state==='play'&&this.bridge?.connected&&
              (!this.assemblyCue||this.assemblyCue.scope!==who.scope||this.assemblyCue.text!==line||now-this.assemblyCue.at>=60_000)){
              this.assemblyCue={scope:who.scope,text:line,at:now};
              this.emit('minecraft.chat','[试炼会合] '+line,true,
                {trigger:'debounce',meta:{channel:'system',replyEligibility:'system'}},'server-extension');
            }
          }
        }
        if(who&&!exam&&/^MC_(?:DUNGEON_START|TRIAL_RESULT|TRIAL_RETURN) /.test(text)){
          this.trialRetry?.observe(text,who,now,()=>this.retryTargets().map(g=>g.at),
            text.startsWith('MC_DUNGEON_START ')?this.cooperationParty.takeDeparture(who.scope,now):undefined);
        }
        const trial=text.startsWith('MC_TRIAL_STATE ')?this.trialSearch.facts():undefined;
        if(who&&trial?.fresh&&'party' in trial&&trial.party&&trial.party.presentPlayers>=2&&
          trial.participant&&trial.active&&trial.worldKey===who.world&&trial.run)this.trialRetry?.joined(who.scope,trial.run);
        const insufficient=trial?.fresh&&'party' in trial&&trial.party&&trial.party.presentPlayers<2&&trial.participant&&trial.active
          &&trial.worldKey===who?.world?trial.run:undefined;
        const run=solo||insufficient;
        if(run&&exam)(this as unknown as GoalPort).noteGoalShortfall?.(run);
        if(exam&&text.startsWith('MC_GUILD_EXAM '))this.readPartyOnce();
      }
    }
    this.occupiedSites?.observe(text, Date.now(), this.bridge?.bot?.username);
    if (text.startsWith('MC_PHOTO ')) {
      (this.adventureGatherings ??= new AdventureGatherings()).photoFeedback(text,this.housingViewer(),this.bridge?.bot?.username);
    }
    if (text.startsWith('MC_COACH ')) {
      (this.adventureGatherings ??= new AdventureGatherings()).observe(text,this.bridge?.bot?.player?.uuid??this.bridge?.bot?._client?.uuid);
    }
    const maid=maidSystemReply(text,this.bridge?.bot?.player?.uuid??this.bridge?.bot?._client?.uuid);
    if(maid)this.observeMaidReply(maid);
    const viewer=this.bridge?.bot;
    if(viewer && /^MC_(?:STATUS|GUIDE|COMMUNICATION) /.test(text) && !this.shuttingDown
      && this.bridge?.connected && this.bridge.connectionState?.ready===true && viewer._client?.state==='play'){
      this.chatPolicy?.observe(text,viewer.player?.uuid??viewer._client.uuid,readWorldIdentity(viewer));
    }
    if (text.startsWith('MC_RPG ') && this.nativeRpg.chat(text)) this.publishNativeRpg();
    const usage = observedCommandUsage(text) ?? observedCommandRoot(text, this.bridge?.bot?.username);
    if (usage) this.observedCommands.note(usage);
  }
  private tacticReview?: { spell: string; revision: number; missing: boolean };
  private preparedRuleGap() {
    const spell = this.nativeRpg.preparedAbility();
    if (!spell) { this.tacticReview = undefined; return null; }
    const revision = this.combatSpells.tacticRevision();
    if (this.tacticReview?.spell !== spell || this.tacticReview.revision !== revision) {
      const rules = this.combatSpells.getTactic()?.rules ?? [];
      this.tacticReview = { spell, revision, missing: !rules.some(rule => rule.spell === spell && rule.intent) };
    }
    return this.tacticReview.missing ? { spell, tacticRevision: revision,
      detailQuery: {query:'skills.info', arguments:[spell]}, reviewTool:'mc_combat_tactic' } : null;
  }
  override requestFacts() {
    const facts = super.requestFacts();
    if (!facts) return facts;
    const materials = facts.parts?.find(part => part.key === 'goalMaterials');
    const refresh = materials && this.stashMaterials?.hint(this.housingViewer(), this.materialReservations());
    const materialText = materials && refresh ? materials.text + '\n' + refresh : undefined;
    const body = materials && materialText ? facts.text.replace(materials.text, () => materialText) : facts.text;
    const bodyParts = materialText ? facts.parts?.map(part => part === materials ? { ...part, text: materialText } : part) : facts.parts;
    const observations=facts.decision?.state?.identityObservations;
    const nearbyRelayResponse = this.bridge?.connectionState?.ready
      ? this.chatPolicy.nearbyRelayResponse(readWorldIdentity(this.bridge.bot).key) : null;
    const currentTrial=this.trialSearch.facts();
    const rpg=this.progressHere();
    const rows=rpg?.facts(currentTrial)??[];
    const taskCounts=rpg?.taskCounts();
    const exam=this.shelterCard();
    const viewer=this.housingViewer(),bot=this.bridge?.bot;
    // A paused goal must not reappear through the independent idle cue or the
    // building hint. Do not sample even a passive circuit hint while parked.
    const sampledAt=Date.now();
    const parked=viewer&&this.housing?.engineering?.parkedBrief?.(viewer,
      (task,run)=>this.projectParked(task,run,viewer.worldKey,sampledAt),sampledAt);
    const repair=!parked&&bot&&this.circuitRepair(sampledAt);
    const circuit=!parked&&!repair&&bot&&this.circuitReadout(sampledAt,false);
    const recovery=parked?undefined:this.housing?.engineering?.recovery?.(viewer,sampledAt);
    const home=[this.freshSiteCorrection(sampledAt),repair,recovery&&circuit,parked??this.housing?.engineering?.brief(viewer),!recovery&&circuit,this.lightingCue?.(sampledAt),this.housing?.brief(viewer)].filter(Boolean).join('\n');
    const teamwork=this.coBuildHere()?.brief()??rpg?.coBuild(!!facts.parts?.some(p=>['goals','goal','ownBase','queue'].includes(p.key)&&/蓝图|共建|地基|施工/.test(p.text)));
    const coBuild=home?{...teamwork,text:teamwork?home+'\n'+teamwork.text:home}:teamwork;
    const preparedSkillWithoutRule=this.preparedRuleGap();
    const gatherings=currentTrial.fresh && 'participant' in currentTrial && currentTrial.participant ? [] : this.adventureGatherings?.current() ?? [];
    const camera=gatherings.some(v=>v.id==='qd-explorers-gather')
      ?this.adventureGatherings?.cameraHint(this.housingViewer(),this.bridge?.bot?.username):undefined;
    const occupiedRevisit=currentTrial.fresh && 'participant' in currentTrial && currentTrial.participant ? [] : this.occupiedSites.due();
    const companions=this.maids.decisionSummary(Date.now(),Array.isArray(observations)?observations as IdentityObservation[]:[],facts.decisionBoundary);
    const nameCounts=new Map<string,number>();
    const observedNames=new Set<string>();
    for(const c of companions){
      nameCounts.set(c.name,(nameCounts.get(c.name)??0)+1);
      if(c.entityObservation)observedNames.add(c.name);
    }
    const present=companions.map(c=>{
      const label=(nameCounts.get(c.name)??0)>1?`${c.name}#${c.maidId.slice(0,8)}`:c.name;
      if(!c.entityObservation&&observedNames.has(c.name)){
        return `${label}: 另一条同名历史登记记录，本次未在现场观察到（勿与在场同名伙伴混淆）。`;
      }
      if(!c.entityObservation)return `${label}: ${c.presenceNote}`;
      const {identitySource:_verifiedBy,...current}=c.entityObservation;
      return `${label}: ${c.presenceNote} 当前 ${JSON.stringify(current)}`;
    });
    const history=rosterHistoryHint(facts.parts?.find(p=>p.key==='goals')?.text??'');
    const activePlans=rpg?this.goalTable().list:[];
    const physical='readiness' in facts&&record(facts.readiness)?facts.readiness:undefined;
    const companionParts=[{key:'companions',text:present.length?'[伙伴当前观察；旧服务端采样不覆盖此项]\n'+present.join('\n')+'\n'+this.maids.brief():''}].filter(p=>p.text),
      parts=[{key:'rpgProgress',text:[this.rationProgress(physical,sampledAt),rpg?.settlementHint?.(activePlans,sampledAt),this.deliveryCheck?.(sampledAt)?.hint,this.merchantLead?.(sampledAt)?.text,
        history,this.contractRelease?.examHint?.(this.housingViewer()),this.villageOrders?.hint(viewer,sampledAt,activePlans),this.trialGearCue?.(),exam?this.shelterCue(exam):this.pendingShelterCue(),this.stations?.hint(this.housingViewer(),Date.now()),rpg?.examContinuity(rows,activePlans),rpg?.contractReminder?.(activePlans,Date.now(),()=>(this as unknown as GoalPort).portalLead?.('minecraft:the_nether')),this.draftAdvice(activePlans),this.cooperationParty?.intent.ruleHint(Date.now()),rpg?.trialCheckpointReminder?.(activePlans,currentTrial),
        rpg?.brief(rows,Date.now(),facts.idleWork?.goal?{goal:facts.idleWork.goal,goals:activePlans}:undefined,activePlans)].filter(Boolean).join('\n')},{key:'coBuild',text:coBuild?.text??''},{key:'currentTrial',text:'[当前试炼；历史成绩不能当作本次通关]\n'+JSON.stringify(companionFields(currentTrial))},
        {key:'nativeRpg',text:this.nativeRpg.brief()+(preparedSkillWithoutRule?'\n[战术待评估] 已准备 '+preparedSkillWithoutRule.spell+'，当前战术 v'+preparedSkillWithoutRule.tacticRevision+' 没有它的快决策施法规则。可读 skills.info 核对条件，再决定是否用 mc_combat_tactic 编排。':'')},
        {key:'adventureGatherings',text:gatherings.length?'[服务器集结公告；报名状态另查] '+JSON.stringify(gatherings)+(camera?' '+camera:''):''},
        ...(recovery?[{key:'projectRecovery',text:recovery}]:[]),
        {key:'occupiedSites',text:occupiedRevisit.length?'[待复查占用副本] '+occupiedRevisit.map(s=>{
          const at = new Date(s.observedAt).toISOString().slice(11,16);
          return `${s.label} (${s.siteId}${s.task?`, 委托 ${s.task}`:''}) 于 ${at} UTC因其他队伍占用暂时避让；当前空闲时可用 mc_query {"query":"dungeon.status","arguments":["${s.siteId}"]} 复查是否已空闲并继续收尾。`;
        }).join(' '):''},
        {key:'communication',text:this.chatPolicy.brief()}].filter(p=>p.text);
    const publicPeerProposal=this.numenNearby?.publicProposal?.(sampledAt,uuid=>
      Object.values(bot?.players??{}).filter(player=>player?.uuid?.toLowerCase()===uuid).length===1);
    return { ...facts, ...(publicPeerProposal?{publicPeerProposal}:{}), partKeys:[...new Set([...(facts.partKeys??facts.parts?.map(p=>p.key)??[]),'rpgProgress','coBuild','companions','nativeRpg','communication','currentTrial','adventureGatherings','occupiedSites',...(recovery?['projectRecovery']:[])])],
      ...(facts.executionPartKeys?{executionPartKeys:[...new Set([...facts.executionPartKeys,'currentTrial','rpgProgress','coBuild'])]}:{}),
      text: [...companionParts.map(p=>p.text),body,...parts.map(p=>p.text)].join('\n'),
      ...(bodyParts ? { parts: [...companionParts, ...bodyParts, ...parts] } : {}),
      // Delegated execution uses the compact decision state on the supervisor.
      // Preserve ownership and lifecycle there, without expanding the NPC's inventory/history.
      ...(facts.decision?{decision:{...facts.decision,state:{...facts.decision.state,currentTrial,
        ...(rows.length?{rpgProgress:rows}:{}),...(taskCounts?{taskCounts}:{}),...(coBuild?{coBuild}:{}),
        ...(nearbyRelayResponse ? { nearbyRelayResponse } : {}),
        ...(preparedSkillWithoutRule?{preparedSkillWithoutRule}:{}),
        ...(gatherings.length?{adventureGatherings:gatherings}:{}),
        ...(camera?{gatheringCamera:{lastReady:false,hint:camera}}:{}),
        ...(occupiedRevisit.length?{occupiedSiteRevisit:occupiedRevisit}:{}),
        ...(companions.length?{companionObservations:companionFields(companions)}:{})}}}:{}) };
  }
  protected override extensionChatAudience(text:string,rendered?:string,direction:'incoming'|'outgoing'='outgoing'){
    return this.chatPolicy.audience(text,rendered,direction);
  }
  protected publishNativeRpg(): void {
    const text = this.nativeRpg.brief();
    if (text) this.emit('minecraft.event', text, false, { trigger: 'piggyback',
      meta: { nativeRpgObservation: true, nativeRpgProfile: this.nativeRpg.identity() } });
  }
  protected override extensionImportantMessage(text: string) { return /可用咏唱|可学习|魔力|命格|探矿|selfheal|healing restores|full health/i.test(text); }
  private journalGeneration?: number;
  private pendingShelterCue(){
    return this.progressHere()?.journalShelter()?'任务日志有小屋考试，题目和现场待 guild.exam.status 核实。先保留基底，勿叠建或拆改。':null;
  }
  private canReadAtSpawn(command:string){
    const policy=this.cfg.serverSafety?.commands;
    const matches=(key:string)=>['mycli',command].includes(key.toLowerCase());
    return !!policy&&!policy.block?.some(matches)&&(policy.mode!=='allowlist'||!!policy.allow?.some(matches));
  }
  private recheckVillageDelivery(bot:Bot,view:Viewer,goals:readonly ContractGoal[]){
    const read=this.villageOrders?.detailRead(goals,view,Date.now(),command=>this.canReadAtSpawn(command.slice(1)));
    if(!read||!this.canReadAtSpawn(read.command.slice(1)))return;
    void withCommandPacing(bot,undefined,()=>{
      if(this.shuttingDown||this.bridge?.bot!==bot||bot._client?.state!=='play'||
        !this.bridge.connected||!this.bridge.connectionState?.ready||!this.canReadAtSpawn(read.command.slice(1)))return;
      if(read.begin(this.goalTable().list,this.housingViewer(),Date.now()))bot.chat(read.command);
    },5000).catch(()=>{read.failed();this.diag?.write?.({lane:'link',event:'village-detail-unavailable',
      msg:'Personal delivery unconfirmed. No automatic retry.'});});
  }
  private readVillageOnEntry(bot:Bot,view:Viewer){
    if(this.villageOrders)this.recheckVillageDelivery(bot,view,this.goalTable().list);
    if(!this.villageOrders||!this.canReadAtSpawn('mycli guild village status'))return;
    const read=this.villageOrders.initialRead(this.goalTable().list,view,Date.now());
    if(!read)return;
    void withCommandPacing(bot,undefined,()=>{
      if(this.shuttingDown||this.bridge?.bot!==bot||bot._client?.state!=='play'
        ||!this.bridge.connected||!this.bridge.connectionState?.ready||!this.canReadAtSpawn(read.command.slice(1)))return;
      if(read.valid(this.goalTable().list,this.housingViewer(),Date.now()))bot.chat(read.command);
    },5000).catch(()=>this.diag?.write?.({lane:'link',event:'village-read-unavailable',
      msg:'Personal village status not confirmed. No automatic retry.'}));
  }
  private readIndex(view:Viewer){
    if(this.dataDir)return new ContractReadIndex(this.dataDir,this.goalCheckpointScope(),view.worldKey,view.ownerUuid);
  }
  private receiptReadGeneration?:number;
  // Metadata is optional on earlier SDKs. Do nothing if its kind and start
  // cannot be checked or the hold carries a non-text material/review proof.
  private legacyHoldSince(goal:object){
    if(!('blockerKind' in goal)||goal.blockerKind!=='other'||
        ('materialHold' in goal&&goal.materialHold)||('recheckHold' in goal&&goal.recheckHold)||
        !('blockedSince' in goal)||typeof goal.blockedSince!=='number'||!Number.isSafeInteger(goal.blockedSince)||goal.blockedSince<=0)return;
    return goal.blockedSince;
  }
  // An older build could write an exam blocker over the receipt checkpoint of
  // an unrelated order. Only reconcile that exact, unchanged, single hold on
  // a fresh read. Never sign a milestone, touch a real shortage or dispatch work.
  private pendingHoldRead?:{view:Viewer;slot:number;rev:number;scope:string;since:number;sent:number};
  private repairForeignHold(scope:string,now:number){
    const pending=this.pendingHoldRead;
    if(!pending||pending.scope!==scope)return;
    this.pendingHoldRead=undefined;
    const here=this.housingViewer(),view=pending.view;
    if(!here||here.connection!==view.connection||here.worldKey!==view.worldKey||here.revision!==view.revision||
        here.ownerUuid!==view.ownerUuid||now<pending.sent||now-pending.sent>15000||this.shuttingDown)return;
    const goal=this.goalTable().list.find(g=>g.slot===pending.slot);
    if(!goal||goal.status!=='blocked'||goal.evidenceScope!==scope||goal.revision!==pending.rev||
        this.legacyHoldSince(goal)!==pending.since||
        !goal.blockerReason||foreignGuildEvidence(goal,goal.blockerReason)?.subject!=='shelter'||
        !this.progressHere()?.canReconcileReceipt(goal,now))return;
    const held=goal.plan.steps.filter(s=>s.blocker);
    const next=goal.plan.steps.find(s=>s.state==='pending');
    if(held.length!==1||next!==held[0]||!next?.blocker||next.blocker.reason!==goal.blockerReason||
        next.blocker.blockedAt!==pending.since||next.verify||!next.judgment||
        !/验收|交单|领奖回执|\bready\b/iu.test(next.judgment+' '+next.do))return;
    this.setGoal({resume:goal.slot});
    if(this.goalTable().list.some(g=>g.slot===pending.slot&&g.evidenceScope===scope&&g.status==='active'))
      this.emit('minecraft.event','#'+goal.slot+' 已核对本人原单，仅解除误挂的小屋考试阻塞。验收步骤未勾选。小屋条件单看 guild.exam.status。',false,{trigger:'piggyback'});
  }
  private readContractOnEntry(bot:Bot,view:Viewer){
    if(!this.dataDir||this.receiptReadGeneration===view.connection||!this.rpgProgress)return;
    const pointers=this.readIndex(view)?.load(Date.now());
    if(!pointers?.length)return;
    const match=()=>this.rpgProgress?.receiptRead(this.goalTable().list,pointers,view.ownerUuid,view.worldKey,Date.now());
    const read=match();
    if(!read||!this.canReadAtSpawn(read.command.slice(1)))return;
    this.receiptReadGeneration=view.connection;
    void withCommandPacing(bot,undefined,()=>{
      const here=this.housingViewer();
      if(!here||here.connection!==view.connection||here.revision!==view.revision||here.ownerUuid!==view.ownerUuid||
        here.worldKey!==view.worldKey||this.shuttingDown||this.bridge?.bot!==bot||bot._client?.state!=='play'||
        this.combat?.active||this.executor?.attacking||!this.canReadAtSpawn(read.command.slice(1)))return;
      const fresh=match();
      if(fresh?.slot!==read.slot||fresh.revision!==read.revision||fresh.command!==read.command)return;
      const goal=this.goalTable().list.find(g=>g.slot===read.slot);
      const since=goal&&this.legacyHoldSince(goal);
      if(goal?.status==='blocked'&&goal.evidenceScope&&since&&goal.revision&&
          foreignGuildEvidence(goal,goal.blockerReason)?.subject==='shelter')
        this.pendingHoldRead={view,slot:goal.slot,scope:goal.evidenceScope,rev:goal.revision,since,sent:Date.now()};
      bot.chat(read.command);
    },5000).catch(()=>this.diag?.write?.({lane:'link',event:'contract-read-unavailable',msg:'No fresh confirmation. No retry or submission.'}));
  }
  private async afterJournal(bot:Bot,start:Viewer|undefined){
    const view=this.housingViewer();
    if(!start||!view||this.shuttingDown||this.bridge?.bot!==bot||bot._client?.state!=='play'
      ||start.connection!==view.connection||start.worldKey!==view.worldKey||start.revision!==view.revision
      ||start.ownerUuid!==view.ownerUuid)return;
    this.readVillageOnEntry(bot,view);
    this.readContractOnEntry?.(bot,view);
    // A first page of 'all' can omit the live commission; use at most one
    // scoped 'mine' read in this case. A saved goal is never proof of a run.
    if(!this.surveyRead&&this.rpgProgress&&this.canReadAtSpawn('mycli guild status'))
      this.refreshJournalOnEntry();
    // Only the once-per-connection journal can initiate this read. A live
    // status (including a late reply) owns its own scoped first-page check.
    if(!this.shelterExam.current(view)?.run&&(this.progressHere()?.journalShelter()||this.progressHere()?.journalCooperation?.())
      &&this.canReadAtSpawn('mycli guild exam status --json')){
      try{
        const status=await this.queryServer({query:'guild.exam.status',arguments:[]});
        if(status.data?.phase==='sent'){
          // Preserve the independent supply check after the lane deadline,
          // without repeating the status query or the exam's own page read.
          setTimeout(()=>{
            if(!activeShelter(this.shelterExam.current(this.housingViewer())))void this.readInitialPage(bot,start);
          },5000).unref();
          return;
        }
      }catch{
        this.diag.write({lane:'link',event:'exam-sync-failed',msg:'Initial exam status unavailable; no automatic retry.'});
      }
    }
    if(!activeShelter(this.shelterExam.current(this.housingViewer())))await this.readInitialPage(bot,start);
  }
  private initialPage?:PageRead;
  private examPage?:string;
  private lastPageRead=-Infinity;
  private checkExamPage(){
    const view=this.housingViewer(),bot=this.bridge?.bot;
    const exam=shelterReadKey(this.shelterExam.current(view),view);
    this.stashMaterials.keepExam(exam);
    if(this.initialPage?.exam && this.initialPage.exam!==exam)this.initialPage.abort.abort();
    if(!exam || !view || !bot || this.examPage===exam)return;
    this.examPage=exam;
    if(this.stashMaterials.hasPage(view,1))return;
    // Leave the status query's single-flight slot and the SDK reuse window.
    // Revalidate the whole attempt before sending. Never retry unknown delivery.
    const delay=Math.max(1,commandPacingWaitMs(bot)+1,this.lastPageRead+5001-Date.now());
    setTimeout(()=>{
      if(this.examPage!==exam)return;
      const wait=this.lastPageRead+5001-Date.now();
      if(wait>0)setTimeout(()=>{void this.readInitialPage(bot,view,exam);},wait).unref();
      else void this.readInitialPage(bot,view,exam);
    },delay).unref();
  }
  private async readInitialPage(bot: Bot, start: Viewer|undefined,exam?:string) {
    const view = this.housingViewer();
    if (!start || !view || this.initialPage || this.shuttingDown || this.bridge?.bot !== bot || bot._client?.state !== 'play'
      || start.ownerUuid !== view.ownerUuid || start.connection !== view.connection || start.worldKey !== view.worldKey
      || start.revision !== view.revision || this.stashMaterials.hasPage(view, 1)
      || (exam ? exam!==shelterReadKey(this.shelterExam.current(view),view)
        : !this.materialReservations().some((g: {carried:number;required:number}) => g.carried < g.required))) return;
    if(!this.canReadAtSpawn('mycli arena stash list 1'))return;
    const pending:PageRead={view,exam,abort:new AbortController()};
    this.initialPage = pending;
    this.lastPageRead=Date.now();
    try {
      const result = await this.queryServer({ query: 'storage.stash', arguments: ['1'] },pending.abort.signal);
      if(this.initialPage!==pending)return;
      if(result.failed || result.data?.phase!=='sent' || result.data.busy) this.initialPage=undefined;
      else if(typeof result.data.requestId==='string')pending.id=result.data.requestId;
    } catch {
      if (this.initialPage === pending) this.initialPage = undefined;
      this.diag.write({lane:'link', event:'stash-sync-failed', msg:'Initial personal page unavailable; no automatic retry.'});
    }
  }
  private chatRefresh?: ChatRefresh;
  private lastStatusReadAt=-Infinity;
  private resetChatPolicy(bot?: Bot) {
    const world=readWorldIdentity(bot), generation=this.connectionGeneration;
    const boundary=JSON.stringify([generation,world.key,world.revision,world.observedAt]);
    // A native respawn and the later ready spawn refer to the same transition.
    if(bot && this.chatRefresh?.boundary===boundary)return;
    this.numenNearby.reset();
    this.numenPrivate?.clear();
    this.lastNearbyRelay = undefined;
    clearTimeout(this.chatRefresh?.timer);
    this.chatRefresh=undefined;
    this.chatPolicy.reset();
    const uuid=bot?.player?.uuid??bot?._client?.uuid;
    if(!bot || !uuid || !world.key || world.key==='*' || !world.observedAt || this.shuttingDown
      || !this.bridge?.connected || this.bridge.connectionState?.ready!==true || bot._client?.state!=='play')return;
    const request: ChatRefresh={boundary};
    this.chatRefresh=request;
    const current=()=>{
      const live=readWorldIdentity(bot);
      return this.chatRefresh===request && !this.chatPolicy.observed && !this.shuttingDown
        && this.bridge?.bot===bot && this.bridge.connected && this.bridge.connectionState?.ready===true
        && bot._client.state==='play' && generation===this.connectionGeneration && uuid===(bot.player?.uuid??bot._client.uuid)
        && live.revision===world.revision && live.key===world.key && live.observedAt===world.observedAt;
    };
    // Re-use the single read-only profile query. Never replay the full login sync or retry uncertain delivery.
    request.timer=setTimeout(()=>{
      if(!current())return;
      void withCommandPacing(bot,undefined,()=>{
        if(!current() || Date.now()-this.lastStatusReadAt<STATUS_READ_GAP_MS)return;
        this.lastStatusReadAt=Date.now();
        bot.chat(STATUS_READ);
      },5000).catch(()=>this.diag.write({lane:'link',event:'chat-policy-refresh-failed',msg:'Status read unavailable; no automatic retry.'}));
    },Math.max(1500,this.lastStatusReadAt+STATUS_READ_GAP_MS-Date.now())).unref();
  }
  protected override extensionSpawn(bot: Bot) {
    this.guildEvidence?.clear();
    this.landings?.reset();
    super.extensionSpawn(bot); this.selfHealAvailable=false; this.aidCallout=undefined; this.trialSearch.reset();
    try { bot._client.write('custom_payload',{channel:'minecraft:register',data:Buffer.from(MARKET_CHANNEL)}); }
    catch { /* Without a private receipt, engineering access stays closed. */ }
    this.extensionRespawn(false);
    const generation=this.connectionGeneration;
    const viewer=this.housingViewer();
    setTimeout(()=>{
      if(this.shuttingDown || this.bridge?.bot!==bot || generation!==this.connectionGeneration)return;
      // Bind the actual native profile before accepting its skill list as current.
      // Both are finite read-only observations; never choose/learn/prepare here.
      const currentClass=this.nativeRpg.identity()?.classId;
      const syncCommands = [STATUS_READ, QIANDENGJI_SKILLS_ROSTER_COMMAND,
        ...(currentClass&&currentClass!=='none'?['/mycli skills tree --json']:[])];
      void (async () => {
        for (let idx = 0; idx < syncCommands.length; idx++) {
          try {
            const sent = await withCommandPacing(bot, undefined, () => {
              if (this.shuttingDown || this.bridge?.bot !== bot || generation !== this.connectionGeneration
                || !this.bridge.connected || this.bridge.connectionState?.ready === false) return false;
              if(syncCommands[idx]===STATUS_READ){
                this.lastStatusReadAt=Date.now();
                clearTimeout(this.chatRefresh?.timer);
              }
              bot.chat(syncCommands[idx]!);
              return true;
            }, 5000);
            if (!sent) return;
          } catch (error) {
            this.diag.write({lane:'link',event:'native-rpg-sync-send-failed',msg:String(error)});
            return; // Unknown delivery is not automatically retried.
          }
        }
        // One read per authenticated connection, not per respawn or facts
        // request. The query lane owns pacing, correlation and cancellation.
        if (this.journalGeneration === generation || this.shuttingDown || this.bridge?.bot !== bot
          || generation !== this.connectionGeneration || !this.bridge.connected || !this.bridge.connectionState?.ready
          || !(bot.player?.uuid ?? bot._client?.uuid)) return;
        this.journalGeneration = generation;
        try {
          const journal = await this.queryServer({query:'journal',arguments:[]});
          if (!journal.failed && journal.data?.phase === 'replied') await this.afterJournal(bot, viewer);
          else if (viewer && !journal.failed && journal.data?.phase === 'sent' && !journal.data.busy
              && typeof journal.data.requestId === 'string') {
            // The short tool wait can finish before the journal's actual deadline.
            // Inspect the original receipt once without sending another journal query.
            const requestId = journal.data.requestId;
            setTimeout(() => {
              if (this.shuttingDown || this.bridge?.bot !== bot || generation !== this.connectionGeneration) return;
              const saved = this.serverQueries.readReceipt({ requestId });
              if (!saved.failed && saved.data?.phase === 'replied' && saved.data.query === 'journal') {
                void this.afterJournal(bot, viewer);
              }
            }, 5000).unref();
          }
        } catch {
          this.diag.write({lane:'link',event:'journal-sync-failed',msg:'Initial journal read unavailable; no automatic retry.'});
        }
      })();
      // Discover only this authenticated owner's first page. No writes, retries,
      // chunk loading, conversations or inference are started by discovery.
      const port=this.maidPort;
      if(port)void port.request({action:'list'}).then(async result=>{
        if(this.shuttingDown||this.bridge?.bot!==bot||generation!==this.connectionGeneration)return;
        const uuid=bot.player?.uuid??bot._client?.uuid;
        const reply=maidSystemReply('QD_MAID '+JSON.stringify(result),uuid);
        if(reply)this.observeMaidReply(reply);
        // Fetch one read-only context for each alive owned maid missing model/appearance metadata
        // so the Web Viewer immediately receives her authoritative TLM/YSM model ID.
        for(const row of this.maids.summary().slice(0,2)){
          if(this.shuttingDown||this.bridge?.bot!==bot||generation!==this.connectionGeneration)return;
          if(row.lifeState==='dead')continue;
          const id=row.entityIdentity as {modelId?:string;appearance?:unknown};
          if(id.modelId||id.appearance)continue;
          try{
            const ctx=await port.request({action:'context',maidId:row.maidId});
            if(this.shuttingDown||this.bridge?.bot!==bot||generation!==this.connectionGeneration)return;
            const ctxReply=maidSystemReply('QD_MAID '+JSON.stringify(ctx),uuid);
            if(ctxReply)this.observeMaidReply(ctxReply);
          }catch{ /* Read-only model discovery must never interrupt play. */ }
        }
      }).catch(error=>this.diag.write({lane:'link',event:'maid-discovery-failed',msg:String(error)}));
    },1500).unref();
  }
  protected override extensionRespawn(refresh=true) {
    clearTimeout(this.surveyRead);
    clearTimeout(this.surveyCheckpoint);
    this.surveyApproach=undefined;
    this.surveyRead=undefined;
    if(refresh)this.refreshJournalOnEntry();
    this.peerPoses?.reset();
    clearTimeout(this.cooperationRecheck);
    this.cooperationRecheck=undefined;
    this.cooperationParty?.reset();
    this.partyCheckAt=this.examCheckAt=-Infinity;
    this.initialPage?.abort.abort();
    this.initialPage = undefined;
    this.examPage = undefined;
    this.pendingPurchases?.clear();
    this.recycleQuotes?.clear();
    this.shopLocations?.clear();
    this.trialEquipment?.clear();
    this.repairLookup?.clear();this.clearDeliveryReads?.();
    this.rationLookup?.clear();this.rationTicket=undefined;
    this.clearMerchant?.();
    this.stashMaterials?.clear();
    this.contractRelease?.reset();
    this.villageOrders?.reset();
    this.shelterExam?.clear(); this.housing?.clear(); this.rpgProgress?.reset(); this.guildEvidence?.clear(); this.trialSearch.reset(); this.nativeRpg.reset();
    this.resetChatPolicy(refresh?this.bridge?.bot??undefined:undefined);
    const mana=this.bridge?.agentManaState; if(mana!==undefined)this.combatSpells.noteMana(mana?.current??null);
  }
  protected override attachExtension(bot: Bot) {
    this.peerPoses?.reset();
    this.pendingPurchases?.clear();
    this.recycleQuotes?.clear();
    this.shopLocations?.clear();
    this.trialEquipment?.clear();
    this.repairLookup?.clear();this.clearDeliveryReads?.();
    this.rationLookup?.clear();this.rationTicket=undefined;
    this.clearMerchant?.();
    this.stashMaterials?.clear();
    this.housing?.clear();
    this.voiceBindings?.close();
    const generation = this.connectionGeneration;
    this.voiceBindings = new PositionVoiceBindings(bot, () =>
      !this.shuttingDown && this.bridge?.bot === bot && this.bridge.connected && this.bridge.connectionState?.ready === true &&
      generation === this.connectionGeneration ? readWorldIdentity(bot) : undefined);
    this.adventureGatherings = undefined;
    this.shelterExam?.clear();
    this.coBuild=undefined;
    this.rpgProgress?.reset();
    this.occupiedSites.reset();
    this.maidPort?.close();this.maidPort=null;this.maids.reset();
    this.clearCompanionWrites();
    this.releaseMaidIdentity?.();
    const releaseIdentity=bindEntityIdentityResolver(bot,entity=>this.maids.identityForEntity(entity));
    this.releaseMaidIdentity=releaseIdentity;
    try { this.maidPort=createMaidPort(bot); } catch(error) {
      this.diag.write({lane:'link',event:'maid-port-unavailable',msg:String(error)});
    }
    const port=this.maidPort;
    let lastCaptionState:string|undefined;
    const onMaid=(packet:unknown)=>{
      if(this.shuttingDown||this.bridge?.bot!==bot||generation!==this.connectionGeneration)return;
      if (packet && typeof packet === 'object' && 'channel' in packet &&
        (this.observePrivate(packet,bot)||this.numenNearby.payload(packet))) return;
      if (packet && typeof packet==='object' && 'channel' in packet && packet.channel==='mcagent:voice' &&
          'data' in packet && Buffer.isBuffer(packet.data) && packet.data.length<=4096 &&
          packet.data[0]===1 && packet.data.includes('"subscribed"')) {
        // Diagnostic only. The SDK checks the request-bound ASR lease independently.
        try {
          const ack=JSON.parse(packet.data.subarray(1).toString('utf8'));
          if(ack?.type==='voice_result'&&ack.state==='subscribed'){
            const events=ack.captionMode==='events'&&ack.captionsEnabled===true;
            const state=events?'events':'chat';
            if(lastCaptionState!==state){
              lastCaptionState=state;
              this.diag.write({lane:'link',event:'nearby-caption-subscription',msg:'附近字幕订阅回执',data:{events}});
            }
          }
        }catch{ /* An unrelated frame cannot change identity or subscription state. */ }
      }
      const reply=decodeMaidReply(packet,bot.player?.uuid??bot._client?.uuid);if(reply)this.observeMaidReply(reply);
    };
    bot._client.on('custom_payload',onMaid);
    const onLevel=()=>{
      if(this.bridge?.bot===bot && generation===this.connectionGeneration){
        this.peerPoses?.reset();
        this.resetChatPolicy(bot);
      }
    };
    bot._client.on('respawn',onLevel);
    bot._client.once('end',()=>{bot._client.off('respawn',onLevel);bot._client.off('custom_payload',onMaid);port?.close();releaseIdentity();
      if(this.bridge?.bot===bot && generation===this.connectionGeneration){
        this.peerPoses?.reset();
        this.resetChatPolicy();
      }
      if(this.releaseMaidIdentity===releaseIdentity){this.releaseMaidIdentity=null;this.maidPort=null;this.maids.reset();this.clearCompanionWrites();this.adventureGatherings=undefined;this.occupiedSites.reset();}});
    this.nativeRpg.reset();
    this.resetChatPolicy();
    this.observedCommands.clear();
    watchAgentFriendFlight(bot);
    bot.on('physicsTick',()=>{if(!this.shuttingDown)this.tryAutoCombatSpell(bot);});
    type Block=NonNullable<ReturnType<Bot['blockAt']>>;
    const circuit=(before:Block|null,after:Block|null)=>{
      if(!before||!after||before.name!==after.name||this.shuttingDown||
        generation!==this.connectionGeneration||this.bridge?.bot!==bot)return;
      const prop=after.name==='redstone_lamp'?'lit':/^(?:sticky_)?piston$/.test(after.name)?'extended':undefined;
      if(!prop)return;
      const {x,y,z}=after.position;
      const site=this.housing?.engineering;
      if(!site?.needsOutput(after.name,x,y,z))return;
      try{
        if(!bot.canSeeBlock?.(after))return;
        site.visibleEdge(this.housingViewer(),Date.now(),[x,y,z],after.name,before.getProperties()[prop],after.getProperties()[prop]);
      }catch{ /* Missing visibility or block state cannot prove an output transition. */ }
    };
    bot.on('blockUpdate',circuit);
    bot._client.once('end',()=>{bot.off('blockUpdate',circuit);});
    bot.on('death',()=>{this.trialSearch.reset();this.combatSpells.noteMana(null);});
    // A server relocation can change rooms without changing the dimension.
    // Wait for new room evidence instead of searching the previous room.
    bot.on('forcedMove',()=>this.trialSearch.relocate(bot.username,readWorldIdentity(bot).key));
    bot._client.on('custom_payload',(packet:{channel?:unknown;data?:unknown})=>{
      if (this.shuttingDown || this.bridge?.bot !== bot) return;
      if(packet.channel===MARKET_CHANNEL){
        if(generation===this.connectionGeneration){
          const read=this.housing.engineering.observe(packet.channel,packet.data,this.housingViewer());
          if(read&&this.canReadAtSpawn(read.command.slice(1)))this.scheduleEngineeringRead(bot,read);
          if(!read)this.repairStock('site');
        }
        return;
      }
      if(packet.channel===PROTECTION_CHANNEL){
        if(generation===this.connectionGeneration){
          this.checks?.observe(packet.channel,packet.data,this.housingViewer());
          this.publicStructureDenial(packet.data);
          this.coBuildHere()?.observePayload(packet.channel,packet.data);
        }
        return;
      }
      if (this.nativeRpg.packet(packet.channel, packet.data)) this.publishNativeRpg();
      const state=parseSkillsPayload(packet.channel,packet.data,rescue => {
        if (!this.peerPoses || generation !== this.connectionGeneration) return;
        const observer = this.rescueObserver();
        if (observer) this.peerPoses.snapshot(rescue,observer);
      });if(!state)return;
      if(packet.channel===VIEWER_STATE_CHANNEL){this.combatSpells.noteMana(state.mana?.current??null);this.combatSpells.noteAbilities(state.abilities);this.selfHealAvailable=this.combatSpells.hasAbility('selfheal');}
      else if(state.mana)this.combatSpells.noteMana(state.mana.current);
    });
  }
  private recheckTradeProgress(steps:readonly {skill?:string;outcome?:string;observation?:{kind?:string}}[],task:number){
    if(!this.merchantSupply||!steps.some(s=>['take','goto','use'].includes(s.skill??'')))return;
    const now=Date.now(),here=this.merchantOrder(now),settling=steps.some(s=>s.observation?.kind==='merchant-trade');
    if(here){
      if(settling&&this.merchantSupply.sale(here.view,here.order,task,steps,now))this.merchantRead('journal',true);
      else if(!this.merchantSupply.rosterKnown(here.view,here.order,now)&&this.merchantSlot(here.order.scope)?.working)
        this.merchantRead('guild.status');
    }else this.refreshSaleOnce(settling);
  }
  private localRecoveryAdvice(report:Parameters<TacticalMinecraftWorld['onTaskReport']>[0]){
    if(report.kind!=='blocked')return;
    const step=report.steps?.find(s=>s.outcome==='fail');
    if(!step?.skill)return;
    // Use only a native type lookup failure plus the current verified roster.
    // A translated block name, entity type or real player still takes precedence.
    if(step.skill==='find'){
      const name=/^不认识「([^「」\r\n]{1,64})」这种方块或实体/u.exec(step.why??'')?.[1];
      if(name && this.isCompanionTarget?.(name))
        return '[伙伴查找] 该目标在伙伴名册。先用 mc_companions list 核对当前位置和 companionId，再按需用 chat 或 follow。勿当玩家私聊，名册记录不代表已经会合。';
      return;
    }
    const body=this.bridge?.bot?.entity as {isInWater?:boolean;onGround?:boolean;vehicle?:unknown}|undefined;
    if(['goto','surface','swim','control'].includes(step.skill) && body?.isInWater===true
        && body.onGround===false && !body.vehicle && !(this.bridge?.bot as {vehicle?:unknown}|undefined)?.vehicle)
      return this.landings?.waterReturnHint?.(this.housingViewer?.());
  }
  protected override onTaskReport(report:Parameters<TacticalMinecraftWorld['onTaskReport']>[0]):void {
    const denied=deniedStation(report);
    const advice=denied?stationAdvice:this.localRecoveryAdvice(report);
    super.onTaskReport(advice?{...report,text:advice+'\n'+report.text}:report);
    if(report.taskId!==undefined&&this.lastFinishedTask?.taskId===report.taskId&&this.lastFinishedTask.steps===report.steps
      && report.steps){
      this.recheckTradeProgress?.(report.steps,report.taskId);
      if(report.kind==='blocked'&&report.steps.some(s=>s.skill==='build'&&s.outcome==='fail'&&
        /^放置未确认后的保护查询 deny: [^\r\n]{0,100}\bhousing_(?:outside_assigned_plot|public_road)\b/u.test(s.detail?.text??s.why??'')))
        this.checkLightPlot?.();
      // A failed post-plant can follow an actual harvest. Never carry forward
      // a positive pre-cut check across this partial terminal result.
      if(report.steps.some(s=>s.skill==='harvest'||s.outcome==='ok'&&['build','dig','excavate','level','use'].includes(s.skill??'')))this.checks?.clear();
      const check=this.housing?.engineering?.changed(report.steps,this.housingViewer(),Date.now());
      const bot=this.bridge?.bot;
      if(check&&bot&&this.canReadAtSpawn(check.command.slice(1))){
        setTimeout(()=>{
          if(!this.shuttingDown&&this.bridge?.bot===bot&&this.canReadAtSpawn(check.command.slice(1)))
            this.scheduleEngineeringRead(bot,check);
        },1250).unref();
      }
      if(report.kind==='done'&&report.steps.some(s=>s.skill==='goto')){
        this.checkSurveyArrival();
        this.checkTerrainJournal();
      }
    }
    if(report.taskId!==undefined&&this.lastFinishedTask?.taskId===report.taskId&&this.lastFinishedTask.steps===report.steps
      && report.steps?.some(s=>s.skill==='craft')){
      this.stations?.observe(report,this.housingViewer(),this.bridge?.bot??undefined,Date.now());
    }
  }
  protected override bagReadout(...args:Parameters<TacticalMinecraftWorld['bagReadout']>):ReturnType<TacticalMinecraftWorld['bagReadout']>{
    return companionItemReadout(super.bagReadout(...args));
  }
  protected override windowReadout(): ReturnType<TacticalMinecraftWorld['windowReadout']> {
    const result=companionItemReadout(super.windowReadout());
    const page=stashPage(result.data.title);
    return page ? {...result,text:stashWindowHint(page)+'\n'+result.text} : result;
  }
  private emptyQuoteBlock(step:SkillCall){
    if(step.skill!=='use'||step.item||step.target||step.open!==undefined||step.sleep||step.text!==undefined||
        step.sit!==undefined||!Array.isArray(step.at)||step.at.length!==3||!step.at.every(Number.isSafeInteger))return;
    const at=step.at as [number,number,number];
    const now=Date.now(),here=this.merchantOrder?.(now);
    if(!here||!this.merchantSupply.location(here.view,here.order,at,now))return;
    const block=this.bridge?.bot?.blockAt?.(new Vec3(...at));
    if(!block||!['air','cave_air','void_air'].includes(block.name))return;
    return '未执行。该收购报价指向实体，那个方块是空气。按现场实体类型和 entityId 用 use 查价，勿点报价坐标。'+(this.merchantLead(now)?.text??'');
  }
  protected override extensionAdmission(steps: readonly SkillCall[]) {
    for (const [index, step] of steps.entries()) {
      if(index===0&&step.skill==='goto'){
        const issue=this.housing?.engineering?.routeIssue?.(step,this.housingViewer?.());
        if(issue)return issue;
      }
      if(step.skill==='follow'||step.skill==='goto_player'){
        // Do not turn a display name into a player meeting or interrupt the
        // active task. A real player or a registered entity type may share it.
        if(this.isCompanionTarget?.(step.name)) return companionMovementHint(index,step.skill);
      }
      const command = step.skill === 'chat' ? step.text : step.skill === 'server_travel' ? step.command : undefined;
      if(step.skill==='use'&&steps.slice(0,index).every(s=>s.skill==='goto')){
        const invalid=this.emptyQuoteBlock?.(step);
        if(invalid)return '第 '+(index+1)+' 步不可用，整单'+invalid;
      }
      const claim=command&&submissionRef(command);
      if(claim){
        const view=this.housingViewer?.(),now=Date.now();
        const blocked=view&&this.rpgProgress?.guildClaimHold?.(view.ownerUuid,view.worldKey,now,claim.id,claim.run,claim.stage);
        if(blocked)return '第 '+(index+1)+' 步，整单未执行。'+blocked;
        // Do not let an impossible hand-in first empty the backpack.
        // Acquiring or moving goods into the bag remains valid; check those
        // at dispatch after the previous step's actual receipt.
        const delivery=this.deliveryCheck?.(now);
        if(delivery&&steps.slice(0,index).some(s=>s.skill==='stow'&&(!s.item||s.item.replace(/^minecraft:/u,'')===delivery.due.item)))
          return '第 '+(index+1)+' 步交付与前置存物冲突，整单未执行。'+delivery.hint;
      }
      const held=command?this.circuitAdmission(command):undefined;
      if(held&&index>0&&steps.slice(0,index).some(s=>s.skill==='build'||s.skill==='use'))
        return '第 '+(index+1)+' 步验收或交付受阻，整单未执行，前面的施工和操作也未发生。先单独提交合法 build，待成功后再分开操作开关，全部复位后另单验收。'+held;
      const denied = command && (held
        ??this.unavailablePhoto?.(command)
        ??this.merchantAdmission?.(command)
        ??(index===0?this.travelCycleIssue?.(command):null)??this.companionCommandIssue?.(command)??invitationAddressIssue(command,this.bridge?.bot?.username)
        ??this.villageOrders?.admission(command,this.housingViewer())
        ??this.contractRelease?.admission(command,this.housingViewer())
        ??(/\srecycle\s/iu.test(command)?this.recycleQuotes?.hold(command,this.housingViewer())?.text:null)
        ??(index===0&&isShopOrder(command)?this.pendingPurchases?.refusal(command,this.housingViewer())?.text:null)
        ??this.duplicateRoomSubmission(command)??this.checkStore(command));
      if (denied) return `第 ${index + 1} 步${denied}`;
      if (step.skill === 'server_travel') {
        const issue = this.landings?.mismatch(step, readWorldIdentity(this.bridge?.bot).key ?? '');
        if (issue?.block) return `第 ${index + 1} 步未发送。${issue.hint}`;
      }
    }
    return stashWindowMisuse(steps,()=>this.bridge?.bot ? stashPage(super.windowReadout().data.title) : null)
      ?? stashTakeAdmission(steps) ?? portableStorageMisuseNote(this.bridge?.bot ?? null, steps) ?? this.checkHousing(steps)
      ?? (steps[0]?.skill==='craft'?this.stations?.admission(steps,this.housingViewer(),this.bridge?.bot??undefined,Date.now())??null:null);
  }
  protected override extensionAdmissionNote(steps: readonly SkillCall[]): string | null {
    for(const step of steps){
      if((step.skill==='build'||step.skill==='level')&&step.dryRun&&'blueprint' in step&&step.blueprint){
        const issue=this.housing.preview(step,this.housingViewer(),this.housingDesign(step.blueprint));
        if(issue)return issue;
      }
    }
    for(const step of steps){
      if((step.skill==='build'||step.skill==='level')&&'blueprint' in step&&step.blueprint){
        const card=this.shelterCard();
        if(card&&card.phase!=='ready'&&card.phase!=='filed')return card.detail?this.roomPreview(step.blueprint)??null:examCue(card);
        const cue=!card&&this.pendingShelterCue();
        if(cue)return cue;
      }
    }
    const bot = this.bridge?.bot;
    const pos = bot?.entity?.position;
    if (!pos) return null;
    const curDim = String(readWorldIdentity(bot).key ?? bot.game?.dimension ?? '').replace(/^minecraft:/, '');
    let maxDist = 0;
    for (const step of steps) {
      if (step.skill === 'server_travel') {
        const issue = this.landings?.mismatch(step, curDim);
        if (issue && !issue.block) return issue.hint;
      }
      if (step.skill !== 'goto') continue;
      const stepDim = typeof (step as { dimension?: unknown }).dimension === 'string'
        ? String((step as { dimension?: string }).dimension).replace(/^minecraft:/, '')
        : '';
      if (!curDim || (stepDim && stepDim !== curDim)) continue;
      const at = (step as { at?: unknown }).at;
      if (!Array.isArray(at) || (at.length !== 2 && at.length !== 3)) continue;
      const x = typeof at[0] === 'number' && Number.isFinite(at[0]) ? at[0] : null;
      const zRaw = at.length === 2 ? at[1] : at[2];
      const z = typeof zRaw === 'number' && Number.isFinite(zRaw) ? zRaw : null;
      if (x === null || z === null) continue;
      const dist = Math.hypot(x - pos.x, z - pos.z);
      if(dist>5){
        const now=Date.now(),here=this.merchantOrder?.(now);
        const warning=here&&this.merchantSupply.route(here.view,here.order,now,x,
          at.length===3&&typeof at[1]==='number'?at[1]:undefined,z);
        if(warning)return warning+(this.merchantLead(now)?.text??'');
      }
      if (dist > maxDist) maxDist = dist;
    }
    if (maxDist < 500 || this.extensionRouteReference?.()) return null;
    return `[千灯纪长途提示] 这一单包含直线约 ${Math.round(maxDist)} 格的长途步行；本服支持公共传送点与远征传送，出发前可先用 mc_command {"action":"run","command":"/mycli waypoint"} 核对就近传送点，或按委托提示使用 /mycli guild travel <ID> 直达。`;
  }
  protected override createBridge(options: ConstructorParameters<typeof QiandengjiBridge>[0]) { return new QiandengjiBridge(options); }
}
export function createEngine(options: MinecraftWorldOptions) { return new QiandengjiEngine(options); }
