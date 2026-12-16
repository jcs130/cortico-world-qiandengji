/** Explicit offline labeling rules. The collector must bind them to the verified server scope.
 * Keep this module dependency-free so a reviewer need not launch the game or import the host. */
export const QIANDENGJI_PACK_TOOLS = [
  'mc_cast', 'mc_co_build', 'mc_combat_tactic', 'mc_flight_plan', 'mc_guide', 'mc_companions',
  'mc_photo', 'mc_query', 'mc_query_receipt', 'mc_railway', 'mc_skills', 'mc_task_action', 'mc_visual',
] as const;
type Data = Readonly<Record<string,unknown>>;
const record = (value: unknown): Data | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Data : undefined;
function hasRuleReference(tool: string, args: Data): boolean {
  if (!['mc_goal','mc_do','mc_memory','mc_knowledge','mc_blueprint','mc_options','mc_analyze'].includes(tool)) return false;
  const list: unknown[] = [args, args.add, args.revise, args.milestone, args.done, args.entry];
  if (Array.isArray(args.steps)) list.push(...args.steps.slice(0,256));
  for (const item of list) {
    const value = record(item);
    if (!value) continue;
    for (const key of ['target','key','contractId','examId','query','kind','id','topic','siteId','source']) {
      const v = value[key];
      if (typeof v === 'string' && /^(?:contract:|tm_|guild\.exam\.|trial\.|qiandengji:)[a-z0-9._:-]+$/iu.test(v)) return true;
    }
  }
  return false;
}
export const QIANDENGJI_TRACE_RULES = {
  tools: [...QIANDENGJI_PACK_TOOLS, 'mc_maids'], // historical wire name, never registered
  commandRoots: ['mycli', 'qdcompanion'],
  failureCodes: ['CAST_COOLDOWN', 'site_busy', 'another_contract_active', 'control_changed',
    'COMPANION_NOT_PLAYER','PARTY_MEMBER_UNVERIFIED','TRIAL_ENTRY_GUARD','PARTY_ROSTER_GUARD',
    'arguments.companion','command_admission','COMPANION_SEAT_RULE'],
  hasRuleReference,
} as const;
