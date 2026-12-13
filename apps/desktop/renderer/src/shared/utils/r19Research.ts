/** Retrospective research only. Never affects the network verdict, identity, permissions or database. */
import { r19Bundle } from './r19Data';
export const R19_SCOPE='Avaliação offline — modelo experimental, sem aprovação científica; não altera o parecer da rede.';
export type Counts={n:number;tp:number;tn:number;fp:number;fn:number};
type Node={p:number}|{f:number;t:number;l:number;r:number};
type Forest={schema:string;scope:string;threshold:number;features:string[];comparison:string;trees:Node[][];scientific_approved:boolean;production_approved:boolean;runtime_activation_allowed:boolean};
type Reading=[number,number,number,number,0|1];
type Summary={reading:Counts;period:Counts;consecutive3_reading:Counts;consecutive3_period:Counts};
type Bundle={schema:string;modelSha256:string;reportSha256:string;dataSha256:string;model:Forest;rows:Reading[];expected:Summary;local:Record<string,{source:number;eligible:number;warnings:number}>;transferR14:Record<string,{source:number;eligible:number;positive_total:number;positive_eligible:number;positive_flagged:number}>};
const fail=(message:string):never=>{throw new Error(message);};
function requireR19(ok:unknown,message:string): asserts ok {if(!ok)fail(message);}
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const validRssi=(x:unknown):x is number=>finite(x)&&x>=-140&&x<0;
const median=(values:readonly number[])=>{requireR19(values.length>0,'Amostra vazia');const v=[...values].sort((a,b)=>a-b),n=v.length;return n%2?v[(n-1)/2]:(v[n/2-1]+v[n/2])/2;};
export const FEATURE_NAMES=['absolute_robust_deviation','median_last_three_deviations','range_last_three_deviations'];
export function validateForest(m:Forest):Forest{
  requireR19(m.schema==='etd-r18-relative-rf-v1'&&m.scope==='OFFLINE_RESEARCH_ONLY'&&m.comparison==='strict >'&&m.threshold===0.5&&m.scientific_approved===false&&m.production_approved===false&&m.runtime_activation_allowed===false&&JSON.stringify(m.features)===JSON.stringify(FEATURE_NAMES),'Modelo de pesquisa incompatível');
  requireR19(Array.isArray(m.trees)&&m.trees.length===128,'Quantidade de árvores inválida');
  for(const tree of m.trees){
    requireR19(Array.isArray(tree)&&tree.length>0&&tree.length<=31,'Árvore inválida');const seen=new Set<number>();
    const visit=(i:number,d:number):void=>{requireR19(Number.isInteger(i)&&i>=0&&i<tree.length&&!seen.has(i)&&d<=4,'Estrutura inválida');seen.add(i);const n=tree[i];
      if('p' in n){requireR19(Object.keys(n).length===1&&finite(n.p)&&n.p>=0&&n.p<=1,'Folha inválida');return;}
      requireR19(Object.keys(n).length===4&&Number.isInteger(n.f)&&n.f>=0&&n.f<3&&finite(n.t),'Divisão inválida');visit(n.l,d+1);visit(n.r,d+1);};
    visit(0,0);requireR19(seen.size===tree.length,'Nó inacessível');
  }
  return m;
}
export const RESEARCH_BUNDLE_UNAVAILABLE='Pacote de pesquisa não incluído nesta edição. Nenhuma avaliação Random Forest será executada.';
export function hasResearchBundle():boolean{return r19Bundle!==null;}
let cached:Bundle|undefined;
export function getBundle():Bundle{
  if(cached)return cached;
  requireR19(hasResearchBundle(), RESEARCH_BUNDLE_UNAVAILABLE);
  const b=r19Bundle as Bundle;
  requireR19(b.schema==='etd-r19-offline-v1'&&b.modelSha256==='a71237f1dfdd7fc8cc5b7d825726767a498fb70bf7dd3a86005b6d38d3a05085'&&b.reportSha256==='55fd1c560b48d02ad76dc29810f9233f490eceb8fa4172fe8112bd7dc478c2a5'&&b.rows.length===5758,'Dados de pesquisa incompatíveis');
  validateForest(b.model);cached=b;return b;
}
export type Sample={time:number;rssi:number}; // time in integer milliseconds
export type Anchor={median:number;mad:number;n:number;last:number};
export function anchor(samples:readonly Sample[]):Anchor{
  requireR19(samples.length>=5&&samples.every((r,i)=>Number.isSafeInteger(r.time)&&validRssi(r.rssi)&&(i===0||r.time>samples[i-1].time)),'Referência insuficiente ou inválida');
  const m=median(samples.map(r=>r.rssi));return {median:m,mad:median(samples.map(r=>Math.abs(r.rssi-m))),n:samples.length,last:samples[samples.length-1].time};
}
export class Stream {
  private previous:number|null=null;private z:number[]=[];
  constructor(readonly a:Anchor,readonly maxGapMs:number){requireR19(Number.isSafeInteger(maxGapMs)&&maxGapMs>0&&maxGapMs<=300000,'Intervalo inválido');}
  step(r:Sample,enrollmentReplay=false):number[]|null{
    requireR19(Number.isSafeInteger(r.time)&&validRssi(r.rssi)&&(this.previous===null||r.time>this.previous),'Registro inválido ou fora de ordem');
    requireR19(enrollmentReplay||r.time>this.a.last,'Registro anterior à referência');
    if(!enrollmentReplay&&r.time-this.a.last>86400000){this.z=[];this.previous=r.time;return null;}
    if(this.previous!==null&&r.time-this.previous>this.maxGapMs)this.z=[];
    this.previous=r.time;const z=Math.abs(r.rssi-this.a.median)/Math.max(1,1.4826*this.a.mad);this.z=[...this.z,z].slice(-3);
    return this.z.length===3?[z,median(this.z),Math.max(...this.z)-Math.min(...this.z)]:null;
  }
}
export function score(model:Forest,x:readonly number[]):number{
  requireR19(x.length===3&&x.every(finite),'Atributos inválidos');const z=x.map(Math.fround);let total=0;
  for(const tree of model.trees){let i=0;for(;;){const n=tree[i];if('p' in n){total+=n.p;break;}i=z[n.f]<=n.t?n.l:n.r;}}
  return total/model.trees.length;
}
export function counts(pairs:readonly {y:0|1;alert:boolean}[]):Counts{
  const c={n:pairs.length,tp:0,tn:0,fp:0,fn:0};for(const {y,alert} of pairs){if(y)c[alert?'tp':'fn']++;else c[alert?'fp':'tn']++;}return c;
}
export type ReplayPeriod={period:number;y:0|1;n:number;alerts:number;confirmed:number};
export function replayR12(){
  const b=getBundle(),rows=b.rows;const first=rows.slice(0,158);
  const streams=[0,1,2,3].map(s=>new Stream(anchor(first.filter(r=>r[1]===s).map(r=>({time:r[0],rssi:r[2]}))),30000));
  const streaks=[0,0,0,0],last:Array<number|null>=[null,null,null,null];const periods=new Map<number,ReplayPeriod>();const pairs:Array<{y:0|1;alert:boolean}>=[],confirmed:Array<{y:0|1;alert:boolean}>=[];
  rows.forEach(([time,s,rssi,period,y],i)=>{
    requireR19(Number.isInteger(s)&&s>=0&&s<4&&(y===0||y===1)&&Number.isInteger(period)&&period>=1&&period<=97,'Registro de pesquisa inválido');
    const x=streams[s].step({time,rssi},i<158);if(i<237)return;
    requireR19(x!==null,'Cobertura da avaliação divergente');const alert=score(b.model,x)>b.model.threshold;
    const prev=last[s];if(prev===null||time-prev>30000)streaks[s]=0;streaks[s]=alert?streaks[s]+1:0;last[s]=time;
    const persistent=streaks[s]>=3;if(period<50)return;
    pairs.push({y,alert});confirmed.push({y,alert:persistent});const p=periods.get(period)??{period,y,n:0,alerts:0,confirmed:0};
    requireR19(p.y===y,'Rótulos inconsistentes');p.n++;p.alerts+=Number(alert);p.confirmed+=Number(persistent);periods.set(period,p);
  });
  const groups=[...periods.values()];const actual={reading:counts(pairs),period:counts(groups.map(p=>({y:p.y,alert:p.alerts>0}))),consecutive3_reading:counts(confirmed),consecutive3_period:counts(groups.map(p=>({y:p.y,alert:p.confirmed>0})))};
  for(const k of Object.keys(actual) as (keyof Summary)[]){for(const c of Object.keys(actual[k]) as (keyof Counts)[])requireR19(actual[k][c]===b.expected[k][c],`Reprodução divergente: ${k}/${c}`);}
  return {actual,periods:groups};
}
export function replayLocal(rows:readonly Sample[]){
  requireR19(rows.length>=6&&rows.length<=21,'São necessários ao menos 6 registros comparáveis (5 para referência).');
  requireR19(rows.every((r,i)=>Number.isSafeInteger(r.time)&&validRssi(r.rssi)&&(i===0||r.time>rows[i-1].time)),'Registros repetidos ou fora de ordem');
  requireR19(rows.slice(1,5).every((r,i)=>r.time-rows[i].time<=300000),'As cinco primeiras coletas não são consecutivas (até 5 minutos).');
  const a=anchor(rows.slice(0,5)),stream=new Stream(a,300000);rows.slice(3,5).forEach(r=>stream.step(r,true));
  const m=getBundle().model;let streak=0,last=a.last;const results=rows.slice(5).map(r=>{
    const x=stream.step(r);if(r.time-last>300000)streak=0;last=r.time;
    const value=x===null?null:score(m,x),alert=value===null?null:value>m.threshold;streak=alert===true?streak+1:0;
    return {time:r.time,score:value,alert,persistent:alert===null?null:streak>=3,deviation:x?.[0]??null};
  });return {anchor:a,results};
}
