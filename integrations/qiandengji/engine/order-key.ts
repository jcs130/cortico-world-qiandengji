/** Same normalized sku and units for live dispatch, refusal guards and offline review. */
export function orderKey(command:string):string|undefined {
  const m=/^\/mycli +trade +shop +buy +([a-z0-9_]{1,64})(?: +([1-9]\d{0,5}))?$/i.exec(command.trim());
  if (!m) return;
  const id=m[1].toLowerCase(), quantity=m[2]??'1';
  return id+' '+quantity;
}
