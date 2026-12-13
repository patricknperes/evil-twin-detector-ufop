import { Children, Fragment, cloneElement, useState, useEffect, useRef, useLayoutEffect, useMemo, useId, isValidElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Columns3, ListFilter, Download } from 'lucide-react';
import { Button, RefreshButton } from './actions';
import { FilterDialog, FilterButton, FilterChips, ClearFilters } from './filters';
import { AnchoredDisclosure, RowViewAction, ContextMenu } from './overlays';
import { SearchInput } from './fields';
import { EmptyState } from './surfaces';
import { Skeleton } from './loading';
import { ContextualAlerts } from './feedback';
import { useRememberedState } from './workspace';
import { PAGE_SIZE } from '../../shared/constants/pagination';

export type SortState={key:string;direction:'asc'|'desc'};
export type Column<T>={key:string;label:string;render:(row:T)=>ReactNode;sortable?:boolean;technical?:boolean;required?:boolean;defaultHidden?:boolean};
export type TableDensity='compact'|'normal'|'comfortable';
export type RowSelection={keys:readonly string[];onChange:(keys:string[])=>void;disabled?:boolean};
export type ExportAction={id:string;label:string;onSelect:()=>void;disabled?:boolean};
const fixedKeys=['action','actions','ssid','status','state','verdict','evidence','eligibility','security'];
const densityLabels:Record<TableDensity,string>={compact:'Compacta',normal:'Normal',comfortable:'Confortável'};
export function TableCountFooter({count,total}:{count:number;total?:number}) {if(count===0)return null;return <div className="etd-table-count-footer"><TableCounter count={count} total={total}/></div>;}
export function TableCounter({count,total,selected}:{count:number;total?:number;selected?:number}) {
  return <span className="etd-caption" aria-live="polite">{count===total?`${count} ${count===1?'registro':'registros'}`:`${count} registro(s) nesta página${total!==undefined?` · ${total} no total`:''}`}{selected?` · ${selected} selecionado(s)`:''}</span>;
}
export function ColumnVisibility<T>({columns,hidden,onChange}:{columns:readonly Column<T>[];hidden:readonly string[];onChange:(keys:string[])=>void}) {
  return <AnchoredDisclosure label="Colunas visíveis" icon={<Columns3 size={18} aria-hidden="true"/>} panelClass="etd-menu-items etd-table-options">{()=> <><strong>Colunas visíveis</strong>{columns.map((col,i)=>{if(col.key==='action'||col.key==='actions')return null;const fixed=i===0||col.required||fixedKeys.includes(col.key);return <label key={col.key} className="etd-choice"><input type="checkbox" checked={Boolean(fixed)||!hidden.includes(col.key)} disabled={Boolean(fixed)} onChange={()=>onChange(hidden.includes(col.key)?hidden.filter(x=>x!==col.key):[...hidden,col.key])}/>{col.label}</label>;})}<Button variant="ghost" onClick={()=>onChange([])}>Restaurar colunas</Button></>}</AnchoredDisclosure>;
}
export function DensityControl({value,onChange}:{value:TableDensity;onChange:(v:TableDensity)=>void}) {
  return <AnchoredDisclosure label="Densidade da tabela" icon={<ListFilter size={18} aria-hidden="true"/>} panelClass="etd-menu-items">{close=><>{(Object.keys(densityLabels) as TableDensity[]).map(d=><Button key={d} variant="ghost" aria-pressed={value===d} onClick={()=>{onChange(d);close();}}>{densityLabels[d]}</Button>)}</>}</AnchoredDisclosure>;
}
export function ExportMenu({actions}:{actions:readonly ExportAction[]}) {
  return <AnchoredDisclosure label="Exportar resultados" icon={<Download size={18} aria-hidden="true"/>} panelClass="etd-menu-items">{close=><>{actions.map(action=><Button key={action.id} variant="ghost" disabled={action.disabled} onClick={()=>{close();action.onSelect();}}>{action.label}</Button>)}</>}</AnchoredDisclosure>;
}
function toolbarItems(nodes:ReactNode,prefix='toolbar'):ReactNode[] {
 return Children.toArray(nodes).flatMap((node,i)=>{
  const key=`${prefix}:${i}`;
  if(isValidElement<{children?:ReactNode}>(node)&&node.type===Fragment)return toolbarItems(node.props.children,key);
  return [isValidElement(node)?cloneElement(node,{key}):node];
 });
}
/** Text search uses the caller's real query. Delay requests while the user is typing. */
export function TableSearch({value,onSearch,label='Pesquisar registros',placeholder='Pesquisar...',maxLength=128}:{value:string;onSearch:(query:string)=>void;label?:string;placeholder?:string;maxLength?:number}) {
 const [draft,setDraft]=useState(value);const timer=useRef<ReturnType<typeof setTimeout>|null>(null);const callback=useRef(onSearch);callback.current=onSearch;
 const cancel=()=>{if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}};
 useEffect(()=>{cancel();setDraft(value);return cancel;},[value]);
 function commit(next:string){cancel();if(next!==value)callback.current(next);}
 return <form className="etd-table-search" role="search" aria-label={label} onSubmit={e=>{e.preventDefault();commit(draft);}}><SearchInput label={label} placeholder={placeholder} maxLength={maxLength} value={draft} onChange={e=>{const next=e.target.value;setDraft(next);cancel();timer.current=setTimeout(()=>commit(next),300);}}/></form>;
}
export function ToolbarCriterion({children}:{children:ReactNode}) {return <>{children}</>;}
export function TableToolbar({children,actions,criteria}:{children?:ReactNode;actions?:ReactNode;criteria?:ReactNode}) {
 const items=toolbarItems(actions);
 const isCriterion=(node:ReactNode)=>isValidElement(node)&&[TableSearch,FilterDialog,FilterButton,FilterChips,ClearFilters,FilterBar,SearchInput,ContextualAlerts,ToolbarCriterion].some(type=>node.type===type);
 const isRefresh=(node:ReactNode)=>isValidElement(node)&&node.type===RefreshButton;
 const left=items.filter(isCriterion).sort((a,b)=>Number(isValidElement(b)&&b.type===TableSearch)-Number(isValidElement(a)&&a.type===TableSearch)),right=items.filter(node=>!isCriterion(node)&&!isRefresh(node)),refresh=items.filter(isRefresh);
 return <div className="etd-table-toolbar"><div className="etd-table-toolbar-heading">{children}</div><div className="etd-table-toolbar-left">{criteria}{left}</div><div className="etd-table-toolbar-right">{right}{refresh}</div></div>;
}
/** Keep the original authorized text in the DOM. Only its visual presentation is shortened. */
export function TableText({value,className='',focusable=true}:{value:string|number;className?:string;focusable?:boolean}) {
  const text=String(value);const id=useId();const ref=useRef<HTMLSpanElement>(null);
  const [clipped,setClipped]=useState(false);const [tip,setTip]=useState<{left:number;top:number}|null>(null);
  useLayoutEffect(()=>{const el=ref.current;if(!el)return;const measure=()=>{const overflow=el.clientWidth>0&&el.scrollWidth>el.clientWidth+1;setClipped(overflow);if(!overflow)setTip(null);};measure();const observer=typeof ResizeObserver==='undefined'?undefined:new ResizeObserver(measure);observer?.observe(el);return()=>observer?.disconnect();},[text]);
  useEffect(()=>{if(!tip)return;const close=()=>setTip(null);window.addEventListener('scroll',close,true);window.addEventListener('resize',close);return()=>{window.removeEventListener('scroll',close,true);window.removeEventListener('resize',close);};},[tip]);
  const show=()=>{const el=ref.current;if(!el||el.scrollWidth<=el.clientWidth+1)return;const rect=el.getBoundingClientRect();setTip({left:Math.max(8,Math.min(rect.left,window.innerWidth-328)),top:Math.max(8,Math.min(rect.bottom+6,window.innerHeight-120))});};
  return <><span ref={ref} className={`etd-table-text ${className}`} title={text} tabIndex={focusable&&clipped?0:undefined} aria-describedby={tip?id:undefined} onFocus={show} onBlur={()=>setTip(null)} onKeyDown={e=>{if(e.key==='Escape')setTip(null);}}>{text}</span>{tip&&createPortal(<span id={id} role="tooltip" className="etd-table-keyboard-tooltip" style={{left:tip.left,top:tip.top}}>{text}</span>,ref.current?.closest('dialog')??document.body)}</>;
}
function displayedSearchText(value:ReactNode):string {
  if(typeof value==='string'||typeof value==='number')return String(value);
  if(Array.isArray(value))return value.map(displayedSearchText).join(' ');
  if(isValidElement<{children?:ReactNode;value?:unknown;hidden?:boolean;'aria-hidden'?:boolean|string}>(value)){
    if(value.props.hidden||value.props['aria-hidden']===true||value.props['aria-hidden']==='true')return '';
    if(typeof value.type==='function'&&['InfoDisclosure','InfoTooltip'].includes(value.type.name))return '';
    if((value.type===TableText||typeof value.type==='function'&&value.type.name==='MonitoringText')&&(typeof value.props.value==='string'||typeof value.props.value==='number'))return String(value.props.value);
    return displayedSearchText(value.props.children);
  }
  return '';
}
function normalizeSearch(value:string){return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();}
function primitiveText(value:ReactNode):string|undefined {
  if(typeof value==='string'||typeof value==='number')return String(value);
  if(isValidElement<{children?:ReactNode}>(value)&&typeof value.type==='string'&&['span','strong','small','code'].includes(value.type)&&(typeof value.props.children==='string'||typeof value.props.children==='number'))return String(value.props.children);
  return undefined;
}
export function SortControl({label,column,sort,onSort}:{label:string;column:string;sort?:SortState;onSort:(sort:SortState)=>void}) {
  const active=sort?.key===column;const Icon=active?(sort.direction==='asc'?ArrowUp:ArrowDown):ArrowUpDown;
  return <Button variant="ghost" className="etd-sort" onClick={()=>onSort({key:column,direction:active&&sort.direction==='asc'?'desc':'asc'})} icon={<Icon size={16} aria-hidden="true"/>} title={label}><TableText value={label} focusable={false}/></Button>;
}
function PageSelection({keys,selection}:{keys:readonly string[];selection:RowSelection}) {
  const ref=useRef<HTMLInputElement>(null);const count=keys.filter(key=>selection.keys.includes(key)).length;const all=keys.length>0&&count===keys.length;
  useEffect(()=>{if(ref.current)ref.current.indeterminate=count>0&&!all;},[count,all]);
  return <input ref={ref} className="etd-check" type="checkbox" aria-label="Selecionar registros desta página" disabled={selection.disabled||!keys.length} checked={all} onChange={()=>selection.onChange(all?selection.keys.filter(key=>!keys.includes(key)):[...new Set([...selection.keys,...keys])])}/>;
}
/** The caller owns server-side filtering, sorting, pagination, selection and export. Never exports hidden data automatically. */
export function DataTable<T>({columns,rows,rowKey,label,sort,onSort,empty,toolbar=false,selection,exports,toolbarContent,toolbarTitle,loading=false,error,onRetry,density:controlledDensity,onDensityChange,serverPage=false,pagination,total,searchLoaded=false,searchPlaceholder}: {columns:readonly Column<T>[];rows:readonly T[];rowKey:(row:T)=>string;label:string;sort?:SortState;onSort?:(sort:SortState)=>void;empty?:ReactNode;toolbar?:boolean;selection?:RowSelection;exports?:readonly ExportAction[];total?:number;toolbarContent?:ReactNode;toolbarTitle?:ReactNode;loading?:boolean;error?:string;onRetry?:()=>void;density?:TableDensity;onDensityChange?:(density:TableDensity)=>void;serverPage?:boolean;pagination?:ReactNode;searchLoaded?:boolean;searchPlaceholder?:string}) {
  const [hidden,setHidden]=useRememberedState<string[]>(`table:${label}:hidden`,columns.filter(col=>col.defaultHidden).map(col=>col.key),'route');const [localDensity,setLocalDensity]=useRememberedState<TableDensity>(`table:${label}:density`,'normal','route');const density=controlledDensity??localDensity;const setDensity=(value:TableDensity)=>{if(controlledDensity===undefined)setLocalDensity(value);onDensityChange?.(value);};
  const visible=toolbar?columns.filter((col,i)=>i===0||col.required||fixedKeys.includes(col.key)||!hidden.includes(col.key)):columns;
  const [localOffset,setLocalOffset]=useRememberedState(`table:${label}:offset`,0);
  const [localLimit,setLocalLimit]=useRememberedState(`table:${label}:limit`,PAGE_SIZE);
  const [localSearch,setLocalSearch]=useRememberedState(`table:${label}:search`,'');
  const localSearchEnabled=toolbar&&(!serverPage||searchLoaded)&&!toolbarItems(toolbarContent).some(node=>isValidElement(node)&&[TableSearch,FilterBar,SearchInput].some(type=>node.type===type));
  const filteredRows=useMemo(()=>{
    const query=normalizeSearch(localSearch);
    if(!localSearchEnabled||!query)return rows;
    return rows.filter(row=>visible.some(col=>!['action','actions'].includes(col.key)&&normalizeSearch(displayedSearchText(col.render(row))).includes(query)));
  },[rows,visible,localSearch,localSearchEnabled]);
  const pageOffset=Math.min(localOffset,Math.max(0,Math.floor((filteredRows.length-1)/localLimit)*localLimit));
  useEffect(()=>{if(!loading&&rows.length&&localOffset!==pageOffset)setLocalOffset(pageOffset);},[localOffset,pageOffset,loading,rows.length]);
  const pageRows=serverPage?filteredRows:filteredRows.slice(pageOffset,pageOffset+localLimit);
  const keys=pageRows.map(rowKey);
  const pager=isValidElement<Parameters<typeof Pagination>[0]>(pagination)&&pagination.type===Pagination?pagination.props:undefined;
  const knownTotal=total??pager?.total;
  // A server slice can have caller-owned pagination. Only add our count
  // footer when the full result is known to be present, or our own pager
  // is intentionally hidden for a single short page.
  const showServerCount=serverPage&&toolbar&&!error&&!loading&&filteredRows.length>0&&(
    (!pagination&&knownTotal!==undefined&&knownTotal===rows.length)||
    (!!pager&&pager.offset===0&&pager.total<=PAGE_SIZE&&pager.total<=pager.limit&&pager.total===rows.length)
  );

  return <div className="etd-table-section" aria-busy={loading||undefined}>
    {(toolbar||toolbarContent||toolbarTitle)&&<TableToolbar actions={<>{localSearchEnabled&&<TableSearch label={`Pesquisar registros carregados: ${label}`} placeholder={searchPlaceholder??"Pesquisar registros carregados..."} value={localSearch} onSearch={q=>{setLocalOffset(0);setLocalSearch(q);}}/>}{toolbarContent}{toolbar&&<><ColumnVisibility columns={columns} hidden={hidden} onChange={setHidden}/><DensityControl value={density} onChange={setDensity}/>{Boolean(exports?.length)&&<ExportMenu actions={exports!}/>}</>}</>}><div className="etd-table-count-slot">{toolbarTitle}{selection?.keys.length?<span className="etd-caption" aria-live="polite">{selection.keys.length} selecionado(s)</span>:null}</div></TableToolbar>}
    <div className="etd-complex-table" data-density={density}>
    {error?<EmptyState kind="error" title="Não foi possível consultar os registros" description={error} action={onRetry?{label:'Tentar novamente',onClick:onRetry}:undefined}/>:loading&&!rows.length?<div className="grid gap-2" role="status" aria-label="Carregando tabela">{Array.from({length:4},(_,i)=><Skeleton key={i} height="32px"/>)}</div>:!filteredRows.length&&rows.length&&localSearchEnabled&&localSearch.trim()?<EmptyState kind="no-results" illustration="search" title="Nenhum registro encontrado" description="Altere a pesquisa para consultar os registros carregados."/>:!rows.length?<>{empty??<EmptyState kind="initial" illustration="search" title="Nenhum registro disponível" description="Os registros desta consulta serão exibidos aqui."/>}</>:<div className="etd-table-wrap" tabIndex={0} role="region" aria-label={`Tabela: ${label}`}><table className="etd-table" role="table" data-wide={visible.length>7?"true":undefined}><caption className="etd-sr-only">{label}</caption><thead role="rowgroup"><tr role="row">{selection&&<th role="columnheader" scope="col" className="etd-selection-cell"><PageSelection keys={keys} selection={selection}/></th>}{visible.map(col=>{const active=sort?.key===col.key;return <th key={col.key} role="columnheader" data-column={col.key} data-sortable={col.sortable&&onSort?"true":undefined} scope="col" aria-label={col.key==='action'||col.key==='actions'?'Ações do registro':undefined} aria-sort={col.sortable&&onSort?(active?(sort.direction==='asc'?'ascending':'descending'):'none'):undefined}>{col.sortable&&onSort?<SortControl label={col.label} column={col.key} sort={sort} onSort={onSort}/>:col.key==='action'||col.key==='actions'?null:<TableText value={col.label} focusable={false}/>}</th>;})}</tr></thead><tbody role="rowgroup">{pageRows.map(row=>{const key=rowKey(row);const checked=selection?.keys.includes(key)??false;
    const action=visible.find(c=>c.key==='action'||c.key==='actions')?.render(row);
    const direct=isValidElement<Parameters<typeof RowViewAction>[0]>(action)&&action.type===RowViewAction&&!action.props.disabled?action.props.onSelect:undefined;
    const menu=isValidElement<Parameters<typeof ContextMenu>[0]>(action)&&action.type===ContextMenu?action.props.actions.find(a=>a.id==='view'&&!a.disabled):undefined;
    const open=direct??menu?.onSelect;
    const interactive=(target:EventTarget|null)=>target instanceof Element&&Boolean(target.closest('button,a,input,select,textarea,label,[role="button"],[role="link"],[role="tooltip"],[data-no-row-view],.etd-menu,.etd-tooltip-wrap'));
    return <tr key={key} role="row" data-selected={checked||undefined} data-row-view={open?true:undefined} tabIndex={open?0:undefined} onClick={open?e=>{if(!e.currentTarget.contains(e.target as Node)||interactive(e.target)||window.getSelection()?.toString())return;open();}:undefined} onKeyDown={open?e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();open();}}:undefined}>{selection&&<td role="cell" data-label="Seleção" className="etd-selection-cell"><input className="etd-check" type="checkbox" aria-label={`Selecionar registro ${key}`} checked={checked} disabled={selection.disabled} onChange={()=>selection.onChange(checked?selection.keys.filter(k=>k!==key):[...selection.keys,key])}/></td>}{visible.map(col=>{const content=col.render(row);const plain=primitiveText(content);const simpleLeaf=plain!==undefined&&isValidElement<{title?:string}>(content)&&typeof content.type==='string';return <td key={col.key} role="cell" data-label={col.key==='action'||col.key==='actions'?'':col.label} data-column={col.key} className={col.technical?'etd-technical':undefined}><div className="etd-cell-content" title={simpleLeaf&&isValidElement<{title?:string}>(content)?content.props.title:undefined}>{plain!==undefined?<TableText value={plain}/>:content}</div></td>;})}</tr>;})}</tbody></table></div>}
    {serverPage&&!error&&pagination}
    {showServerCount&&<TableCountFooter count={filteredRows.length} total={knownTotal}/>}
    {!serverPage&&filteredRows.length>0&&filteredRows.length<=PAGE_SIZE&&!error&&!loading&&toolbar&&<TableCountFooter count={pageRows.length} total={filteredRows.length}/>}
    {!serverPage&&filteredRows.length>PAGE_SIZE&&!error&&<Pagination total={filteredRows.length} offset={pageOffset} limit={localLimit} onChange={setLocalOffset} onLimitChange={n=>{setLocalLimit(n);setLocalOffset(0);}} disabled={loading}/>}
    </div>
  </div>;
}
export { DataTable as ComplexTable };
export function FilterBar({search,onSearch,children,onClear,searchLabel='Pesquisar'}: {search:string;onSearch:(value:string)=>void;children?:ReactNode;onClear?:()=>void;searchLabel?:string}) {return <div className="etd-filter-bar flex flex-wrap items-end gap-2"><SearchInput label={searchLabel} value={search} onChange={e=>onSearch(e.target.value)}/>{children}{onClear&&<Button variant="secondary" onClick={onClear}>Limpar filtros</Button>}</div>;}
function PaginationMenu({label,value,options,onChange,disabled}:{label:string;value:number;options:number[];onChange:(n:number)=>void;disabled:boolean}) {
  const content=<span className="etd-pagination-value" style={{display:"inline-flex",flexDirection:"row",flexWrap:"nowrap",alignItems:"center",gap:4,whiteSpace:"nowrap"}} aria-hidden="true"><span>{value}</span><span className="etd-pagination-caret">▾</span></span>;
  if(disabled)return <span className="etd-menu"><Button variant="icon" className="etd-pagination-trigger" aria-label={label} title={label} aria-expanded={false} disabled>{content}</Button></span>;
  return <AnchoredDisclosure label={label} placement="top" triggerClass="etd-pagination-trigger" icon={content} panelClass="etd-pagination-menu">{close=><>{options.map(n=><button type="button" key={n} aria-pressed={n===value} onClick={()=>{onChange(n);close();}}>{n}</button>)}</>}</AnchoredDisclosure>;
}
export function Pagination({total,offset,limit,onChange,onLimitChange,limits=[10,20,30],disabled=false}: {total:number;offset:number;limit:number;onChange:(offset:number)=>void;onLimitChange?:(limit:number)=>void;limits?:readonly number[];disabled?:boolean}) {
  if(!Number.isFinite(total)||!Number.isFinite(limit)||!Number.isFinite(offset)||total<=0||limit<=0)return null;
  const pageCount=Math.ceil(total/limit);if(total<=PAGE_SIZE&&pageCount<=1&&offset===0)return null;const page=Math.max(0,Math.min(pageCount-1,Math.floor(offset/limit)));const start=page*limit+1,end=Math.min(total,(page+1)*limit);
  return <nav className="etd-pagination etd-pagination-r2204 flex flex-wrap items-center justify-between gap-2" aria-label="Paginação">
    <span role="status" className="etd-page-range">{start} - {end} de {total}</span>
    <div className="etd-pagination-controls">
      {onLimitChange&&<div className="etd-page-size flex items-center gap-1"><span>Itens por página:</span><PaginationMenu label="Registros por página" value={limit} disabled={disabled} options={[...new Set([limit,...limits.filter(v=>Number.isInteger(v)&&v>0)])].sort((a,b)=>a-b)} onChange={onLimitChange}/></div>}
      {onLimitChange&&<span className="etd-pagination-divider" aria-hidden="true"/>}
      <div className="etd-page-picker"><span>Página</span>{pageCount<=500?<PaginationMenu label="Selecionar página" value={page+1} disabled={disabled} options={Array.from({length:pageCount},(_,i)=>i+1)} onChange={n=>onChange((n-1)*limit)}/>:<input key={page} className="etd-control" type="number" min={1} max={pageCount} step={1} defaultValue={page+1} aria-label="Selecionar página" title="Informe a página e pressione Enter" disabled={disabled} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();const value=e.currentTarget.valueAsNumber;if(Number.isInteger(value)&&value>=1&&value<=pageCount)onChange((value-1)*limit);}}}/> }</div>
      <span className="etd-pagination-divider" aria-hidden="true"/>
      <Button variant="icon" aria-label="Anterior" title="Anterior" disabled={disabled||page===0} onClick={()=>onChange((page-1)*limit)}><ChevronLeft size={18} aria-hidden="true"/></Button>
      <Button variant="icon" aria-label="Próxima" title="Próxima" disabled={disabled||page>=pageCount-1} onClick={()=>onChange((page+1)*limit)}><ChevronRight size={18} aria-hidden="true"/></Button>
    </div>
  </nav>;
}

