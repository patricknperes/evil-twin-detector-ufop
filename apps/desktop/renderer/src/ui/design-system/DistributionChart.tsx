import { Fragment, useEffect, useMemo, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, type BarSeriesOption } from 'echarts/charts';
import { GridComponent, TooltipComponent, type GridComponentOption, type TooltipComponentOption } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import type { ComposeOption } from 'echarts/core';
import { useAppearance } from '../../app/AppProviders';
import { colorTokens } from '../tokens/colors';
import { fontFamilies } from '../tokens/typography';

echarts.use([BarChart,GridComponent,TooltipComponent,SVGRenderer]);
export type DistributionDatum = {label:string;value:number;tone:'primary'|'success'|'warning'|'error'|'neutral'};
type Option = ComposeOption<BarSeriesOption|GridComponentOption|TooltipComponentOption>;
/** Exact counts are always accessible in text; zero-only distributions remain truthful. */
export function DistributionChart({data,label}: {data:readonly DistributionDatum[];label:string}) {
  const {mode}=useAppearance();const p=colorTokens[mode];const ref=useRef<HTMLDivElement>(null);
  const valid=data.every(item=>Number.isSafeInteger(item.value)&&item.value>=0);
  const hasPositive=valid&&data.some(item=>item.value>0);
  const option=useMemo<Option>(()=>({animation:false,textStyle:{fontFamily:fontFamilies.sans,color:p['text-secondary'],fontSize:12},
    grid:{top:8,bottom:8,left:12,right:12,outerBoundsMode:'same',outerBoundsContain:'axisLabel'},
    tooltip:{trigger:'axis',renderMode:'richText',confine:true,backgroundColor:p.surface,borderColor:p.border,textStyle:{color:p.text}},
    xAxis:{type:'value',min:0,minInterval:1,axisLabel:{color:p['text-secondary'],hideOverlap:true},splitLine:{lineStyle:{color:p.border}}},
    yAxis:{type:'category',inverse:true,data:data.map(d=>d.label),axisLabel:{color:p['text-secondary'],width:110,overflow:'truncate'},axisTick:{show:false},axisLine:{show:false}},
    series:[{type:'bar',barMaxWidth:24,data:data.map(d=>({value:d.value,itemStyle:{color:d.tone==='error'?p.danger:d.tone==='neutral'?p['text-secondary']:p[d.tone],borderRadius:2}}))}]
  }),[data,p]);
  useEffect(()=>{const el=ref.current;if(!el||!hasPositive)return;let chart:ReturnType<typeof echarts.init>|undefined;const resize=()=>{if(!el.clientWidth||!el.clientHeight)return;if(!chart){chart=echarts.init(el,undefined,{renderer:'svg'});chart.setOption(option);}else chart.resize();};resize();const observer=typeof ResizeObserver==='undefined'?undefined:new ResizeObserver(resize);observer?.observe(el);window.addEventListener('resize',resize);return()=>{observer?.disconnect();window.removeEventListener('resize',resize);chart?.dispose();};},[option,hasPositive]);
  if(!valid)return null;
  return <div className="etd-distribution">{hasPositive?<div className="etd-distribution-canvas" ref={ref} aria-hidden="true"/>:<p className="etd-caption">Nenhum registro nesta distribuição.</p>}<dl className="etd-distribution-values" aria-label={label}>{data.map(d=><Fragment key={d.label}><dt><span className={`etd-distribution-key etd-distribution-key-${d.tone}`} aria-hidden="true"/>{d.label}</dt><dd>{d.value.toLocaleString('pt-BR')}</dd></Fragment>)}</dl></div>;
}
