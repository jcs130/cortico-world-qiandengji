import type { SupplyDelivery } from './contract-receipt.ts';
import { attemptScope } from './rpg-progress.ts';

type Step = {do:string;verify:readonly unknown[]|null;judgment:string|null;state:string};
type Candidate = {
  slot:number; at:number; text:string; status?:string; revisionStartedAt?:number; evidenceScope?:string;
  kind?:string|null; target?:string|null; blueprint?:string|null; projectId?:string|null; siteId?:string|null;
  structureId?:string|null; progress?:unknown; delivery?:unknown; signAnchor?:unknown; recheckHold?:boolean;
  plan:{steps:readonly Step[]};
};

// A guild outcome can retire a preparation checklist. It cannot verify its
// steps. In particular, staged crafting may never hold all the ingredients
// at once. Leave mixed goals, surplus stock and physical rewards alone.
export function deliveredSupplyGoal<T extends Candidate>(goals:readonly T[],receipt:SupplyDelivery):T|undefined {
  const {id,run,world,amount,at}=receipt;
  const scope=attemptScope(world,'contract',id,run);
  const matching=goals.filter(g=>g.evidenceScope===scope);
  const g=matching[0];
  if(matching.length!==1||(g.status&&g.status!=='active'&&g.status!=='blocked')||
    !Number.isSafeInteger(g.at)||g.at<=0||g.at>at||(g.revisionStartedAt!==undefined&&g.revisionStartedAt>at)||
    (g.kind&&!['contract','guild_contract'].includes(g.kind))||(g.target&&g.target!==id&&g.target!=='contract:'+id)||
    g.progress||g.delivery||g.blueprint||g.projectId||g.siteId||g.structureId||g.signAnchor||g.recheckHold)return;
  // A title is only a veto. It never supplies an identity, count or proof.
  if(!g.target&&!g.text.includes(id))return;
  const title=g.text.replace(id,'').replace(/\s+/gu,'');
  const intent=/^(?:完成)?(?:公会)?(?:面包|补给)?委托[：:，,·（(）)]*(?:已接[，,]?)?需?(?:准备|备|制作|合成|交付|提交)?(\d{1,4})?个?面包(?:并交付|并提交|交付)?[。！!]?$/u.exec(title);
  if(!intent||intent[1]&&Number(intent[1])!==amount)return;
  const steps=g.plan.steps;
  const last=steps.at(-1);
  if(!last||last.verify?.length||!last.judgment||!/(交付|交单|提交)/u.test(last.judgment)||
     !/^(交付|上交|提交|交回)(?:公会)?(?:面包|补给|委托)$/u.test(last.do)||
     !/^(?:公会|委托|服务器|本人|回执|确认|交付|交单|提交|完成|成功|已|面包|收到|显示|结算|[，。 ])+$/u.test(last.judgment))return;
  for(const step of steps.slice(0,-1)){
    if(step.judgment||step.verify?.length!==1)return;
    const probe=step.verify[0] as {source?:string;item?:string;count?:{op?:string;n?:number}}|null;
    const n=probe?.count?.n;
    if(probe?.source!=='inventory'||probe.count?.op!=='>='||typeof n!=='number'||!Number.isSafeInteger(n)||n<1)return;
    const grain=probe.item==='wheat';
    if(grain?!/^(?:查找|寻找|准备|采集|收集|获取|收获|备齐)(?:成熟)?小麦$/u.test(step.do):
      probe.item!=='bread'||!/^(?:合成|准备|获取|制作|备齐)面包$/u.test(step.do))return;
    if(n>amount*(grain?3:1))return;
  }
  return g;
}
