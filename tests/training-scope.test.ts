import { describe,it,expect } from 'vitest';
import { AgentFriendProtection } from '../integrations/qiandengji/engine/agentfriend-protection.ts';
import { QIANDENGJI_PACK_TOOLS, QIANDENGJI_TRACE_RULES as rules } from '../integrations/qiandengji/engine/training-scope.ts';

describe('server pack evidence for optional offline training triage',()=>{
  it('keeps current tools and old wire aliases separate',()=>{
    expect(new Set(QIANDENGJI_PACK_TOOLS).size).toBe(13);
    expect(QIANDENGJI_PACK_TOOLS).toContain('mc_companions');
    expect(QIANDENGJI_PACK_TOOLS).not.toContain('mc_maids');
    expect(rules.tools).toContain('mc_maids');
    expect(rules.tools).not.toContain('mc_do');
    expect(rules.taskTransport).toEqual({source:'mymc',tool:'mymc_do'});
    expect(rules.tools).not.toContain(rules.taskTransport.tool);
    expect(rules.commandRoots).toContain('mycli');
    expect(rules.commandRoots).not.toContain('warp');
    expect(rules.failureCodes).toContain('CAST_COOLDOWN');
  });
  it('declares the same closed set for native placement denials and offline outcome attribution',()=>{
    const guard = new AgentFriendProtection({on() {}} as never,()=>{});
    expect(guard.placeRuleIds).toEqual(['housing_outside_assigned_plot','housing_public_road']);
    expect(rules.failureCodes.filter(code=>code.startsWith('protection.rule.')))
      .toEqual(guard.placeRuleIds.map(code=>'protection.rule.'+code));
    expect(rules.failureCodes).not.toContain('protection-denied');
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

it('identifies debounced shop orders separately from specific negative server receipts',()=>{
  const body={tool:'mc_command',args:{action:'run',command:'/mycli trade shop buy fixture_1 2'},failed:true,
    code:'insufficient_balance',outcomeKind:'fail_precondition'};
  const server=rules.orderRefusal;
  expect(server(body)).toBe('shop-server-refusal');
  expect(server({...body,code:'invalid_offer_or_quantity'})).toBe('shop-server-refusal');
  expect(server({...body,code:'shop_order_refused',outcomeKind:'fail_duplicate'})).toBe('shop-local-replay');
  for(const change of [{tool:'mc_chat'},{failed:false},{code:'body_busy'},{code:'shop_order_refused'},
      {outcomeKind:'fail_duplicate'},{args:{action:'suggest',command:body.args.command}},
      {args:{action:'run',command:body.args.command+'\n/say hello'}},{args:{action:'run',command:'/mycli trade shop list'}},
      {args:{action:'run',command:'/mycli trade shop buy fixture_1 0'}},{args:null}]) {
    expect(server({...body,...change})).toBeUndefined();
  }
  // Do not match those codes without authenticating the operation.
  for(const id of ['insufficient_balance','invalid_offer_or_quantity','shop_order_refused'])
    expect(rules.failureCodes).not.toContain(id);
});