/** Server pages with no authoritative total: never infer a total or page count.
 * A full page may allow a next query; a short page cannot. Keep a back action
 * on later pages, including an empty final page. */
export function QueryPagination({page,limit,count,hasNext,disabled=false,onPage}:{page:number;limit:number;count:number;hasNext:boolean;disabled?:boolean;onPage:(page:number)=>void}) {
  const range=count?`${(page-1)*limit+1}–${(page-1)*limit+count} registros nesta consulta`:'0 registros nesta consulta';
  if(page===1&&!hasNext)return count>0?<TableCountFooter count={count} total={count}/>:null;
  return <nav className="etd-pagination etd-pagination-r2204 flex flex-wrap items-center justify-between gap-2" aria-label="Paginação">
    <span role="status" className="etd-caption etd-page-range">{range}</span>
    <div className="etd-pagination-controls"><span>Página {page}</span><span className="etd-pagination-divider" aria-hidden="true"/>
      <Button variant="icon" aria-label="Anterior" title="Anterior" disabled={disabled||page<=1} onClick={()=>onPage(page-1)}><ChevronLeft size={18} aria-hidden="true"/></Button>
      <Button variant="icon" aria-label="Próxima" title="Próxima" disabled={disabled||!hasNext} onClick={()=>onPage(page+1)}><ChevronRight size={18} aria-hidden="true"/></Button>
    </div>
  </nav>;
}
