import { it, expect } from 'vitest';
import { GuildEvidence } from '../integrations/qiandengji/engine/guild-evidence.ts';
it('keeps similar guild IDs separate and never promotes a blocked board row to completion',()=>{
  const g=new GuildEvidence();
  g.observe('tm_watch_report 侦察 · 去营地 [completed_once] · 声望+12',100);
  g.observe('tm_field_report 密令 · 去营地 [exam_contract_incompatible] · 声望+8',100);
  const wrong={content:'公会委托 tm_field_report 返回 exam_contract_incompatible，看板显示已 completed_once。'};
  expect(g.conflict(wrong,101)).toContain('tm_field_report');
  expect(g.conflict({content:'tm_watch_report 已完成。tm_field_report 暂不可接。'},101)).toBeNull();
  expect(g.conflict({summary:'tm_field_report 不是已完成。'},101)).toBeNull();
  expect(g.conflict(wrong,120101)).toBeNull();
  g.observe('tm_field_report 密令 · 去营地 [completed_once]',200);
  expect(g.conflict(wrong,201)).toBeNull();
  g.clear();
  g.observe('<Player> tm_field_report 密令 · 去营地 [exam_contract_incompatible]',300);
  expect(g.conflict(wrong,301)).toBeNull();
});
