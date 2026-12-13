import { useState, useMemo, useRef, type ReactNode } from 'react';
import { Bell, ChevronDown, Database, LayoutDashboard, MoreHorizontal, Radar, RefreshCw, Settings, Wifi, Info, Trash2, Eye } from 'lucide-react';
import { Button, IconButton, CopyButton, FloatingAddButton, BackIconButton } from '../ui/design-system/actions';
import { Card, MetricCard, EmptyState } from '../ui/design-system/surfaces';
import { Sidebar, Navbar, Breadcrumb, Tabs, Stepper, AppFooter, BottomNavigation, AccountMenu } from '../ui/design-system/navigation';
import { Dialog, ConfirmDialog, DetailsPanel, AnchoredDisclosure, ContextMenu, Tooltip, InfoDisclosure } from '../ui/design-system/overlays';
import { ToastProvider, useToast, NotificationCenter, StatusBadge, type NotificationItem, type Tone } from '../ui/design-system/feedback';
import { Loader, SkeletonCard, ProgressBar } from '../ui/design-system/loading';
import { Input, SearchInput, PasswordInput, Select, Textarea } from '../ui/design-system/fields';
import { Checkbox, Radio, RadioGroup, Switch, Slider } from '../ui/design-system/controls';
import { FilterDialog, FilterButton, FilterChips, ClearFilters, useFilters, filterCount } from '../ui/design-system/filters';
import { DataTable, FilterBar, Pagination, TableToolbar, TableCounter, ColumnVisibility, DensityControl, SortControl, ExportMenu, type Column, type SortState, type TableDensity } from '../ui/design-system/tables';
import { ButtonGroup, FormBottomBar, FormDialog, InformationDialog, Accordion, LoadingOverlay, Autocomplete, MultiSelect, DatePicker, LabelView, FilePicker, KeyValue, Timeline, RiskIndicator, ServiceStatus, ModelStatus, ScanProgress, EvidencePanel, VerdictSummary } from '../ui/design-system/patterns';
import { MonitoringHeader } from '../ui/design-system/monitoring';
import { ThemeToggle } from '../ui/design-system/ThemeToggle';
import { ScientificChart } from '../ui/design-system/charts';
import { BrandLogo } from '../ui/components/BrandLogo/BrandLogo';
import { SignalStrength } from '../ui/components/SignalStrength/SignalStrength';
import { StateTag } from '../ui/components/StateTag/StateTag';
import { Separator } from '../ui/primitives/separator';
import { Catalog as FoundationCatalog } from './Catalog';

