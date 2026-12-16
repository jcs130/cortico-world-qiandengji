import { describe,it,expect } from 'vitest';
import { QIANDENGJI_PACK_TOOLS, QIANDENGJI_TRACE_RULES as rules } from '../integrations/qiandengji/engine/training-scope.ts';

describe('server pack evidence for optional offline training triage',()=>{
  it('keeps current tools and old wire aliases separate',()=>{
    expect(new Set(QIANDENGJI_PACK_TOOLS).size).toBe(13);
    expect(QIANDENGJI_PACK_TOOLS).toContain('mc_companions');
    expect(QIANDENGJI_PACK_TOOLS).not.toContain('mc_maids');
    expect(rules.tools).toContain('mc_maids');
    expect(rules.tools).not.toContain('mc_do');
    expect(rules.commandRoots).toContain('mycli');
    expect(rules.commandRoots).not.toContain('warp');
    expect(rules.failureCodes).toContain('CAST_COOLDOWN');
  });
  it('recognizes typed fields but never labels narrative or user messages as server rules',()=>{
    for (const target of ['contract:db_01','trial.status','tm_test','guild.exam.status']) {
      expect(rules.hasRuleReference('mc_goal',{add:{target}})).toBe(true);
      expect(rules.hasRuleReference('mc_goal',{add:{description:target}})).toBe(false);
      expect(rules.hasRuleReference('mc_chat',{target})).toBe(false);
      expect(rules.hasRuleReference('mc_memory',{content:target})).toBe(false);
    }
    expect(rules.hasRuleReference('mc_do',{steps:[{skill:'chat',text:'tm_test'}]})).toBe(false);
    expect(rules.hasRuleReference('mc_goal',{target:'contract:foo and prose'})).toBe(false);
  });
});

it('recognizes pack identifiers only in typed verification sources of goal steps',()=>{
  for (const op of ['add','revise']) {
    const goal = (step:unknown)=>({[op]:{plan:[{do:'travel'},step]}});
    for (const source of ['trial.status','guild.exam.status','contract:join','tm_test','qiandengji:trial']) {
      for (const verify of [{source}, [{source:'inventory'}, {source}]]) {
        expect(rules.hasRuleReference('mc_goal',goal({verify}))).toBe(true);
        expect(rules.hasRuleReference('mc_do',goal({verify}))).toBe(false);
      }
      expect(rules.hasRuleReference('mc_goal',goal({do:source,judgment:source,verify:{source:'status',check:source}}))).toBe(false);
    }
    expect(rules.hasRuleReference('mc_goal',goal({verify:[null,{},'trial.status',{source:'trial.status now'}]}))).toBe(false);
  }
});
