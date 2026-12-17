import { orderKey } from './order-key.ts';
import { PLACE_RULE_IDS } from './place-rules.ts';

/** Explicit offline labeling rules. The collector must bind them to the verified server scope.
 * Keep this module free of runtime dependencies so a reviewer need not launch the game or import the host. */
export const QIANDENGJI_PACK_TOOLS = [
  'mc_cast', 'mc_co_build', 'mc_combat_tactic', 'mc_flight_plan', 'mc_guide', 'mc_companions',
  'mc_photo', 'mc_query', 'mc_query_receipt', 'mc_railway', 'mc_skills', 'mc_task_action', 'mc_visual',
] as const;
type Data = Readonly<Record<string,unknown>>;
const record = (value: unknown): Data | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Data : undefined;
const isRuleId = (value: unknown) => typeof value === 'string'
  && /^(?:contract:|tm_|guild\.exam\.|trial\.|qiandengji:)[a-z0-9._:-]+$/iu.test(value);

// A server status submitted as a generic verification source is a mixed
// contract error. Do not infer a rule from a goal's prose, checks or labels.
function referencesRuleInPlan(value: unknown): boolean {
  const plan = record(value)?.plan;
  if (!Array.isArray(plan)) return false;
  for (const step of plan.slice(0,12)) {
    const verify = record(step)?.verify;
    const probes = Array.isArray(verify) ? verify.slice(0,8) : [verify];
    if (probes.some(probe => isRuleId(record(probe)?.source))) return true;
  }
  return false;
}
function hasRuleReference(tool: string, args: Data): boolean {
  if (tool === 'mc_goal' && (referencesRuleInPlan(args.add) || referencesRuleInPlan(args.revise))) return true;
  if (!['mc_goal','mc_do','mc_memory','mc_knowledge','mc_blueprint','mc_options','mc_analyze'].includes(tool)) return false;
  const list: unknown[] = [args, args.add, args.revise, args.milestone, args.done, args.entry];
  if (Array.isArray(args.steps)) list.push(...args.steps.slice(0,256));
  for (const item of list) {
    const value = record(item);
    if (!value) continue;
    for (const key of ['target','key','contractId','examId','query','kind','id','topic','siteId','source']) {
      if (isRuleId(value[key])) return true;
    }
  }
  return false;
}
/** For verified tool receipts only. Pass a pack-rule gate to the generic
 * classifier for these two cases and retain the origin alongside its bucket.
 * A locally denied repeat did not produce another server transaction. */
function orderRefusal(trace:{tool?:unknown;args?:unknown;failed?:unknown;code?:unknown;outcomeKind?:unknown}) {
  const args = record(trace?.args);
  if (trace?.failed !== true || trace.tool !== 'mc_command' || args?.action !== 'run'
    || typeof args.command !== 'string' || !orderKey(args.command)) return;
  if (trace.outcomeKind === 'fail_duplicate' && trace.code === 'shop_order_refused') return 'shop-local-replay';
  if (trace.outcomeKind === 'fail_precondition'
    && (trace.code === 'invalid_offer_or_quantity' || trace.code === 'insufficient_balance')) return 'shop-server-refusal';
}

export const QIANDENGJI_TRACE_RULES = {
  // The SDK tool remains mc_do. This is a transport alias, not an RPG rule.
  // Only bind to it after proving this pack, the connection and the actual world.
  taskTransport: {source:'mymc', tool:'mymc_do'},
  orderRefusal,
  tools: [...QIANDENGJI_PACK_TOOLS, 'mc_maids'], // historical wire name, never registered
  commandRoots: ['mycli', 'qdcompanion'],
  failureCodes: ['CAST_COOLDOWN', 'site_busy', 'another_contract_active', 'control_changed',
    'COMPANION_NOT_PLAYER','PARTY_MEMBER_UNVERIFIED','TRIAL_ENTRY_GUARD','PARTY_ROSTER_GUARD',
    'arguments.companion','command_admission','COMPANION_SEAT_RULE',
    ...PLACE_RULE_IDS.map(id => `protection.rule.${id}`)],
  hasRuleReference,
} as const;
