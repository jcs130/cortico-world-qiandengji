import { expect, it } from 'vitest';
import { RpgProgress } from '../integrations/qiandengji/engine/rpg-progress.ts';
import { TrialSearchState } from '../integrations/qiandengji/engine/trial-search.ts';

const uuid='00000000-0000-4000-8000-000000000002';
const trial=new TrialSearchState().facts();
const focus={goal:{slot:2,next:'收木板'},goals:[
  {slot:1,status:'blocked',text:'等入口恢复',blockerReason:'阶段 clear_temple'},
  {slot:2,text:'修营地'},
]};
function observe(extra:Record<string,unknown>={},dungeon=false,subjectUuid=uuid){
  const r=new RpgProgress();
  r.bind('minecraft:overworld');
  const item={group:'guild',state:'active',phase:'active',journalState:'in_progress',reason:'observed'};
  r.observe('MC_JOURNAL '+JSON.stringify({
    schemaVersion:1,type:'journal',scope:'self',readOnly:true,subjectUuid,filter:'all',groups:['guild','skills'],
    page:1,pages:1,pageSize:7,items:[
      {...item,itemId:'story:act2_quest',sourceSystem:'story',sourceId:'act2_quest',
        nextCommand:'/mycli dungeon info temple',stages:[{id:'clear_temple',current:true}],...extra},
      ...(dungeon?[{...item,itemId:'dungeon:temple',sourceSystem:'dungeon',sourceId:'temple',
        runId:'run-1',phase:'fighting',nextCommand:'/mycli dungeon status temple'}]:[]),
    ],
  }),'me',uuid,1000);
  return r;
}
it('keeps a standing story visible without turning it into a competing next step',()=>{
  const r=observe(), rows=r.facts(trial,1100);
  expect(r.brief(rows,1100)).toContain('下一步 /mycli dungeon info temple');
  const hint=r.brief(rows,1100,focus);
  expect(hint).toContain('active 当前clear_temple 奖励 unknown 可选线索 /mycli dungeon info temple');
  expect(hint).toContain('#1 受阻，查 mc_query journal ["story"] 复核');
  expect(r.brief(rows,1100,{...focus,goals:[{...focus.goals[0],blockerReason:'clear_temple_old'},focus.goals[1]]})).not.toContain('#1');
  expect(r.facts(trial,1100)).toEqual(rows);
  expect(r.brief(rows,1100,{...focus,goal:{slot:2,next:'处理 clear_temple'}})).not.toContain('可选线索');
  r.bind('minecraft:else');
  expect(r.brief(r.facts(trial,1150),1150,focus)).toBe('');
  expect(observe({},false,'wrong').facts(trial,1100)).toEqual([]);
});
it('preserves accepted, participating, limited, reward and verification instructions',()=>{
  for(const r of [observe({},true),observe({acceptedAt:900}),observe({participant:true}),observe({expiresAt:2200}),
    observe({rewardClaimed:false}),observe({canSubmit:true}),observe({journalState:'ready_to_claim'})]){
    const rows=r.facts(trial,1100);
    expect(r.brief(rows,1100,focus)).toContain('下一步 /mycli dungeon info temple');
    expect(r.brief(rows,1100,focus)).toEqual(r.brief(rows,1100));
  }
});
