import {expect,it} from 'vitest';
import {isProtectedCatch} from '../integrations/qiandengji/engine/catch-policy.ts';

const compound=(value:unknown)=>({type:'compound',value});
const tag=compound({evenmorefish:compound({'emf-fish-name':{type:'string',value:'Example'}})});
const component={type:'custom_data',data:tag};
it('excludes only marked catches on this profile, with raw and prismarine stacks',()=>{
  expect(isProtectedCatch({name:'cod',components:[component]})).toBe(true);
  expect(isProtectedCatch({name:'cod',componentMap:new Map([['custom_data',component]])})).toBe(true);
  expect(isProtectedCatch({nbt:tag})).toBe(true);
  expect(isProtectedCatch({components:[{type:'minecraft:custom_data',data:{evenmorefish:{'emf-fish-name':'Rare'}}}]})).toBe(true);
});
it('never promotes a display string or another metadata field to a food veto',()=>{
  for(const x of [{name:'cod'},{name:'salmon',displayName:'evenmorefish:emf-fish-name'},
    {nbt:compound({evenmorefish:compound({'emf-fish-length':8})})},
    {components:[{type:'lore',data:tag}]},{components:[null]},null])
    expect(isProtectedCatch(x)).toBe(false);
});
