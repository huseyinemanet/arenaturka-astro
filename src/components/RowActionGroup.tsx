import {useEffect,useId,useRef,useState,type ReactElement,type ReactNode} from 'react';
import {Button} from './ui/button';
import {ButtonGroup} from './ui/button-group';
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem,DropdownMenuSeparator} from './ui/dropdown-menu';
import {IconDotsOutline12} from 'nucleo-ui-outline-12/components/IconDotsOutline12';
import {IconTrashOutline12} from 'nucleo-ui-outline-12/components/IconTrashOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';

const outlineClass='box-border border-solid border-border text-foreground no-underline cursor-pointer';
type Props={
 canDelete?:boolean;compact?:boolean;label:string;moreLabel:string;primary:ReactElement;primaryFormId?:string;menuItems?:ReactNode;
 csrf:string;deleteAction:string;deleteLabel:string;resource:string;fields:Record<string,string|number>;
 transferCategories?:{id:number;name:string}[];
 transferMembers?:{id:number;display_name:string}[];
};

// One menu lifecycle for articles, comments and members. Wait for the menu to
// close before submitting so the shared confirmation can own and restore focus.
export default function RowActionGroup({canDelete=false,compact=false,label,moreLabel,primary,primaryFormId,menuItems,csrf,deleteAction,deleteLabel,resource,fields,transferMembers,transferCategories}:Props){
 const form=useRef<HTMLFormElement>(null),trigger=useRef<HTMLButtonElement>(null);
 const requested=useRef(false);
 const [busy,setBusy]=useState(false);
 useEffect(()=>{
  const elements=[form.current,primaryFormId?document.getElementById(primaryFormId):null].filter((element):element is HTMLFormElement=>element instanceof HTMLFormElement);
  const pending=()=>setBusy(true),complete=()=>setBusy(false);
  elements.forEach(element=>{element.addEventListener('submit',pending);element.addEventListener('admin:result',complete);});
  return ()=>elements.forEach(element=>{element.removeEventListener('submit',pending);element.removeEventListener('admin:result',complete);});
 },[primaryFormId]);
 return <>
  <ButtonGroup aria-label={label}>
   {!compact&&<Button asChild variant="outline" size="sm" className={outlineClass} disabled={busy}>{primary}</Button>}
   <DropdownMenu onOpenChangeComplete={open=>{
    if(!open&&requested.current){requested.current=false;trigger.current?.focus();form.current?.requestSubmit();}
   }}>
    <DropdownMenuTrigger ref={trigger} disabled={busy} aria-label={moreLabel} render={<Button variant="outline" size="icon-sm" className={compact ? outlineClass+' media-attachment-menu' : outlineClass}/>}>
     <IconDotsOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="min-w-44">
     {compact&&<DropdownMenuItem render={primary}/> }
     {menuItems}
     {canDelete&&menuItems&&<DropdownMenuSeparator/>}
     {canDelete&&<DropdownMenuItem variant="destructive" onClick={()=>{requested.current=true;}}><IconTrashOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>{deleteLabel}</DropdownMenuItem>}
    </DropdownMenuContent>
   </DropdownMenu>
  </ButtonGroup>
  {canDelete&&<form ref={form} action="/api/manage" method="post" data-confirm-resource={resource} hidden>
   <input type="hidden" name="csrf" value={csrf}/><input type="hidden" name="action" value={deleteAction}/>
   {Object.entries(fields).map(([name,value])=><input key={name} type="hidden" name={name} value={value}/>)}
   {transferCategories&&<TransferOptions kind="category">{transferCategories.map(category=><option key={category.id} value={category.id}>{category.name}</option>)}</TransferOptions>}
   {transferMembers&&<TransferOptions kind="member">{transferMembers.map(member=><option key={member.id} value={member.id}>{member.display_name}</option>)}</TransferOptions>}
  </form>}
 </>;
}

// Hidden native selects remain available to the existing confirmation runtime.
// Their IDs belong to this producer, without changing the menu hook sequence.
function TransferOptions({kind,children}:{kind:'category'|'member';children:ReactNode}){
 const id=useId();
 return <select id={id} data-admin-field="" {...{['data-transfer-'+kind]:true}} disabled hidden aria-label={kind==='category'?'Aktarım için kategoriler':'Aktarım için üyeler'}>{children}</select>;
}
