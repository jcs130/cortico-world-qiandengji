import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRecoveryOrder, recoveryChoices } from '../src/recovery.ts';
const key='skills/minecraft-method/scripts/params.json';
const order=['fuel','storage','inventory'];
const raw=JSON.stringify({order});
test('accepts the compact order and the equivalent single params file',()=>{
  for(const reply of [raw,'```json\n'+raw+'\n```', JSON.stringify({files:{[key]:raw}})])
    assert.deepEqual(parseRecoveryOrder(reply),order);
});
test('refuses unrelated file edits, truncated or ambiguous answers and repeat actions',()=>{
  for(const reply of [raw.slice(0,-1),'please '+raw,raw+raw,'null','{}','{"order":[]}',
    JSON.stringify({files:{[key]:raw,'skills/minecraft-method/scripts/run.js':'return false'}}),
    JSON.stringify({files:{[key]:JSON.stringify({order,command:'noop'})}}),
    JSON.stringify({order,files:{[key]:raw}}),JSON.stringify({order:['repeat']}),
    JSON.stringify({order:['fuel','fuel']}),JSON.stringify({order:['invalid.id']})])
    assert.throws(()=>parseRecoveryOrder(reply));
});

test('a manual mentioning unrelated probes does not expand the active choices',()=>{
  const one='Allowed probes (unordered): inspect, site-history. fuel storage inventory';
  assert.deepEqual(recoveryChoices(one),['inspect','site-history']);
  assert.deepEqual(recoveryChoices(one+' '+one),['inspect','site-history']);
  assert.deepEqual(recoveryChoices(one+' Allowed probes (unordered): horizontal.'),[]);
  assert.deepEqual(recoveryChoices('description only'),[]);
});
