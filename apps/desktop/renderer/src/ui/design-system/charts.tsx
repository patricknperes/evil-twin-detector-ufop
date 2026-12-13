import { useEffect, useMemo, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart, type BarSeriesOption, type LineSeriesOption } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent, MarkLineComponent, type GridComponentOption, type LegendComponentOption, type TooltipComponentOption, type MarkLineComponentOption } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import type { ComposeOption } from 'echarts/core';
import { useAppearance } from '../../app/AppProviders';
import { colorTokens } from '../tokens/colors';
import { fontFamilies } from '../tokens/typography';
import { EmptyState } from './surfaces';
echarts.use([BarChart,LineChart,GridComponent,LegendComponent,TooltipComponent,MarkLineComponent,SVGRenderer]);
type Option=ComposeOption<BarSeriesOption|LineSeriesOption|GridComponentOption|LegendComponentOption|TooltipComponentOption|MarkLineComponentOption>;
export type ChartDatum={label:string;value:number|null};
export type ChartThreshold={value:number;label:string};
/** Values are supplied by callers; null stays missing, never becomes zero. */
export function ScientificChart({type,data,title,seriesLabel,unit,threshold}: {type:'line'|'bar';data:readonly ChartDatum[];title:string;seriesLabel:string;unit:string;threshold?:ChartThreshold}) {
  const {mode}=useAppearance();const palette=colorTokens[mode];const ref=useRef<HTMLDivElement>(null);
  const validThreshold=threshold&&Number.isFinite(threshold.value)?threshold:undefined;
  const hasData=data.some(d=>d.value!==null&&Number.isFinite(d.value));
  const option=useMemo<Option>(()=>({animation:false,textStyle:{fontFamily:fontFamilies.sans,color:palette['text-secondary']},grid:{left:12,right:18,top:36,bottom:24,outerBoundsMode:'same',outerBoundsContain:'axisLabel'},legend:{data:[seriesLabel],textStyle:{color:palette.text}},tooltip:{trigger:'axis',renderMode:'richText',confine:true,backgroundColor:palette.surface,borderColor:palette.border,textStyle:{color:palette.text}},xAxis:{type:'category',data:data.map(d=>d.label),axisLabel:{color:palette['text-secondary']},axisLine:{lineStyle:{color:palette.border}}},yAxis:{type:'value',name:unit,scale:type==='line',axisLabel:{color:palette['text-secondary']},splitLine:{lineStyle:{color:palette.border}}},series:[{type,name:seriesLabel,data:data.map(d=>d.value!==null&&Number.isFinite(d.value)?d.value:null),itemStyle:{color:palette.primary},...(type==='line'?{connectNulls:false,symbol:'circle',lineStyle:{width:2,color:palette.primary}}:{barMaxWidth:32}),...(validThreshold?{markLine:{silent:true,symbol:'none',lineStyle:{type:'dashed',color:palette.warning,width:2},label:{show:true,formatter:'{b}',color:palette.warning},data:[{name:validThreshold.label,yAxis:validThreshold.value}]}}:{})}]}),[data,palette,type,seriesLabel,unit,validThreshold]);
  useEffect(()=>{const el=ref.current;if(!el||!hasData)return;let chart:ReturnType<typeof echarts.init>|undefined;const resize=()=>{if(!el.clientWidth||!el.clientHeight)return;if(!chart){chart=echarts.init(el,undefined,{renderer:'svg'});chart.setOption(option);}else chart.resize();};resize();const observer=typeof ResizeObserver==='undefined'?undefined:new ResizeObserver(resize);observer?.observe(el);window.addEventListener('resize',resize);return()=>{observer?.disconnect();window.removeEventListener('resize',resize);chart?.dispose();};},[option,hasData]);
  return <figure className="etd-chart"><figcaption><strong>{title}</strong><div className="etd-caption">{seriesLabel} · Unidade: {unit}</div></figcaption>{hasData?<><div ref={ref} aria-hidden="true" className="etd-chart-canvas"/>{validThreshold&&<p className="etd-chart-threshold"><span aria-hidden="true"/> {validThreshold.label}: {validThreshold.value.toLocaleString('pt-BR')} {unit}</p>}<details className="etd-chart-data"><summary>Valores do gráfico</summary><dl>{data.map((d,i)=><div key={i}><dt>{d.label}</dt><dd>{d.value!==null&&Number.isFinite(d.value)?`${d.value.toLocaleString('pt-BR')} ${unit}`:'Não disponível'}</dd></div>)}</dl></details></>:<EmptyState kind="no-observations" title="Sem dados para o gráfico" description="Não há valores disponíveis para esta visualização."/>}</figure>;
}
