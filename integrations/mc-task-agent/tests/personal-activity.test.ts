import test from 'node:test';
import assert from 'node:assert/strict';
import { personalActivity, splitGameSpeech, gameDraft } from '../src/personal-activity.ts';

test('an accepted plan keeps the busy marker, not a second speaker or unverified results', () => {
  const start = personalActivity('搭小屋',0);
  assert.match(start,/正在做任务.*我.*搭小屋.*准备/);
  assert.doesNotMatch(start,/后台|工单|worker|已完成/iu);
  assert.match(personalActivity('收木头',4,'mc_do(blocked)'), /上一步没做完/);
});
test('the same speaker owns direct text, private chat, voice and fast drafts', () => {
  for (const text of ['我让 Worker 去挖了','后台在搭庇护所呢～','交给 mc_worker 了','后台在帮我做','主堡还没清完。已经安排人手去分批清理和补设施啦～','我派了人去砍树','我让工人接着做','我已经安排[轻笑]好人手了']) {
    assert.equal(splitGameSpeech('mc_chat',{text}),true);
    assert.equal(splitGameSpeech('mc_voice',{action:'speak',text}),true);
    assert.equal(splitGameSpeech('mc_do',{steps:[{skill:'chat',text:'/msg Test '+text}]}),true);
    assert.deepEqual(JSON.parse(gameDraft(JSON.stringify({kind:'reply',text}))),{kind:'handoff'});
  }
  for (const text of ['我先把屋顶补上，朋友帮我找木头。','直播间后台在哪？','你说的 Worker 是什么？','我去舞台后台找道具。','/msg Worker 你在吗？','我先清理外墙，再自己补上工作台。','我没安排人手去施工。','你安排人手了吗？','我有点缺人手','小明已经安排人手修路，我去收木头。','我请小明帮我搭屋顶，他答应了。']) {
    assert.equal(splitGameSpeech('mc_chat',{text}),false);
    const reply = JSON.stringify({kind:'reply',text});
    assert.equal(gameDraft(reply),reply);
  }
  assert.equal(splitGameSpeech('mc_memory',{text:'后台在搭庇护所'}),false);
});
test('active plan acceptance preserves the machine receipt and adds ownership only once',async()=>{
  const {personalStart}=await import('../src/personal-activity.ts');
  const raw={id:'job-1',run:'one',status:'running',result:null},s=JSON.stringify(raw);
  for(const action of ['start','resume']){
    const {perspective,...rest}=JSON.parse(personalStart(action,s));
    assert.deepEqual(rest,raw);
    assert.match(perspective,/我自己.*没确认进度/);
  }
  assert.equal(personalStart('status',s),s);
  assert.equal(personalStart('start','{}'),'{}');
  assert.equal(personalStart('start','error'),'error');
});
