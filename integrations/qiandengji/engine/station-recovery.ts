import type {MinecraftBot as Bot, SkillCall} from 'agent-mc-world/extension';

type View={worldKey:string;ownerUuid:string;revision:number;connection:number};
type Step={skill?:string;outcome:string;why:string|null;detail?:{text:string};practiceInput?:{item?:string}};
type Receipt={kind:string;taskId?:number;steps?:Step[]};

export const stationAdvice='千灯纪地权拒绝放工作台，换相邻格、再合工作台或补木板都不能解决。保留原目标，找现成工作台、查 housing.status 回本人地块，或换陆路绕行；需要船才去取船或借船。';
export function deniedStation(report:Receipt){
  if(report.kind!=='blocked' || report.taskId===undefined)return;
  return report.steps?.find(step=>step.skill==='craft'&&step.outcome==='fail'
    && /放不下工作台[^\r\n]{0,160}deny:[^\r\n]{0,100}\bhousing_outside_assigned_plot\b/u.test(step.detail?.text??step.why??''));
}

/** A live, short-lived observation of a local placement refusal. Never infer
 * a global ban, read through unloaded chunks, or reject an alternate recipe. */
export class StationRecovery {
  private last?:{view:View;at:number;x:number;y:number;z:number;item?:string};
  observe(report:Receipt,view:View|undefined,bot:Bot|undefined,now:number){
    const denied=deniedStation(report), p=bot?.entity?.position;
    if(denied&&view&&p){
      this.last={view,at:now,x:p.x,y:p.y,z:p.z,item:denied.practiceInput?.item};
    }else if(this.last&&report.steps?.some(s=>s.skill==='craft'&&s.outcome==='ok'&&s.practiceInput?.item===this.last?.item)){
      this.last=undefined;
    }
  }
  hint(view:View|undefined,now:number){
    const d=this.last;
    if(!d||!view||d.view.ownerUuid!==view.ownerUuid||d.view.worldKey!==view.worldKey
      ||d.view.revision!==view.revision||d.view.connection!==view.connection||now<d.at||now-d.at>90_000)return '';
    return stationAdvice;
  }
  admission(steps:readonly SkillCall[],view:View|undefined,bot:Bot|undefined,now:number){
    const d=this.last,step=steps[0];
    if(!d?.item||steps.length!==1||step?.skill!=='craft'||step.grid||step.item!==d.item||
      !this.hint(view,now)||!bot?.entity?.position||now-d.at>15_000)return null;
    const p=bot.entity.position;
    if(Math.hypot(p.x-d.x,p.z-d.z)>2 || Math.abs(p.y-d.y)>1)return null;
    try{
      const table=bot.registry.blocksByName.crafting_table, product=bot.registry.itemsByName[d.item];
      if(!table||!product||bot.recipesAll(product.id,null,false).length||
        !bot.recipesAll(product.id,null,true).length||bot.findBlocks({matching:table.id,maxDistance:32,count:1}).length)return null;
      return '同地点刚被拒，原配方仍需工作台，未再次排队。'+stationAdvice;
    }catch{return null;}
  }
}
