type TableAction = 'row' | 'column';

// Track occupied grid slots separately from DOM cell counts, including merged cells.
function tableGrid(table:HTMLTableElement){
 const occupied=new Map<HTMLTableRowElement,Set<number>>();
 const starts=new Map<HTMLTableCellElement,number>();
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
    starts.set(cell,column);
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
 return {occupied,starts,width};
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

function removeRow(table:HTMLTableElement,row:HTMLTableRowElement,starts:Map<HTMLTableCellElement,number>){
 const group=row.parentElement as HTMLTableSectionElement;
 const rows=[...group.rows];
 const index=row.sectionRowIndex;
 const next=rows[index+1];
 const nextCells=next?[...next.cells]:[];

 for(const earlier of rows.slice(0,index)){
  for(const cell of earlier.cells){
   if(cell.rowSpan>index-earlier.sectionRowIndex)cell.rowSpan--;
  }
 }
 if(next){
  for(const cell of [...row.cells]){
   if(cell.rowSpan===1)continue;
   if(cell.rowSpan>1)cell.rowSpan--;
   next.insertBefore(cell,nextCells.find(other=>starts.get(other)!>starts.get(cell)!)??null);
  }
 }
 const fallback=table.rows[row.rowIndex-1]??table.rows[row.rowIndex+1];
 row.remove();
 return next?.cells[0]??fallback?.cells[0]??table.querySelector<HTMLTableCellElement>('td,th');
}

function removeColumn(table:HTMLTableElement,selected:HTMLTableCellElement,starts:Map<HTMLTableCellElement,number>){
 const column=starts.get(selected)!;
 const row=selected.parentElement as HTMLTableRowElement;
 for(const [cell,start] of starts){
  if(column<start||column>=start+cell.colSpan)continue;
  if(cell.colSpan>1)cell.colSpan--;
  else cell.remove();
 }
 return [...row.cells].find(cell=>starts.get(cell)!>=column)??row.cells[row.cells.length-1]??table.querySelector<HTMLTableCellElement>('td,th');
}

export function initEditorTables(visual:HTMLElement,onChange:()=>void){
 const overlay=document.createElement('div');
 overlay.className='editor-table-controls';
 overlay.hidden=true;
 visual.after(overlay);
 let table:HTMLTableElement|null=null;
 let activeCell:HTMLTableCellElement|null=null;

 function focusCell(cell:HTMLTableCellElement|null){
  visual.focus({preventScroll:true});
  if(!cell)return;
  const range=document.createRange();
  range.setStart(cell,0);
  range.collapse(true);
  const selection=getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
 }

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
   closeMenu();
   const cell=extendTable(current,action);
   focusCell(cell);
   activeCell=cell;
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

 const more=document.createElement('button');
 more.type='button';
 more.className='editor-table-cell-more';
 more.textContent='⋯';
 more.setAttribute('aria-label','Hücre seçenekleri');
 more.setAttribute('aria-expanded','false');
 const menu=document.createElement('div');
 menu.className='editor-table-cell-menu';
 menu.id='editor-table-cell-menu';
 menu.hidden=true;
 menu.setAttribute('role','group');
 menu.setAttribute('aria-label','Hücre seçenekleri');
 more.setAttribute('aria-controls',menu.id);
 overlay.append(more,menu);

 function closeMenu(){
  menu.hidden=true;
  more.setAttribute('aria-expanded','false');
 }

 function deleteButton(action:TableAction,label:string){
  const control=document.createElement('button');
  control.type='button';
  control.textContent=label;
  control.addEventListener('click',()=>{
   if(!table||!activeCell||!table.contains(activeCell))return;
   const {starts,width}=tableGrid(table);
   if(action==='row'?table.rows.length<=1:width<=1)return;
   const next=action==='row'
    ?removeRow(table,activeCell.parentElement as HTMLTableRowElement,starts)
    :removeColumn(table,activeCell,starts);
   focusCell(next);
   closeMenu();
   activeCell=next;
   onChange();
   position();
  });
  menu.append(control);
  return control;
 }

 const deleteRow=deleteButton('row','Satırı sil');
 const deleteColumn=deleteButton('column','Sütunu sil');
 more.addEventListener('mousedown',event=>event.preventDefault());
 more.addEventListener('click',()=>{
  if(!menu.hidden){more.focus({preventScroll:true});closeMenu();return;}
  if(!table||!activeCell)return;
  deleteRow.disabled=table.rows.length<=1;
  deleteColumn.disabled=tableGrid(table).width<=1;
  menu.hidden=false;
  more.setAttribute('aria-expanded','true');
  position();
  (menu.querySelector<HTMLButtonElement>('button:enabled')??more).focus({preventScroll:true});
 });
 overlay.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!menu.hidden){
   event.preventDefault();
   more.focus({preventScroll:true});
   closeMenu();
  }
 });
 document.addEventListener('pointerdown',event=>{
  if(!overlay.contains(event.target as Node))closeMenu();
 },true);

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

  if(activeCell?.closest('table')!==table||!visual.contains(activeCell)){
   activeCell=null;
   closeMenu();
  }
  const cellBounds=activeCell?.getBoundingClientRect();
  more.hidden=!cellBounds||cellBounds.right<=bounds.left||cellBounds.left>=bounds.right;
  if(more.hidden||!cellBounds){closeMenu();return;}
  const edge=Math.min(cellBounds.right,bounds.right)-frame.left-4;
  const top=cellBounds.top-frame.top+3;
  more.style.left=(edge-more.offsetWidth)+'px';
  more.style.top=top+'px';
  if(!menu.hidden){
   menu.style.left=Math.max(4,edge-menu.offsetWidth)+'px';
   const below=cellBounds.top+more.offsetHeight+menu.offsetHeight+6;
   menu.style.top=(below>Math.min(window.innerHeight,frame.bottom)
    ?Math.max(0,top-menu.offsetHeight-3):top+more.offsetHeight+3)+'px';
  }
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
  else{
   activeCell=null;
   closeMenu();
   overlay.hidden=true;
  }
 }

 function selectTarget(target:EventTarget|null){
  if(!menu.hidden)return;
  const element=target instanceof Element?target:target instanceof Node?target.parentElement:null;
  const candidate=element?.closest('table');
  const cell=element?.closest<HTMLTableCellElement>('td,th');
  activeCell=cell?.closest('table')===candidate?cell??null:null;
  activate(candidate&&visual.contains(candidate)&&candidate.isContentEditable?candidate:null);
 }

 visual.addEventListener('pointerover',event=>selectTarget(event.target));
 visual.addEventListener('pointerdown',event=>selectTarget(event.target));
 visual.addEventListener('input',position);
 visual.addEventListener('scroll',position,true);
 window.addEventListener('scroll',()=>{if(!menu.hidden)position();},{passive:true});
 visual.addEventListener('keyup',event=>{
  if(event.key!=='Tab')selectTarget(getSelection()?.anchorNode??null);
 });
 overlay.parentElement?.addEventListener('pointerleave',event=>{
  if(event.pointerType==='mouse'&&!overlay.contains(document.activeElement))activate(null);
 });
 overlay.addEventListener('focusout',event=>{
  if(overlay.contains(event.relatedTarget as Node|null))return;
  closeMenu();
  if(event.relatedTarget!==visual)activate(null);
 });
 // A captured HTML/source change or paste can replace the active table.
 new MutationObserver(position).observe(visual,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
}