export const r21Groups:readonly {label:string;items:readonly (readonly [number,string])[]}[]=[
  {label:'Estrutura e navegação',items:[[1,'Sidebar'],[2,'Header'],[3,'Page Header'],[4,'Breadcrumb'],[5,'Tabs'],[6,'Dropdown Menu'],[49,'Footer'],[50,'Avatar / Account Menu'],[51,'Bottom Navigation'],[52,'Stepper'],[74,'Divider']]},
  {label:'Notificações e feedback',items:[[7,'Snackbar'],[8,'Tooltip'],[9,'Badge / Tag'],[10,'Progress Bar'],[11,'Spinner'],[12,'Skeleton'],[13,'Empty State'],[14,'Error State'],[53,'Notification Center'],[73,'Loading Overlay']]},
  {label:'Modais e sobreposições',items:[[15,'Modal'],[16,'Confirmation Dialog'],[17,'Drawer'],[18,'Popover'],[19,'Accordion'],[65,'Form Dialog'],[76,'Information Dialog']]},
  {label:'Botões e ações',items:[[20,'Button'],[21,'Icon Button'],[22,'Button Group'],[23,'Action Menu'],[24,'Switch'],[71,'Copy Button']]},
  {label:'Formulários',items:[[25,'Text Field'],[26,'Select'],[27,'Checkbox'],[28,'Radio Group'],[29,'Search Field'],[30,'File Upload'],[31,'Date Picker'],[32,'Field Validation'],[66,'Form Bottom Bar'],[67,'Autocomplete'],[68,'MultiSelect'],[69,'Password Field'],[70,'Textarea'],[72,'Label View'],[75,'Slider']]},
  {label:'Sistema de filtros',items:[[37,'Filter Bar'],[54,'Filter Modal'],[55,'Filter Button'],[56,'Filter Chips'],[57,'Clear Filters']]},
  {label:'Complex Table',items:[[35,'Complex Table'],[36,'Pagination'],[58,'Table Toolbar'],[59,'Column Visibility'],[60,'Table Density'],[61,'Sort Control'],[62,'Row Selection'],[63,'Table Counter'],[64,'Export Menu']]},
  {label:'Apresentação de dados',items:[[33,'Card'],[34,'Metric Card'],[38,'Charts'],[39,'Timeline'],[40,'Key-Value']]},
  {label:'Componentes ETD',items:[[41,'Wi-Fi Signal'],[42,'Network Status'],[43,'Security Verdict'],[44,'Evidence Panel'],[45,'Risk Indicator'],[46,'Scan Progress'],[47,'Service Status'],[48,'Model Status']]},
] as const;
const nav=[{id:'dashboard',label:'Visão geral',icon:LayoutDashboard,group:'Visão geral'},{id:'scan',label:'Varreduras',icon:Radar,group:'Monitoramento'},{id:'networks',label:'Redes Wi-Fi',icon:Wifi,group:'Monitoramento'},{id:'settings',label:'Configurações',icon:Settings,group:'Sistema'}];
const options=[{value:'lab',label:'ETD_Laboratório'},{value:'guest',label:'ETD_Visitantes'},{value:'office',label:'ETD_Escritório'}];
const sampleRows=Array.from({length:48},(_,i)=>({id:String(i+1),ssid:`ETD-demo-${String(i+1).padStart(2,'0')}`,signal:-45-(i*7)%42,channel:[1,6,11][i%3],status:['SEM_ANOMALIA','SUSPEITA','SEM_ANALISE','CONTEXTO_INSUFICIENTE'][i%4]}));
type Row=typeof sampleRows[number];
const fields=[{label:'SSID',value:'ETD_demo'},{label:'BSSID',value:'**:**:**:**:12:34',technical:true},{label:'Canal',value:'6'},{label:'Sinal',value:'-54 dBm'}];
function downloadFixture(rows:readonly Row[]) {const csv=['SSID,RSSI,Canal,Estado',...rows.map(r=>`${r.ssid},${r.signal},${r.channel},${r.status}`)].join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='ETD_R21_Demo.csv';a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
function TableDemo({id}:{id:number}){
  const filters=useFilters({query:'',status:''});const [offset,setOffset]=useState(0),[limit]=useState(10),[sort,setSort]=useState<SortState>({key:'ssid',direction:'asc'}),[selected,setSelected]=useState<string[]>([]),[hidden,setHidden]=useState<string[]>([]),[density,setDensity]=useState<TableDensity>('compact'),[detail,setDetail]=useState<Row|null>(null);
  const rows=useMemo(()=>sampleRows.filter(r=>r.ssid.toLowerCase().includes(filters.applied.query.toLowerCase())&&(!filters.applied.status||r.status===filters.applied.status)).sort((a,b)=>{const k=sort.key as keyof Row,av=a[k],bv=b[k];return (typeof av==='number'&&typeof bv==='number'?av-bv:String(av).localeCompare(String(bv)))*(sort.direction==='asc'?1:-1);}),[filters.applied,sort]);
  const columns:Column<Row>[]=[{key:'ssid',label:'SSID',sortable:true,render:r=>r.ssid},{key:'signal',label:'RSSI',sortable:true,render:r=><SignalStrength dbm={r.signal}/>},{key:'channel',label:'Canal',sortable:true,render:r=>r.channel},{key:'status',label:'Parecer',render:r=><StateTag status={r.status}/>},{key:'action',label:'Ações',render:r=><IconButton label={`Ver detalhes: ${r.ssid}`} onClick={()=>setDetail(r)}><Eye size={18}/></IconButton>}];
  const exportActions=[{id:'csv',label:'CSV demonstrativo (recorte filtrado)',onSelect:()=>downloadFixture(rows)}];
  const clear=()=>{filters.clearApplied();setOffset(0);setSelected([]);};
  const chips=Object.entries(filters.applied).filter(([,v])=>Boolean(v)).map(([key,v])=>({key,label:`${key==='query'?'Pesquisa':'Parecer'}: ${v}`,onRemove:()=>{const next={...filters.applied,[key]:''};filters.setApplied(next);filters.setDraft(next);setOffset(0);setSelected([]);}}));
  const filterDialog=<FilterDialog count={filterCount(filters.applied)} onResetDraft={filters.resetDraft} onClearDraft={filters.clearDraft} onClearApplied={clear} chips={chips} onApply={()=>{filters.apply();setOffset(0);setSelected([]);}}><SearchInput label="Pesquisar SSID" value={filters.draft.query} onChange={e=>filters.setDraft(old=>({...old,query:e.target.value}))}/><Select label="Parecer" value={filters.draft.status} onChange={e=>filters.setDraft(old=>({...old,status:e.target.value}))}><option value="">Todos</option><option value="SEM_ANOMALIA">Sem anomalia</option><option value="SUSPEITA">Suspeita</option><option value="SEM_ANALISE">Não analisado</option><option value="CONTEXTO_INSUFICIENTE">Contexto insuficiente</option></Select></FilterDialog>;
  const pagination=<Pagination total={rows.length} offset={offset} limit={limit} onChange={setOffset} />;
  const changeSort=(v:SortState)=>{setSort(v);setOffset(0);};
  if(id===36)return <>{pagination}</>;
  if(id===58)return <TableToolbar actions={<DensityControl value={density} onChange={setDensity}/>}><TableCounter count={10} total={48}/></TableToolbar>;
  if(id===59)return <><ColumnVisibility columns={columns} hidden={hidden} onChange={setHidden}/><p className="etd-caption">{columns.filter(c=>!hidden.includes(c.key)).map(c=>c.label).join(' · ')}</p></>;
  if(id===60)return <><DensityControl value={density} onChange={setDensity}/><DataTable density={density} label="Demonstração" columns={columns.slice(0,3)} rows={rows.slice(0,2)} rowKey={r=>r.id}/></>;
  if(id===61)return <><SortControl label="SSID" column="ssid" sort={sort} onSort={changeSort}/><p className="etd-caption">{rows[0]?.ssid} — {rows.at(-1)?.ssid}</p></>;
  if(id===63)return <TableCounter count={10} total={48} selected={2}/>;
  if(id===64)return <ExportMenu actions={exportActions}/>;
  if(id===37)return <><FilterBar search={filters.applied.query} onSearch={query=>{filters.setApplied(old=>({...old,query}));setOffset(0);}} onClear={clear}>{filterDialog}</FilterBar><p className="etd-caption">{rows.length} registros no recorte aplicado.</p></>;
  if(id===54)return <>{filterDialog}<p className="etd-caption">{rows.length} registros no recorte aplicado.</p></>;
  return <div className="grid gap-3"><DataTable serverPage toolbarContent={id===35?filterDialog:undefined} toolbar={id===35} label="Observações fictícias" columns={id===62?columns.slice(0,3):columns} rows={rows.slice(offset,offset+(id===62?3:limit))} rowKey={r=>r.id} total={rows.length} sort={sort} onSort={changeSort} selection={{keys:selected,onChange:setSelected}} exports={id===35?exportActions:undefined}/>{id===35&&pagination}<DetailsPanel open={detail!==null} title="Detalhes de exemplo" onOpenChange={v=>{if(!v)setDetail(null);}}>{detail&&<KeyValue fields={[{label:'SSID',value:detail.ssid},{label:'Sinal',value:`${detail.signal} dBm`},{label:'Canal',value:detail.channel},{label:'Parecer',value:<StateTag status={detail.status}/>} ]}/>}</DetailsPanel></div>;
}
function Demo({id}:{id:number}){
  const {notify}=useToast();const [text,setText]=useState(''),[value,setValue]=useState(''),[checked,setChecked]=useState(true),[number,setNumber]=useState(64),[open,setOpen]=useState(false),[route,setRoute]=useState('dashboard'),[multi,setMulti]=useState<string[]>(['lab']),[file,setFile]=useState(''),[modalSize,setModalSize]=useState<'sm'|'md'|'lg'|'full'>('md');
  const inputRef=useRef<HTMLInputElement>(null);const [notes,setNotes]=useState<NotificationItem[]>([{id:'1',title:'Anomalia observada (exemplo)',description:'Não confirma ataque.',tone:'warning',read:false},{id:'2',title:'Exportação de exemplo concluída',tone:'success',read:true}]);
  const act=(title='Ação de exemplo')=>notify({title,tone:'info'});const actionMenu=[{id:'details',label:'Ver detalhes',onSelect:()=>act('Detalhes de exemplo')},{id:'edit',label:'Editar',onSelect:()=>act('Edição de exemplo')},{id:'delete',label:'Excluir',danger:true,onSelect:()=>setOpen(true)}];
  const confirmation=<ConfirmDialog open={open} onOpenChange={setOpen} title="Excluir exemplo?" description="Nenhum registro real será alterado." destructive confirmLabel="Excluir" onConfirm={()=>{setOpen(false);act('Exclusão simulada');}}/>;
  switch(id){
    case 1:return <div className="grid gap-2"><Switch label="Menu recolhido" checked={!checked} onChange={e=>setChecked(!e.target.checked)}/><div className="r21-nav-demo"><Sidebar items={nav} active={route} onSelect={setRoute} collapsed={!checked} showBrand={false} collapsibleGroups groupIcons={{Monitoramento:Radar,Sistema:Settings}}/></div></div>;
    case 2:return <Navbar title={<BrandLogo className="catalog-logo"/>} onToggle={()=>setChecked(v=>!v)} expanded={checked} actions={<><ThemeToggle/><IconButton label="Notificações de exemplo" onClick={()=>act()}><Bell size={20}/></IconButton><AccountMenu name="Conta de demonstração" email="demo@exemplo.local" session="Conta demonstrativa" onSignOut={()=>act('Saída simulada')}/></>}/>;
    case 3:return <MonitoringHeader title="Redes Wi-Fi" description="Consulte as redes observadas." actions={<IconButton label="Atualizar" onClick={()=>act()}><RefreshCw size={18}/></IconButton>}/>;
    case 4:return <Breadcrumb onHome={()=>act('Início')} items={[{label:'Biblioteca',onSelect:()=>act('Biblioteca')},{label:'Componentes'}]}/>;
    case 5:return <Tabs value={value||'a'} onChange={setValue} tabs={[{id:'a',label:'Geral',content:<p>Informações essenciais.</p>},{id:'b',label:'Evidências',content:<p>Contexto técnico disponível sob demanda.</p>},{id:'c',label:'Histórico',content:<p>Registros de exemplo.</p>}]}/>;
    case 6:return <AnchoredDisclosure label="Opções" icon={<ChevronDown size={20}/>} panelClass="etd-menu-items">{close=><><Button variant="ghost" onClick={()=>{close();act('Opção selecionada');}}>Opção A</Button><Button variant="ghost" onClick={()=>{close();act('Opção selecionada');}}>Opção B</Button></>}</AnchoredDisclosure>;
    case 7:return <div className="flex flex-wrap gap-2">{(['success','warning','danger','info'] as Tone[]).map((tone,i)=><Button key={tone} variant="secondary" onClick={()=>notify({title:['Operação concluída','Atenção necessária','Falha na consulta','Informação'][i],description:'Notificação demonstrativa.',tone})}>{['Sucesso','Aviso','Erro','Informação'][i]}</Button>)}</div>;
    case 8:return <Tooltip text="Atualizar dados locais"><IconButton label="Atualizar dados" onClick={()=>act()}><RefreshCw size={20}/></IconButton></Tooltip>;
    case 9:return <div className="flex flex-wrap gap-2"><StatusBadge tone="success">Disponível</StatusBadge><StatusBadge tone="warning">Experimental</StatusBadge><StatusBadge tone="danger">Indisponível</StatusBadge><StatusBadge>Não avaliado</StatusBadge></div>;
    case 10:return <><Slider label="Progresso de exemplo" value={number} onChange={setNumber}/><ProgressBar label="Operação" value={number}/></>;
    case 11:return <div className="flex items-center gap-3"><Loader size="small"/><Loader/><Loader variant="pulse"/><Loader variant="anomaly"/></div>;
    case 12:return <SkeletonCard/>;
    case 13:return <EmptyState kind="no-results" action={{label:'Consultar novamente',onClick:()=>act()}}/>;
    case 14:return <EmptyState kind="error" title="Não foi possível consultar os dados" action={{label:'Tentar novamente',onClick:()=>act()}}/>;
    case 15:return <><Select label="Tamanho do modal" value={modalSize} onChange={e=>setModalSize(e.target.value as typeof modalSize)}>{(['sm','md','lg','full'] as const).map((s,i)=><option key={s} value={s}>{['Pequeno','Médio','Grande','Tela cheia'][i]}</option>)}</Select><Button onClick={()=>setOpen(true)}>Abrir modal</Button><Dialog open={open} onOpenChange={setOpen} title="Modal de exemplo" description="Cabeçalho, conteúdo e rodapé fixos." size={modalSize} footer={<Button onClick={()=>setOpen(false)}>Concluir</Button>}><KeyValue fields={fields}/></Dialog></>;
    case 16:return <><Button variant="danger" icon={<Trash2 size={18}/>} onClick={()=>setOpen(true)}>Excluir exemplo</Button>{confirmation}</>;
    case 17:return <><Button onClick={()=>setOpen(true)}>Abrir detalhes</Button><DetailsPanel open={open} onOpenChange={setOpen} title="Detalhes da rede"><KeyValue fields={fields}/><EvidencePanel items={['Identidade não comprovada.','Configuração anunciada observada.']}/></DetailsPanel></>;
    case 18:return <InfoDisclosure label="Informações"><p>A indicação não confirma ataque.</p></InfoDisclosure>;
    case 19:return <Accordion title="Detalhes técnicos"><KeyValue fields={fields}/></Accordion>;
    case 20:return <div className="flex flex-wrap gap-2"><Button onClick={()=>act()}>Salvar</Button><Button variant="secondary" onClick={()=>act()}>Atualizar</Button><Button variant="danger" onClick={()=>setOpen(true)}>Excluir</Button><Button variant="ghost" onClick={()=>act()}>Cancelar</Button><Button disabled>Desabilitado</Button><Button loading>Processando</Button>{confirmation}</div>;
    case 21:return <div className="flex flex-wrap gap-2"><BackIconButton onClick={()=>act('Retorno de exemplo')}/><FloatingAddButton onClick={()=>act('Cadastro de exemplo')}>Adicionar</FloatingAddButton><IconButton label="Atualizar" onClick={()=>act()}><RefreshCw size={18}/></IconButton><IconButton label="Detalhes" onClick={()=>act()}><Eye size={18}/></IconButton></div>;
    case 22:return <ButtonGroup label="Visualização"><Button variant={checked?'primary':'ghost'} onClick={()=>setChecked(true)}>Lista</Button><Button variant={!checked?'primary':'ghost'} onClick={()=>setChecked(false)}>Resumo</Button></ButtonGroup>;
    case 23:return <><ContextMenu actions={actionMenu}/>{confirmation}</>;
    case 24:return <Switch label="Preferência de exemplo" checked={checked} onChange={e=>setChecked(e.target.checked)}/>;
    case 25:return <Input label="Nome da rede" value={text} onChange={e=>setText(e.target.value)} placeholder="ETD_demo"/>;
    case 26:return <Select label="Adaptador" value={value} onChange={e=>setValue(e.target.value)}><option value="">Selecione</option><option>Wi-Fi</option><option>Wi-Fi 2</option></Select>;
    case 27:return <Checkbox label="Incluir detalhes técnicos" checked={checked} onChange={e=>setChecked(e.target.checked)}/>;
    case 28:return <RadioGroup label="Tipo de consulta">{['Manual','Periódica'].map(v=><Radio key={v} name="r21-example" label={v} checked={(value||'Manual')===v} onChange={()=>setValue(v)}/>)}</RadioGroup>;
    case 29:return <SearchInput label="Pesquisar rede" value={text} onChange={e=>setText(e.target.value)}/>;
    case 30:return <><input type="file" ref={inputRef} hidden accept=".csv,.json" onChange={e=>{setFile(e.target.files?.[0]?.name||'');e.target.value='';}}/><FilePicker label="Importar arquivo de exemplo" description="Somente o nome local é exibido; nenhum dado é lido ou enviado." fileName={file} onChoose={()=>inputRef.current?.click()} onClear={()=>setFile('')}/></>;
    case 31:return <DatePicker label="Data da observação" value={value} onChange={e=>setValue(e.target.value)}/>;
    case 32:return <Input label="BSSID de exemplo" value={text} placeholder="02:00:00:00:00:01" error={text&&!/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(text)?'Informe seis pares hexadecimais.':undefined} onChange={e=>setText(e.target.value)} hint="Formato XX:XX:XX:XX:XX:XX"/>;
    case 33:return <Card title="Informações da rede" description="Resumo de exemplo"><KeyValue fields={fields.slice(0,2)}/></Card>;
    case 34:return <MetricCard label="Redes observadas" value={48} icon={Wifi} hint="Registros fictícios"/>;
    case 35:case 36:case 54:case 58:case 59:case 60:case 61:case 62:case 63:case 64:return <TableDemo id={id}/>;
    case 37:return <TableDemo id={37}/>;
    case 38:return <ScientificChart type="line" title="Observações simuladas" seriesLabel="Observações" unit="registros" data={[{label:'10h',value:12},{label:'11h',value:18},{label:'12h',value:null},{label:'13h',value:24}]}/>;
    case 39:return <Timeline events={[{id:'1',time:'10:30',title:'Varredura concluída',status:'Concluída',tone:'success'},{id:'2',time:'10:32',title:'Observação registrada',description:'Identidade não verificada.'}]}/>;
    case 40:return <KeyValue fields={fields}/>;
    case 41:return <><SignalStrength dbm={-54}/><SignalStrength dbm={-75}/><SignalStrength dbm={null}/></>;
    case 42:return <div className="flex flex-wrap gap-2">{['SEM_ANOMALIA','SUSPEITA','SEM_ANALISE','CONTEXTO_INSUFICIENTE'].map(v=><StateTag key={v} status={v}/>)}</div>;
    case 43:return <VerdictSummary title="Rede não verificada" explanation="Não há evidência suficiente para comprovar a legitimidade."/>;
    case 44:return <EvidencePanel items={['Proteção anunciada: WPA2.','Identidade não verificada.','Nenhuma probabilidade de ataque foi calculada.']}/>;
    case 45:return <RiskIndicator label="Divergências — investigar" description="Indicação qualitativa; não é probabilidade de ataque." tone="warning"/>;
    case 46:return <><ScanProgress label="Varreduras concluídas" completed={6} total={10}/><ScanProgress label="Consultando adaptador"/></>;
    case 47:return <><ServiceStatus label="Serviço local" state="online"/><ServiceStatus label="Adaptador" state="offline"/></>;
    case 48:return <ModelStatus available={false} description="Demonstração: disponibilidade não equivale a aprovação científica ou desempenho comprovado."/>;
    case 49:return <AppFooter/>;
    case 50:return <AccountMenu name="Conta de demonstração" email="demo@exemplo.local" session="Conta demonstrativa" onAccount={()=>act('Conta de exemplo')} onSignOut={()=>act('Saída simulada')}/>;
    case 51:return <BottomNavigation items={[...nav.slice(0,3),{id:'more',label:'Mais',icon:MoreHorizontal}]} active={route} onSelect={setRoute}/>;
    case 52:return <><Stepper steps={['Coleta','Dataset','Validação']} current={Math.min(2,number%3)}/><Button variant="secondary" onClick={()=>setNumber(n=>n+1)}>Avançar exemplo</Button></>;
    case 53:return <NotificationCenter items={notes} onRead={id=>setNotes(old=>old.map(n=>n.id===id?{...n,read:true}:n))} onReadAll={()=>setNotes(old=>old.map(n=>({...n,read:true})))} onDismiss={id=>setNotes(old=>old.filter(n=>n.id!==id))}/>;
    case 55:return <><FilterButton count={number%4} onClick={()=>setNumber(n=>n+1)}/><p className="etd-caption">Clique para variar o contador de exemplo.</p></>;
    case 56:return <><FilterChips chips={(checked?[{key:'a',label:'Parecer: suspeita',onRemove:()=>setChecked(false)}]:[])}/><Button variant="ghost" onClick={()=>setChecked(true)}>Restaurar exemplo</Button></>;
    case 57:return <><Input label="Filtro" value={text} onChange={e=>setText(e.target.value)}/><ClearFilters onClear={()=>setText('')}/></>;
    case 65:return <><Button onClick={()=>setOpen(true)}>Abrir formulário</Button><FormDialog title="Cadastrar exemplo" open={open} onOpenChange={setOpen} onSubmit={()=>{setOpen(false);act('Cadastro simulado');}}><Input required label="Nome" value={text} onChange={e=>setText(e.target.value)}/></FormDialog></>;
    case 66:return <FormBottomBar><Button variant="secondary" onClick={()=>act('Cancelamento simulado')}>Cancelar</Button><Button onClick={()=>act('Salvamento simulado')}>Salvar</Button></FormBottomBar>;
    case 67:return <Autocomplete label="Rede" options={options} value={value} onChange={setValue}/>;
    case 68:return <MultiSelect label="Redes observadas" options={options} value={multi} onChange={setMulti}/>;
    case 69:return <PasswordInput label="Senha de exemplo" value={text} onChange={e=>setText(e.target.value)} autoComplete="off"/>;
    case 70:return <Textarea label="Observações" value={text} onChange={e=>setText(e.target.value)}/>;
    case 71:return <CopyButton label="Copiar exemplo" value="ETD_demo" onCopied={()=>act('Copiado')} onError={()=>notify({title:'Não foi possível copiar',tone:'danger'})}/>;
    case 72:return <LabelView label="BSSID mascarado" value="**:**:**:**:12:34" technical/>;
    case 73:return <><Switch label="Simular carregamento" checked={checked} onChange={e=>setChecked(e.target.checked)}/><LoadingOverlay loading={checked}><Card title="Consulta"><Input label="Campo bloqueado durante a consulta"/></Card></LoadingOverlay></>;
    case 74:return <div className="grid gap-2"><span>Informações gerais</span><Separator/><span>Informações técnicas</span></div>;
    case 75:return <Slider label="Intensidade mínima" min={-90} max={-30} step={5} unit=" dBm" value={-90+Math.min(60,number)} onChange={v=>setNumber(v+90)}/>;
    case 76:return <InformationDialog title="Limitações da análise" label="Consultar limitações"><p>Ausência de indícios não comprova legitimidade. O escore não representa probabilidade de ataque.</p></InformationDialog>;
    default:return null;
  }
}
function Content(){
  const [group,setGroup]=useState(0),[search,setSearch]=useState(''),[collapsed,setCollapsed]=useState(false),[legacy,setLegacy]=useState(false);
  const q=search.trim().toLowerCase();const matched=r21Groups.flatMap(g=>g.items.map(([id,name])=>({id,name,group:g.label}))).filter(c=>!q||`${c.id} C${String(c.id).padStart(2,'0')} ${c.name} ${c.group}`.toLowerCase().includes(q));
  const displayed=q?matched:matched.filter(c=>c.group===r21Groups[group].label);const pick=(i:number)=>{setGroup(i);setSearch('');};
  if(legacy)return <><div className="r21-legacy-back"><Button onClick={()=>setLegacy(false)}>Voltar ao catálogo R21</Button></div><FoundationCatalog/></>;
  return <div className="r21-catalog"><Navbar className="r21-catalog-header" title={<BrandLogo className="catalog-logo"/>} onToggle={()=>setCollapsed(v=>!v)} expanded={!collapsed} actions={<><span className="etd-caption r21-catalog-label">Biblioteca R21 · 76 componentes</span><ThemeToggle/><Button variant="secondary" onClick={()=>setLegacy(true)}>Fundamentos</Button></>}/><div className={`r21-catalog-layout ${collapsed?'r21-catalog-collapsed':''}`}><aside className="r21-catalog-index" aria-label="Grupos de componentes">{r21Groups.map((g,i)=><button key={g.label} aria-current={!q&&group===i?'page':undefined} aria-label={g.label} title={g.label} onClick={()=>pick(i)}><span className="etd-caption">{String(i+1).padStart(2,'0')}</span><span className="r21-group-name">{g.label}</span></button>)}</aside><main className="r21-catalog-main"><Breadcrumb onHome={()=>pick(0)} items={[{label:'Biblioteca R21'},{label:q?'Pesquisa':r21Groups[group].label}]}/><div className="r21-catalog-body"><MonitoringHeader title={q?'Pesquisa de componentes':r21Groups[group].label} description="Exemplos locais com componentes React reais e dados exclusivamente fictícios."/><SearchInput label="Localizar componente (C01–C76)" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Ex.: filtros, C35, modal"/><p className="etd-caption">{displayed.length} componente(s) nesta seção · 76 no catálogo · Sem acesso ao serviço local</p><div className="r21-story-grid">{displayed.map(c=><section className={`etd-card r21-story ${[1,2,35,38,51,62].includes(c.id)?'r21-story-wide':''}`} key={c.id} data-component={`C${String(c.id).padStart(2,'0')}`}><header><span className="etd-caption">C{String(c.id).padStart(2,'0')}</span><h2>{c.name}</h2></header><div className="r21-story-content"><Demo id={c.id}/></div></section>)}</div>{displayed.length===0&&<EmptyState kind="no-results"/>}</div><AppFooter>ETD R21 · Catálogo local de desenvolvimento · Nenhuma análise real</AppFooter></main></div></div>;
}
export function R21Catalog(){return <ToastProvider><Content/></ToastProvider>;}
