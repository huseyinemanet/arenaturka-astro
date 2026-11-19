import {notifyAdmin} from '../lib/admin-toast';
import {useMemo, useState} from 'react';
import {createColumnHelper, useTable, tableFeatures, rowSortingFeature, createSortedRowModel, sortFn_text} from '@tanstack/react-table';
import {IconCheckOutline12} from 'nucleo-ui-outline-12/components/IconCheckOutline12';
import {Table,TableBody,TableCell,TableHead,TableHeader,TableRow} from './ui/table';
import {IconCircleInfoOutline12} from 'nucleo-ui-outline-12/components/IconCircleInfoOutline12';
import {IconTriangleWarningOutline12} from 'nucleo-ui-outline-12/components/IconTriangleWarningOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';
import {Button} from './ui/button';
import {Empty} from './ui/empty';
import {buildSoftwareUpdatePrompt,pendingUpdates} from '../lib/software-update-prompt.mjs';

type SoftwareRow={key:string;label:string;installed:string|null;latest?:string;targetVersion?:string;state:string;source:string;note?:string;reason?:string;checkedAt?:string;statusLabel?:string;securityStatus?:string;securityLabel?:string;securityCheckedAt?:string};
const features=tableFeatures({rowSortingFeature,sortedRowModel:createSortedRowModel(),sortFns:{text:sortFn_text}});
const column=createColumnHelper<typeof features,SoftwareRow>();
// Preserve the existing automatic text sorting; v9 ignored the former sortingFn key.
const columns=column.columns([
 column.accessor('label',{header:({column})=><button type="button" data-slot="button" className="text-link" onClick={()=>column.toggleSorting(column.getIsSorted()==='asc')} aria-label="Yazılıma göre sırala">YAZILIM <span aria-hidden="true">{column.getIsSorted()==='asc'?'↑':column.getIsSorted()==='desc'?'↓':'↕'}</span></button>,sortFn:'auto',cell:({row})=><><a href={row.original.source} target="_blank" rel="noopener noreferrer" className="text-link">{row.original.label}</a>{row.original.note?<div className="small muted">{row.original.note}</div>:null}</>}),
 column.accessor('installed',{header:'KURULU SÜRÜM'}),
 column.accessor('latest',{header:'HEDEF SÜRÜM',cell:({row})=><span>{row.original.targetVersion||row.original.latest}</span>}),
 column.display({id:'status',header:'DURUM',cell:({row})=><><span className={'admin-badge subtle-pill status-'+(row.original.state==='waiting'?'warning':row.original.state)}>{row.original.statusLabel||'Uygulanabilir'}</span>{row.original.securityLabel?<div className="small" style={{maxWidth:280,whiteSpace:'normal',marginTop:4}}>{row.original.securityLabel}</div>:null}{row.original.reason?<div className="small muted" style={{maxWidth:280,whiteSpace:'normal',marginTop:4}}>{row.original.reason}</div>:null}</>}),
]);

export default function SoftwareUpdates({rows}:{rows:SoftwareRow[]}) {
 const updates=useMemo(()=>pendingUpdates(rows),[rows]);
 const securityRows=rows.filter(row=>row.securityStatus==='vulnerable');
 const unknown=rows.filter(row=>row.state==='unknown'||row.securityStatus==='unknown');
 const StatusIcon=securityRows.length?IconTriangleWarningOutline12:unknown.length?IconCircleInfoOutline12:IconCheckOutline12;
 const prompt=useMemo(()=>buildSoftwareUpdatePrompt(rows),[rows]);
 const [copyState,setCopyState]=useState<'idle'|'copied'|'failed'>('idle');
 const table=useTable({features,data:updates,columns});
 function renderTable(model:typeof table,label:string){return <Table aria-label={label}>
  <TableHeader>{model.getHeaderGroups().map(group=><TableRow key={group.id}>{group.headers.map(header=><TableHead key={header.id} aria-sort={header.column.getIsSorted()==='asc'?'ascending':header.column.getIsSorted()==='desc'?'descending':undefined}>{header.isPlaceholder?null:<model.FlexRender header={header}/>}</TableHead>)}</TableRow>)}</TableHeader>
  <TableBody>{model.getRowModel().rows.map(row=><TableRow key={row.id}>{row.getAllCells().map(cell=><TableCell key={cell.id}><model.FlexRender cell={cell}/></TableCell>)}</TableRow>)}</TableBody>
 </Table>;}
 async function copyPrompt(){
  try{await navigator.clipboard.writeText(prompt);setCopyState('copied');notifyAdmin('Güncelleme promptu panoya kopyalandı.');}
  catch{setCopyState('failed');notifyAdmin('Panoya erişilemedi. Promptu açıp elle kopyalayabilirsin.','error');}
 }
 return <div data-software-updates>
  <p className="software-updates-note small muted">npm güvenlik taraması 24 saat geçerli.</p>
  {securityRows.length>0?<section className="software-security-alert" role="alert"><IconTriangleWarningOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/><div><strong>Bilinen güvenlik açığı</strong><p>İncelenecek yazılımlar</p><ul>{securityRows.map(row=><li key={row.key}>{row.label}</li>)}</ul></div></section>:null}
  {updates.length ? <>
   <div className="panel-header">
    <h3 className="admin-subsection-title">Uygulanabilir güncellemeler</h3>
    <Button type="button" variant="outline" className="button secondary box-border border-solid border-border font-sans no-underline cursor-pointer" onClick={copyPrompt}>Promptu kopyala</Button>
    {copyState==='failed'&&<textarea className="w-full" readOnly aria-label="Güncelleme promptu" value={prompt} onFocus={event=>event.currentTarget.select()}/>}
   </div>
   <div>
    {renderTable(table,'Uygulanabilir güncellemeler')}
   </div>
  </> : <Empty className="software-update-status"><StatusIcon strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/><div><h3>{unknown.length?'Doğrulanmış güncelleme yok':'Uygulanabilir güncelleme yok'}</h3><p>{unknown.length?'Bazı sürümler doğrulanamadı.':'Son kontrolde yeni sürüm bulunmadı.'}</p></div></Empty>}
 </div>;
}
