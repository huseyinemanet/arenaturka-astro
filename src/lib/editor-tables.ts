import '../styles/editor-tables.css';

type TableAction = 'row' | 'column';

// Track occupied grid slots separately from DOM cell counts, including merged cells.
function tableGrid(table:HTMLTableElement){
 const occupied=new Map<HTMLTableRowElement,Set<number>>();
 let width=0;
 const groups=[...(table.tHead?[table.tHead]:[]),...table.tBodies,...(table.tFoot?[table.tFoot]:[])];
 for(const group of groups){
  const rows=[...group.rows];
  rows.forEach(row=>occupied.set(row,new Set()));
  rows.forEach((row,index)=>{
   const slots=occupied.get(row)!;
   let column=0;
   for(const cell of row.cells){
    while(slots.has(column))column++;
    const endRow=cell.rowSpan===0?rows.length:Math.min(rows.length,index+cell.rowSpan);
    const endColumn=column+cell.colSpan;
    for(let y=index;y<endRow;y++){
     const rowSlots=occupied.get(rows[y])!;
     for(let x=column;x<endColumn;x++)rowSlots.add(x);
    }
    width=Math.max(width,endColumn);
    column=endColumn;
   }
  });
 }
 return {occupied,width};
}

function appendCell(row:HTMLTableRowElement,header:boolean){
 const cell=header?row.appendChild(document.createElement('th')):row.insertCell();
 if(header)cell.scope='col';
 cell.append(document.createElement('br'));
 return cell;
}

function extendTable(table:HTMLTableElement,action:TableAction){
 if(action==='row'||!table.rows.length){
  const body=table.tBodies[table.tBodies.length-1]??table.createTBody();
  const {width}=tableGrid(table);
  // Keep existing spans in the original rows so the appended row is entirely editable.
  [...body.rows].forEach((row,index)=>{
   const remaining=body.rows.length-index;
   for(const cell of row.cells){
    if(cell.rowSpan===0||cell.rowSpan>remaining)cell.rowSpan=remaining;
   }
  });
  const row=body.insertRow();
  const first=appendCell(row,false);
  for(let i=1;i<width;i++)appendCell(row,false);
  return first;
 }
 const {occupied,width}=tableGrid(table);
 let first:HTMLTableCellElement|null=null;
 for(const row of table.rows){
  const header=row.parentElement===table.tHead||(row.cells.length>0&&[...row.cells].every(cell=>cell.tagName==='TH'&&cell.scope!=='row'));
  const missing=width-(occupied.get(row)?.size??0);
  for(let i=0;i<missing;i++)appendCell(row,header);
  const cell=appendCell(row,header);
  first??=cell;
 }
 return first;
}

export function initEditorTables(visual:HTMLElement,onChange:()=>void){
 const overlay=document.createElement('div');
 overlay.className='editor-table-controls';
 overlay.hidden=true;
 visual.after(overlay);
 let table:HTMLTableElement|null=null;

 function button(action:TableAction,label:string){
  const control=document.createElement('button');
  control.type='button';
  control.className='editor-table-append editor-table-append-'+action;
  control.title=label;
  control.setAttribute('aria-label',label);
  const plus=document.createElement('span');
  plus.textContent='+';
  plus.setAttribute('aria-hidden','true');
  control.append(plus);
  control.addEventListener('mousedown',event=>event.preventDefault());
  control.addEventListener('click',()=>{
   const current=table;
   if(visual.hidden||!current||!visual.contains(current))return;
   const cell=extendTable(current,action);
   visual.focus({preventScroll:true});
   if(cell){
    const range=document.createRange();
    range.setStart(cell,0);
    range.collapse(true);
    const selection=getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
   }
   onChange();
   position();
  });
  overlay.append(control);
  return control;
 }

 const row=button('row','Satır ekle');
 const column=button('column','Sütun ekle');
 column.addEventListener('pointermove',event=>{
  column.style.setProperty('--table-handle-y',event.clientY-column.getBoundingClientRect().top+'px');
 });
 column.addEventListener('pointerleave',()=>column.style.removeProperty('--table-handle-y'));

 function position(){
  if(!table||visual.hidden||!visual.contains(table)){activate(null);return;}
  overlay.hidden=false;
  const frame=overlay.getBoundingClientRect();
  const bounds=table.getBoundingClientRect();
  row.style.left=bounds.left-frame.left+'px';
  row.style.top=bounds.bottom-frame.top+'px';
  row.style.width=bounds.width+'px';
  column.style.left=bounds.right-frame.left+'px';
  column.style.top=bounds.top-frame.top+'px';
  column.style.height=bounds.height+'px';
 }

 const observer=new ResizeObserver(position);
 observer.observe(visual);
 function activate(next:HTMLTableElement|null){
  if(next!==table){
   if(table)observer.unobserve(table);
   table=next;
   if(table)observer.observe(table);
  }
  if(table)position();
  else overlay.hidden=true;
 }

 function tableAt(target:EventTarget|null){
  const element=target instanceof Element?target:target instanceof Node?target.parentElement:null;
  const candidate=element?.closest('table');
  return candidate&&visual.contains(candidate)&&candidate.isContentEditable?candidate:null;
 }

 visual.addEventListener('pointerover',event=>activate(tableAt(event.target)));
 visual.addEventListener('pointerdown',event=>activate(tableAt(event.target)));
 visual.addEventListener('input',position);
 visual.addEventListener('keyup',event=>{
  if(event.key!=='Tab')activate(tableAt(getSelection()?.anchorNode??null));
 });
 overlay.parentElement?.addEventListener('pointerleave',event=>{
  if(event.pointerType==='mouse'&&!overlay.contains(document.activeElement))activate(null);
 });
 overlay.addEventListener('focusout',event=>{
  if(event.relatedTarget!==visual&&!overlay.contains(event.relatedTarget as Node|null))activate(null);
 });
 // A captured HTML/source change or paste can replace the active table.
 new MutationObserver(position).observe(visual,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
}
