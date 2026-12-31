import { expect,it } from 'vitest';
import { selectedStoreMatch } from '../integrations/qiandengji/engine/selected-store.ts';
const ownerUuid='11111111-1111-4111-8111-111111111111', requestId='22222222-2222-4222-8222-222222222222';
const view={ownerUuid,connection:1,revision:2,worldKey:'minecraft:overworld'};
const line='/mycli inventory store --keep minecraft:bread=1 --keep minecraft:emerald=1';
const keep={'minecraft:bread':1,'minecraft:emerald':1};
const base={schemaVersion:1,playerUuid:ownerUuid,action:'store_selected',dryRun:false,success:true,
  reason:'nothing_to_move',moved:0,plannedItems:0,freedSlots:0,plannedFreedSlots:0,items:{},keep,
  includeHotbar:false,carriedBefore:keep,carriedAfter:keep,projectedCarried:keep,quotedMana:0,manaSpent:0,
  leftForCapacity:0,leftForUnavailableChest:0};
const moved={reason:'completed',requestId,moved:3,plannedItems:3,items:{'minecraft:bread':3},
  carriedBefore:{...keep,'minecraft:bread':4}};
const event=(patch:object={})=>'MC_INVENTORY_BATCH '+JSON.stringify({...base,...patch});
const decode=(cmd=line,viewer=view)=>selectedStoreMatch(cmd,viewer,(key,debit)=>Object.assign(()=>null,{debit,transferKey:key})) as
  {transferKey:string;debit:(line:string)=>unknown}|undefined;
it('binds selected deposits to the observed owner and connection, irrespective of option order',()=>{
  const ref=decode()!.transferKey;
  expect(decode('/mycli inventory store  --json --keep minecraft:emerald=1 --keep minecraft:bread=01')?.transferKey).toBe(ref);
  for(const other of [{ownerUuid:requestId},{connection:2},{revision:3},{worldKey:'minecraft:custom'}])
    expect(decode(line,{...view,...other})?.transferKey).not.toBe(ref);
  for(const x of [' --dry-run',' --help',' --unknown',' --keep minecraft:bread=1'])
    expect(decode(line+x)).toBeUndefined();
  expect(decode('/mycli inventory store')).toBeUndefined();
  expect(decode(line+' --include-hotbar')!.transferKey).not.toBe(ref);
  expect(decode(line.replace('bread=1','bread=2'))!.transferKey).not.toBe(ref);
});
it('negative terminal is not a deposit, preview or personal stock proof',()=>{
  const receive=decode()!.debit;
  expect(receive(event())).toEqual({rejected:expect.stringContaining('未腾格')});
  expect(receive(event(moved))).toEqual({debits:{bread:3}});
  for(const patch of [{playerUuid:requestId},{success:false},{schemaVersion:2},{action:'store'},{dryRun:true},
    {keep:{'minecraft:bread':1}},{keep:{...keep,'minecraft:emerald':2}},{leftForUnavailableChest:1},
    {includeHotbar:true},{requestId},{reason:'preview'},{outcomeUnknown:true},{...moved,requestId:'x'},
    {...moved,carriedBefore:keep},{...moved,projectedCarried:{}},{...moved,items:{'minecraft:stone':3}}])
    expect(receive(event(patch))).toBeNull();
  expect(receive(event()+'…')).toBeNull();
  expect(receive('chat '+event())).toBeNull();
});
