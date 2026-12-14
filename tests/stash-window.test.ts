import {expect,it} from 'vitest';
import {stashWindowMisuse,stashPage,stashWindowHint} from '../integrations/qiandengji/engine/storage-trade-query.ts';

it('distinguishes paged trial storage from a chest with a similar name',()=>{
  expect(stashPage('§a个人试炼箱 · 10/10')).toBe(10);
  expect(stashPage('个人试炼箱')).toBeNull();
  expect(stashPage('个人试炼箱 · 11/10')).toBeNull();
  expect(stashPage('箱子')).toBeNull();
  expect(stashWindowHint(3)).toContain('"arguments":["3"]');
});

it('rejects the entire implicit chest sweep before movement, including the open-window variant',()=>{
  const take={skill:'take',item:'stone',count:9} as const;
  const remote=()=>2;
  expect(stashWindowMisuse([...Array(36).fill(take),{skill:'menu_close'}],remote)).toContain('storage.stash');
  expect(stashWindowMisuse([{...take,from:'open'}],remote)).toContain('全局槽');
  expect(stashWindowMisuse([{skill:'chat',text:'/mycli arena stash page 6'},take],()=>null)).toContain('"6"');
  expect(stashWindowMisuse([{skill:'chat',text:'/mycli arena rewards'},take],()=>null)).toContain('"1"');
  expect(stashWindowMisuse([take],()=>null)).toBeNull();
  expect(stashWindowMisuse([{...take,at:[2,64,3]}],remote)).toBeNull();
  expect(stashWindowMisuse([{skill:'menu_close'},take],remote)).toBeNull();
  expect(stashWindowMisuse([{skill:'chat',text:'/mycli arena stash take 1 8'}],remote)).toBeNull();
});
