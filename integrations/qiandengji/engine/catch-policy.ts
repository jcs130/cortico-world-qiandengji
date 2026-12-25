// On this server EvenMoreFish prevents eating trophies. Its catch marker is
// on the stack itself, not a property of a species, a display name or a slot.
type Fields = Record<string, unknown>;
const fields = (v:unknown):Fields|undefined =>
  v && typeof v==='object' && !Array.isArray(v) ? v as Fields : undefined;
function compound(v:unknown) {
  const x=fields(v);
  return x?.type==='compound' ? fields(x.value) : x;
}

export function isProtectedCatch(stack:unknown):boolean {
  const item=fields(stack);
  if (!item) return false;
  const map=item.componentMap;
  const part=(map instanceof Map ? map.get('custom_data') ?? map.get('minecraft:custom_data') : undefined)
    ?? (Array.isArray(item.components) ? item.components.find(p=>
      p?.type==='custom_data' || p?.type==='minecraft:custom_data') : undefined);
  const data=compound(part?.data ?? item.nbt);
  const fish=compound(data?.evenmorefish);
  return !!fish && Object.hasOwn(fish,'emf-fish-name');
}
