// Conservative dry-site projection of AgentFriend StarterHouseValidator (direct_result_v1).
// Ownership, placement times, terrain and the server's actual bed selection cannot be inferred here.
type Grid = readonly (readonly (readonly string[])[])[];
type Point = [number,number];
const sides: Point[] = [[1,0],[-1,0],[0,1],[0,-1]];
const forward:Record<string,Point> = {east:[1,0],west:[-1,0],south:[0,1],north:[0,-1]};
const key = (x:number,z:number) => x+','+z;
const name = (s:string) => s.split('[')[0].replace(/^minecraft:/,'');
const facing = (s:string) => /(?:\[|,)facing=(north|west|south|east)[,\]]/.exec(s)?.[1];
const furniture = new Set(['chest','trapped_chest','barrel','crafting_table','furnace','blast_furnace',
  'smoker','smithing_table','cartography_table','fletching_table','loom']);
function material(state:string) {
  const n=name(state);
  if (!n || /^(air|cave_air|structure_void|void_air|torch|wall_torch)$/.test(n)) return 'air';
  if (furniture.has(n)) return 'furniture';
  if (/^(?:glass|tinted_glass|\w+_stained_glass)$/.test(n)) return 'glass';
  if (/^(?:glass_pane|\w+_stained_glass_pane)$/.test(n)) return 'pane';
  if (/_(stairs|slab)$/.test(n)) return 'roof';
  if (/^(?:\w+_(?:planks|log|wood|stem|hyphae|concrete|wool|terracotta)|cobblestone|mossy_cobblestone|stone|smooth_stone|bricks|stone_bricks|mossy_stone_bricks|deepslate_bricks|cobbled_deepslate|deepslate|andesite|granite|diorite|sandstone|terracotta|dirt|grass_block|packed_mud|mud_bricks|bookshelf)$/.test(n))return 'solid';
  return 'unknown';
}
function flood(seeds:Point[],accept:(x:number,z:number)=>boolean,limit=Infinity){
  const seen=new Set(seeds.map(([x,z])=>key(x,z)));
  const points=seeds.slice();
  for(const [x,z] of points)for(const [dx,dz] of sides){
    const a=x+dx,b=z+dz,k=key(a,b);
    if(seen.has(k)||!accept(a,b))continue;
    seen.add(k);points.push([a,b]);
    if(seen.size>limit)return {seen,points};
  }
  return {seen,points};
}
export type ShelterFit = { missing:string[]; cells:number; structural:number; bed?:[number,number,number] };
const fail=(...missing:string[]):ShelterFit=>({missing,cells:0,structural:0});

export function inspectShelter(layers:Grid):ShelterFit {
  const at=(x:number,y:number,z:number)=>layers[y]?.[z]?.[x]??'';
  const feet:[number,number,number][]=[];
  let hasDoor=false,hasGlass=false;
  function block(x:number,y:number,z:number){
    const s=at(x,y,z), n=name(s);
    if(!/_(?:door|bed)$/.test(n))return material(s);
    const dir=facing(s);
    if(!dir)return 'unknown';
    const [dx,dz]=forward[dir];
    const door=n.endsWith('_door');
    const [first,second]=door?['half=lower','half=upper']:['part=foot','part=head'];
    const start=s.includes(first), step=start?1:-1;
    const other=door?at(x,y+step,z):at(x+dx*step,y,z+dz*step);
    if(!(start||s.includes(second))||name(other)!==n||!other.includes(start?second:first)||facing(other)!==dir)return 'unknown';
    return door?(start?'door':'top'):(start?'bed':'head');
  }
  layers.forEach((layer,y)=>layer.forEach((row,z)=>row.forEach((s,x)=>{
    if(!s||!/(?:_bed|_door|glass)/.test(s))return;
    const k=block(x,y,z);
    if(k==='bed')feet.push([x,y,z]);
    if(k==='door')hasDoor=true;
    if(k==='glass'||k==='pane')hasGlass=true;
  })));
  const missing=[...(!feet.length?['完整床']:[]),...(!hasDoor?['双格门']:[]),...(!hasGlass?['外窗玻璃']:[])];
  if(!feet.length)return fail(...missing);
  // Keep the assessment of each room separate. Never union features across bedrooms.
  function room([bx,y,bz]:[number,number,number]):ShelterFit {
    const k=(x:number,z:number,h=0)=>block(x,y+h,z);
    const clear=(x:number,z:number)=>k(x,z)==='air'&&k(x,z,1)==='air';
    const inside=flood([[bx,bz]],(x,z)=>['bed','head','furniture','air'].includes(k(x,z))&&k(x,z,1)==='air',225);
    if(inside.points.length>225||inside.points.some(([x,z])=>Math.abs(x-bx)>15||Math.abs(z-bz)>15))
      return fail(...missing,'房间敞开或过大');
    const walk=flood([[bx,bz]],(x,z)=>inside.seen.has(key(x,z))&&k(x,z)!=='furniture').seen;
    const xs=inside.points.map(p=>p[0]),zs=inside.points.map(p=>p[1]);
    const l=Math.min(...xs)-2,r=Math.max(...xs)+2,t=Math.min(...zs)-2,b=Math.max(...zs)+2;
    let floor=inside.seen.size>=9&&r-l>=6&&b-t>=6,walls=true,window=false,door=false,head=false;
    const perimeter=new Map<string,Point>();
    let covered=0,solid=0;
    for(const [x,z] of inside.points){
      head ||= k(x,z)==='head';
      floor &&= ['glass','solid'].includes(k(x,z,-1));
      for(let h=2;h<=8;h++){
        const v=k(x,z,h);
        if(v==='unknown')break;
        if(['solid','glass','roof'].includes(v)){covered++;break;}
      }
      for(const [dx,dz] of sides){
        const a=x+dx,c=z+dz,id=key(a,c);
        if(!inside.seen.has(id))perimeter.set(id,[a,c]);
      }
    }
    const seeds:Point[]=[];
    for(let x=l;x<=r;x++)for(let z=t;z<=b;z++)if((x===l||x===r||z===t||z===b)&&clear(x,z))seeds.push([x,z]);
    const outside=flood(seeds,(x,z)=>x>=l&&x<=r&&z>=t&&z<=b&&!perimeter.has(key(x,z))&&!inside.seen.has(key(x,z))&&clear(x,z)).seen;
    for(const [x,z] of perimeter.values()){
      const low=k(x,z),high=k(x,z,1),portal=low==='door'&&high==='top';
      walls &&= portal||[low,high].every(v=>['solid','glass','pane'].includes(v));
      if(low==='solid'&&high==='solid')solid++;
      for(const [dx,dz] of sides){
        if(!outside.has(key(x+dx,z+dz)))continue;
        window ||= [low,high].some(v=>v==='glass'||v==='pane');
        door ||= portal&&walk.has(key(x-dx,z-dz))&&k(x+dx,z+dz,-1)==='solid';
      }
    }
    const checks={'完整床及净空':head&&k(bx,bz,1)==='air','至少3×3实底':floor,'两格高封墙':walls&&solid>=4,
      '全覆盖屋顶':covered===inside.seen.size,'外窗':window,'可通行外门及门外实底':door};
    return {missing:Object.entries(checks).filter(([,ok])=>!ok).map(([label])=>label),cells:inside.seen.size,
      structural:inside.seen.size+covered+perimeter.size*2,bed:[bx,y,bz]};
  }
  // The live validator only tries a limited number of nearby beds. Bound work on custom plans too.
  return feet.slice(0,4).map(room).sort((a,b)=>a.missing.length-b.missing.length)[0];
}
