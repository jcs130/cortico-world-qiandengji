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
  for (const text of ['我让 Worker 去挖了','后台在搭庇护所呢～','交给 mc_worker 了','后台在帮我做']) {
    assert.equal(splitGameSpeech('mc_chat',{text}),true);
    assert.equal(splitGameSpeech('mc_voice',{action:'speak',text}),true);
    assert.equal(splitGameSpeech('mc_do',{steps:[{skill:'chat',text:'/msg Test '+text}]}),true);
    assert.deepEqual(JSON.parse(gameDraft(JSON.stringify({kind:'reply',text}))),{kind:'handoff'});
  }
  for (const text of ['我先把屋顶补上，朋友帮我找木头。','直播间后台在哪？','你说的 Worker 是什么？','我去舞台后台找道具。','/msg Worker 你在吗？']) {
    assert.equal(splitGameSpeech('mc_chat',{text}),false);
    const reply = JSON.stringify({kind:'reply',text});
    assert.equal(gameDraft(reply),reply);
  }
  assert.equal(splitGameSpeech('mc_memory',{text:'后台在搭庇护所'}),false);
});
